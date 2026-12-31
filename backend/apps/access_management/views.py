from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.identity.permissions import IsPlatformAdministrator
from apps.identity.services import managed_users
from apps.organizations.models import OrganizationMembership
from .models import UserEngineAccess
from .services import ENGINE_CODES, FORM_PERMISSIONS, DATA_MODEL_PERMISSIONS, VIEW_PERMISSIONS, engine_payload, current_engine_access


class AdminEngineAccessView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def membership(self, user_id, organization_id):
        user = get_object_or_404(managed_users(), pk=user_id)
        return get_object_or_404(user.memberships.filter(is_del=False, role__in=["Manager", "Employee"]), organization_id=organization_id)

    def get(self, request, user_id, organization_id):
        return Response(engine_payload(self.membership(user_id, organization_id)))

    @transaction.atomic
    def put(self, request, user_id, organization_id):
        membership = self.membership(user_id, organization_id)
        OrganizationMembership.objects.select_for_update().get(pk=membership.pk)
        data = request.data
        if not isinstance(data, dict):
            raise ValidationError("Expected an engine permission object.")
        for code, permissions in data.items():
            allowed = FORM_PERMISSIONS if code == "form_builder" else DATA_MODEL_PERMISSIONS if code == "data_model_designer" else VIEW_PERMISSIONS if code in ("view_builder", "workflow_designer", "rule_engine") else ()
            if code not in ENGINE_CODES or not isinstance(permissions, list) or any(not isinstance(p, str) or p not in allowed for p in permissions):
                raise ValidationError("Invalid engine or permission.")
        UserEngineAccess.objects.filter(membership=membership).update(is_del=True)
        for code, permissions in data.items():
            UserEngineAccess.objects.update_or_create(membership=membership, engine=code, defaults={"permissions": sorted(set(permissions)), "is_del": False})
        return Response(engine_payload(membership))


@method_decorator(never_cache, name="dispatch")
class PartnerEnginesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(current_engine_access(request))
