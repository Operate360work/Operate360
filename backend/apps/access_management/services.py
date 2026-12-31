from .models import UserEngineAccess, PartnerEngineAccess
from rest_framework.exceptions import PermissionDenied
from apps.identity.services import partner_memberships, partner_profile
from apps.organizations.models import Partner, PartnerOrganization, OrganizationMembership, Organization

ENGINE_CODES = ("form_builder", "application_builder", "dashboard_builder", "report_builder", "workflow_designer", "rule_engine", "data_model_designer", "view_builder", "access_management")
IMPLEMENTED_ENGINES = ("form_builder", "data_model_designer", "view_builder", "workflow_designer", "rule_engine")
PARTNER_ACTIONS = ("view", "create", "edit", "delete", "archive", "publish")
VIEW_PERMISSIONS = PARTNER_ACTIONS
FORM_PERMISSIONS = ("view", "create", "edit", "delete", "export", "publish")
DATA_MODEL_PERMISSIONS = FORM_PERMISSIONS + ("view_records", "create_records", "edit_records", "delete_records", "import_records", "export_records")


def engine_payload(membership):
    return {row.engine: row.permissions for row in UserEngineAccess.objects.filter(membership=membership, is_del=False)}


def independent_engine_payload(partner):
    return {row.engine: row.permissions for row in PartnerEngineAccess.objects.filter(
        partner=partner, is_del=False, engine__in=IMPLEMENTED_ENGINES)}


def partner_membership(request):
    # Kept for legacy manager/employee-based partner sessions.
    if request.session.get("auth_scope") != "partner" or request.session.get("partner_id"):
        raise PermissionDenied("Legacy partner session required.")
    membership = partner_memberships(request.user).filter(
        organization_id=request.session.get("organization_id")
    ).first()
    if membership is None:
        raise PermissionDenied("Active partner membership required.")
    return membership


def independent_partner(request, lock=False):
    if request.session.get("auth_scope") != "partner":
        raise PermissionDenied("Partner session required.")
    profile = partner_profile(request.user)
    if profile is None or str(profile.pk) != request.session.get("partner_id"):
        raise PermissionDenied("Active independent partner account required.")
    if lock:
        Partner.objects.select_for_update().get(pk=profile.pk)
        profile = partner_profile(request.user)
        if profile is None or str(profile.pk) != request.session.get("partner_id"):
            raise PermissionDenied("Partner account unavailable.")
    return profile


def effective_independent_access(request, partner):
    if str(request.user.pk) == str(partner.user_id):
        return independent_engine_payload(partner)
    from apps.organizations.partner_team import TeamGraph
    org_id = request.session.get("organization_id")
    grant = next((g for g in TeamGraph(partner).effective(str(request.user.pk))[1]
                  if g["organizationId"] == org_id), None)
    return {e["engine"]: e["actions"] for e in grant["engines"]} if grant else {}


def current_engine_access(request):
    if request.session.get("partner_id"):
        access = effective_independent_access(request, independent_partner(request))
        return {code: sorted(set(perms) | ({"restore"} if "archive" in perms else set()))
                for code, perms in access.items() if "view" in perms}
    access = engine_payload(partner_membership(request))
    for code, perms in access.items():
        extra = set()
        if code == "form_builder" and "publish" in perms:
            extra.update(("archive", "restore"))
        if code in ("view_builder", "workflow_designer", "rule_engine") and "archive" in perms:
            extra.add("restore")
        if code == "data_model_designer":
            if "delete" in perms: extra.add("archive")
            if "edit" in perms: extra.add("restore")
        access[code] = sorted(set(perms) | extra)
    return access


def engine_context(request, engine, action, lock=False):
    """Return a real client assignment for independent partners, or a legacy membership.
    On writes, lock the partner before its assignment/client to serialize access revocation.
    """
    if request.session.get("partner_id"):
        partner = independent_partner(request, lock=lock)
        org_id = request.session.get("organization_id")
        if not org_id or request.headers.get("X-UBOS-Client") != org_id:
            raise PermissionDenied("Select or reopen the active customer organization.")
        qs = PartnerOrganization.objects.filter(partner=partner, is_del=False,
            organization_id=org_id, organization__is_del=False, organization__status=Organization.Status.ACTIVE)
        if lock:
            # Lock only assignment row (avoids locking joined rows in a different order).
            qs = qs.select_for_update(of=("self",))
        context = qs.first()
        if context is None:
            raise PermissionDenied("Active assigned customer required.")
        if lock:
            Organization.objects.select_for_update().get(pk=context.organization_id)
            if not Organization.objects.filter(pk=context.organization_id, is_del=False, status=Organization.Status.ACTIVE).exists():
                raise PermissionDenied("Customer organization is unavailable.")
        permissions = effective_independent_access(request, partner).get(engine, [])
        required = "archive" if action in ("archive", "restore") else action
        # Independent partner grants use the existing six generic actions.
        if engine == "data_model_designer":
            required = {"view_records":"view", "create_records":"create", "edit_records":"edit", "delete_records":"delete"}.get(action, required)
    else:
        context = partner_membership(request)
        if lock:
            OrganizationMembership.objects.select_for_update().get(pk=context.pk)
            context = partner_membership(request)
        permissions = engine_payload(context).get(engine, [])
        if action in ("archive", "restore"):
            required = "publish" if engine == "form_builder" else ("archive" if engine in ("view_builder", "workflow_designer", "rule_engine") else ("delete" if action == "archive" else "edit"))
        else:
            required = action
    if "view" not in permissions or required not in permissions:
        raise PermissionDenied("Engine permission required.")
    return context
