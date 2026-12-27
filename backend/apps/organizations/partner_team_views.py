from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError, MethodNotAllowed
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.access_management.services import independent_partner, IMPLEMENTED_ENGINES, PARTNER_ACTIONS
from apps.identity.models import User
from .models import PartnerMember, PartnerRole
from .partner_team import MANAGEMENT, TeamGraph, intersect_grants


class RoleInput(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    permissions = serializers.ListField(child=serializers.ChoiceField(choices=MANAGEMENT), max_length=len(MANAGEMENT))


class EngineInput(serializers.Serializer):
    engine = serializers.ChoiceField(choices=IMPLEMENTED_ENGINES)
    actions = serializers.ListField(child=serializers.ChoiceField(choices=PARTNER_ACTIONS), max_length=len(PARTNER_ACTIONS))
    delegableActions = serializers.ListField(child=serializers.ChoiceField(choices=PARTNER_ACTIONS), max_length=len(PARTNER_ACTIONS))


class ClientInput(serializers.Serializer):
    organizationId = serializers.UUIDField()
    delegateClient = serializers.BooleanField()
    engines = EngineInput(many=True)


class MemberInput(serializers.Serializer):
    fullName = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    designation = serializers.CharField(max_length=100)
    roleId = serializers.UUIDField()
    managerId = serializers.UUIDField()
    status = serializers.ChoiceField(choices=["Active", "Suspended"])
    grants = ClientInput(many=True)
    password = serializers.CharField(required=False, write_only=True, trim_whitespace=False, max_length=128, allow_blank=True)
    confirmPassword = serializers.CharField(required=False, write_only=True, trim_whitespace=False, max_length=128, allow_blank=True)


@method_decorator(never_cache, name="dispatch")
class TeamView(APIView):
    permission_classes = [IsAuthenticated]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            return Response({"detail": "An account or role with these details already exists."}, status=409)
        return super().handle_exception(exc)

    def context(self, request, lock=False):
        partner = independent_partner(request, lock=lock)
        return partner, TeamGraph(partner), str(request.user.pk)

    def response(self, partner, actor, status=200):
        return Response(TeamGraph(partner).payload(actor), status=status)


class WorkspaceView(TeamView):
    def get(self, request):
        _, graph, actor = self.context(request)
        return Response(graph.payload(actor))


class RoleView(TeamView):
    def save_role(self, request, role_id=None):
        partner, graph, actor = self.context(request, lock=True)
        if actor != graph.root:
            raise PermissionDenied("Only the partner owner can manage role definitions.")
        role = get_object_or_404(PartnerRole, partner=partner, pk=role_id, is_del=False) if role_id else PartnerRole(partner=partner)
        s = RoleInput(data=request.data)
        s.is_valid(raise_exception=True)
        name = s.validated_data["name"]
        if PartnerRole.objects.filter(partner=partner, name__iexact=name).exclude(pk=role.pk).exists():
            raise ValidationError({"name": "Role name already exists."})
        role.name = name
        role.permissions = sorted(set(s.validated_data["permissions"]))
        role.save()
        return self.response(partner, actor, 200 if role_id else 201)

    @transaction.atomic
    def post(self, request, role_id=None):
        if role_id is not None:
            raise MethodNotAllowed("POST")
        return self.save_role(request)

    @transaction.atomic
    def patch(self, request, role_id=None):
        if role_id is None:
            raise MethodNotAllowed("PATCH")
        return self.save_role(request, role_id)


def validate_grants(grants, ceiling, role_can_delegate):
    clients = set()
    allowed = {g["organizationId"]: g for g in ceiling if g["delegateClient"]}
    clean = []
    for grant in grants:
        org = str(grant["organizationId"])
        if org in clients or org not in allowed:
            raise ValidationError("Duplicate or unauthorized customer organization.")
        clients.add(org)
        if grant["delegateClient"] and not role_can_delegate:
            raise ValidationError("Selected role cannot delegate clients.")
        engines = []
        seen = set()
        parent_engines = {e["engine"]: e for e in allowed[org]["engines"]}
        for engine in grant["engines"]:
            code = engine["engine"]
            parent = parent_engines.get(code)
            actions = set(engine["actions"])
            delegable = set(engine["delegableActions"])
            if code in seen or not parent or "view" not in actions or not actions.issubset(parent["delegableActions"]):
                raise ValidationError("Duplicate engine or actions outside manager delegation scope.")
            if delegable and (not grant["delegateClient"] or not role_can_delegate or
                              "view" not in delegable or not delegable.issubset(actions)):
                raise ValidationError("Invalid redelegation actions.")
            seen.add(code)
            engines.append({"engine": code, "actions": sorted(actions), "delegableActions": sorted(delegable)})
        clean.append({"organizationId": org, "delegateClient": grant["delegateClient"], "engines": engines})
    return clean


class MemberView(TeamView):
    def save_member(self, request, user_id=None):
        partner, graph, actor = self.context(request, lock=True)
        graph.require(actor, "manage_users", "delegate_permissions")
        visible = graph.descendants(actor)
        if user_id is not None and str(user_id) not in visible:
            # Do not disclose whether a foreign account exists.
            raise PermissionDenied("Only subordinate users can be managed.")
        row = graph.members[str(user_id)] if user_id is not None else None
        s = MemberInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        manager = str(d["managerId"])
        blocked = ({str(user_id)} | graph.descendants(str(user_id))) if row else set()
        if manager not in ({actor} | visible) or manager in blocked:
            raise ValidationError("Invalid reporting manager or circular hierarchy.")
        graph.require(manager, "manage_users", "delegate_permissions")
        role = get_object_or_404(PartnerRole, partner=partner, pk=d["roleId"], is_del=False)
        actor_caps, actor_grants = graph.effective(actor)
        manager_caps, manager_grants = graph.effective(manager)
        allowed_caps = set(actor_caps) & set(manager_caps)
        if not set(role.permissions).issubset(allowed_caps):
            raise ValidationError("Role exceeds the actor or reporting manager permissions.")
        ceiling = actor_grants if manager == actor else intersect_grants(manager_grants, actor_grants, True)
        grants = validate_grants(d["grants"], ceiling, "delegate_permissions" in role.permissions)
        email = d["email"].lower()
        user = row.user if row else User(email=email)
        if User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        user.email = email
        user.full_name = d["fullName"]
        user.is_active = d["status"] == "Active"
        password = d.get("password", "")
        confirm = d.get("confirmPassword", "")
        if password or confirm or not row:
            if not password or password != confirm:
                raise ValidationError({"password": "Enter a password and matching confirmation."})
            try:
                validate_password(password, user)
            except DjangoValidationError as exc:
                raise ValidationError({"password": exc.messages})
            user.set_password(password)
        user.save()
        member = row or PartnerMember(partner=partner, user=user)
        member.manager_id = d["managerId"]
        member.designation = d["designation"]
        member.role = role
        member.grants = grants
        member.save()
        return self.response(partner, actor, 200 if row else 201)

    @transaction.atomic
    def post(self, request, user_id=None):
        if user_id is not None:
            raise MethodNotAllowed("POST")
        return self.save_member(request)

    @transaction.atomic
    def patch(self, request, user_id=None):
        if user_id is None:
            raise MethodNotAllowed("PATCH")
        return self.save_member(request, user_id)
