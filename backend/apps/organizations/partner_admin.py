from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.identity.models import User
from apps.identity.permissions import IsPlatformAdministrator
from apps.access_management.models import PartnerEngineAccess
from apps.access_management.services import independent_engine_payload, IMPLEMENTED_ENGINES, PARTNER_ACTIONS
from .models import Partner


ENGINE_CODES = IMPLEMENTED_ENGINES
ACTIONS = PARTNER_ACTIONS


class PartnerInput(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    code = serializers.RegexField(r"^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$", max_length=63)
    type = serializers.ChoiceField(choices=["Internal", "External"])
    contactPerson = serializers.CharField(source="contact_person", max_length=150)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20, allow_blank=True)
    status = serializers.ChoiceField(choices=["Pending", "Active", "Suspended"], required=False)

    def validate_code(self, value):
        return value.lower()

    def validate_email(self, value):
        return value.lower()

    def validate(self, attrs):
        p = self.instance
        if p and p.user_id and attrs.get("email", p.email) != p.email:
            raise ValidationError({"email": "Login email is fixed after account creation."})
        if (not p or not p.user_id) and "email" in attrs and User.objects.filter(email__iexact=attrs["email"]).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        if not p and attrs.get("status", "Pending") != "Pending":
            raise ValidationError({"status": "New partners start as Pending."})
        if p and not p.user_id and attrs.get("status") == "Active":
            raise ValidationError({"status": "Create a login account to activate this partner."})
        if p and p.status == "Archived":
            raise ValidationError("Restore the partner before editing.")
        return attrs


class PasswordInput(serializers.Serializer):
    password = serializers.CharField(write_only=True, min_length=8, max_length=128, trim_whitespace=False)
    confirmPassword = serializers.CharField(write_only=True, max_length=128, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["password"] != attrs["confirmPassword"]:
            raise ValidationError({"confirmPassword": "Passwords do not match."})
        try:
            validate_password(attrs["password"], self.context["candidate"])
        except DjangoValidationError as exc:
            raise ValidationError({"password": exc.messages})
        return attrs


def partner_payload(p):
    user = p.user if p.user_id else None
    return dict(id=str(p.pk), name=p.name, code=p.code, type=p.type,
                contactPerson=p.contact_person, email=p.email, phone=p.phone,
                status=p.status, registeredDate=p.created_at.isoformat(),
                accountCreated=bool(user),
                accountActive=bool(user and user.is_active and not user.is_del and p.status == "Active"),
                engineAccess=independent_engine_payload(p))


def sync_status(p):
    if p.user_id:
        user = p.user
        user.is_active = p.status == "Active"
        user.full_name = p.contact_person
        user.save(update_fields=["is_active", "full_name", "updated_at"])


@method_decorator(never_cache, name="dispatch")
class PartnerAdminView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            return Response({"detail": "Partner code or email already exists."}, status=409)
        return super().handle_exception(exc)

    def partner(self, partner_id, lock=False):
        # Do not join the nullable user in a SELECT FOR UPDATE.
        qs = Partner.objects.filter(is_del=False)
        return get_object_or_404(qs.select_for_update() if lock else qs, pk=partner_id)

class PartnerListView(PartnerAdminView):
    def get(self, request):
        return Response([partner_payload(p) for p in Partner.objects.filter(is_del=False).select_related("user")])

    @transaction.atomic
    def post(self, request):
        s = PartnerInput(data=request.data)
        s.is_valid(raise_exception=True)
        data = dict(s.validated_data)
        data.pop("status", None)
        p = Partner.objects.create(**data)
        from .partner_team import seed_roles
        seed_roles(p)
        return Response(partner_payload(p), status=201)


class PartnerDetailView(PartnerAdminView):
    def get(self, request, partner_id):
        return Response(partner_payload(self.partner(partner_id)))

    @transaction.atomic
    def patch(self, request, partner_id):
        p = self.partner(partner_id, lock=True)
        s = PartnerInput(p, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        for key, value in s.validated_data.items():
            setattr(p, key, value)
        p.save()
        sync_status(p)
        return Response(partner_payload(p))


class PartnerLifecycleView(PartnerAdminView):
    action = ""

    @transaction.atomic
    def post(self, request, partner_id):
        p = self.partner(partner_id, lock=True)
        if self.action == "archive" and p.status != "Archived":
            p.status = "Archived"
        elif self.action == "restore" and p.status == "Archived":
            p.status = "Pending"
        else:
            raise ValidationError("Invalid partner lifecycle transition.")
        p.save(update_fields=["status", "updated_at"])
        sync_status(p)
        return Response(partner_payload(p))


class PartnerAccountView(PartnerAdminView):
    @transaction.atomic
    def post(self, request, partner_id):
        p = self.partner(partner_id, lock=True)
        if p.status in ("Archived", "Suspended"):
            raise ValidationError("Activate the partner before creating an account.")
        if p.user_id:
            raise ValidationError("The partner already has an account.")
        if User.objects.filter(email__iexact=p.email).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        candidate = User(email=p.email, full_name=p.contact_person)
        s = PasswordInput(data=request.data, context={"candidate": candidate})
        s.is_valid(raise_exception=True)
        user = User.objects.create_user(email=p.email, full_name=p.contact_person,
                                        password=s.validated_data["password"])
        p.user = user
        p.status = "Active"
        p.save(update_fields=["user", "status", "updated_at"])
        sync_status(p)
        return Response(partner_payload(p), status=201)


class PartnerEngineAccessView(PartnerAdminView):
    def get(self, request, partner_id):
        p = self.partner(partner_id)
        return Response(independent_engine_payload(p))

    @transaction.atomic
    def put(self, request, partner_id):
        p = self.partner(partner_id, lock=True)
        if p.status == "Archived":
            raise ValidationError("Restore the partner before changing access.")
        if not p.user_id:
            raise ValidationError("Create the partner account first.")
        data = request.data
        if not isinstance(data, dict):
            raise ValidationError("Expected an engine permission object.")
        for engine, permissions in data.items():
            if engine not in ENGINE_CODES or not isinstance(permissions, list) or any(
                not isinstance(action, str) or action not in ACTIONS for action in permissions
            ):
                raise ValidationError("Invalid engine or permission.")
        PartnerEngineAccess.objects.filter(partner=p, engine__in=ENGINE_CODES).update(is_del=True)
        for engine, permissions in data.items():
            PartnerEngineAccess.objects.update_or_create(
                partner=p, engine=engine,
                defaults={"permissions": sorted(set(permissions) | {"view"}), "is_del": False})
        return Response(independent_engine_payload(p))
