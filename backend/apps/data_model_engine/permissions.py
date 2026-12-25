from apps.access_management.services import partner_membership, engine_payload
from apps.organizations.models import OrganizationMembership
from rest_framework.exceptions import PermissionDenied

def member_for(request, action, lock=False):
    member=partner_membership(request)
    if lock:
        OrganizationMembership.objects.select_for_update().get(pk=member.pk)
        member=partner_membership(request)
    permissions=engine_payload(member).get('data_model_designer',[])
    if 'view' not in permissions or action not in permissions:
        raise PermissionDenied('Data Model Engine permission required.')
    return member
