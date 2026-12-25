from .models import UserEngineAccess
from rest_framework.exceptions import PermissionDenied
from apps.identity.services import partner_memberships

ENGINE_CODES = ("form_builder", "application_builder", "dashboard_builder", "report_builder", "workflow_designer", "rule_engine", "data_model_designer", "access_management")
FORM_PERMISSIONS = ("view", "create", "edit", "delete", "export", "publish")
DATA_MODEL_PERMISSIONS = FORM_PERMISSIONS + ("view_records", "create_records", "edit_records", "delete_records", "import_records", "export_records")

def engine_payload(membership):
    return {row.engine: row.permissions for row in UserEngineAccess.objects.filter(membership=membership, is_del=False)}


def partner_membership(request):
    if request.session.get("auth_scope") != "partner":
        raise PermissionDenied("Partner session required.")
    membership = partner_memberships(request.user).filter(
        organization_id=request.session.get("organization_id")
    ).first()
    if membership is None:
        raise PermissionDenied("Active partner membership required.")
    return membership
