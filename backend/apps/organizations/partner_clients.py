from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.access_management.services import independent_partner
from apps.identity.services import independent_partner_session
from .models import Organization, PartnerOrganization
from .serializers import OrganizationCreateSerializer, OrganizationSerializer, OrganizationUpdateSerializer
from .services import OrganizationService
from .partner_team import TeamGraph


@method_decorator(never_cache, name="dispatch")
class ClientView(APIView):
    permission_classes = [IsAuthenticated]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            return Response({"detail": "Workspace or email already exists."}, status=409)
        return super().handle_exception(exc)

    def assignments(self, partner, request):
        qs = PartnerOrganization.objects.filter(partner=partner, is_del=False, organization__is_del=False)
        if request.user.pk != partner.user_id:
            qs = qs.filter(organization_id__in=TeamGraph(partner).client_ids(str(request.user.pk)))
        return qs

    def organizations(self, partner, request):
        return OrganizationService.get_organizations().filter(
            pk__in=self.assignments(partner, request).values("organization_id"))

    def locked_organization(self, partner, organization_id, request):
        assignment = get_object_or_404(self.assignments(partner, request).select_for_update(of=("self",)),
                                       organization_id=organization_id)
        return get_object_or_404(Organization.objects.select_for_update(), pk=assignment.organization_id, is_del=False)


class ClientListView(ClientView):
    def get(self, request):
        partner = independent_partner(request)
        return Response(OrganizationSerializer(self.organizations(partner, request), many=True).data)

    @transaction.atomic
    def post(self, request):
        partner = independent_partner(request, lock=True)
        if request.user.pk != partner.user_id:
            raise PermissionDenied("Only the partner owner can create new customer organizations.")
        serializer = OrganizationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        org = OrganizationService.create_organization(serializer.validated_data)
        PartnerOrganization.objects.create(partner=partner, organization=org)
        return Response(OrganizationSerializer(self.organizations(partner, request).get(pk=org.pk)).data, status=201)


class ClientDetailView(ClientView):
    def get(self, request, organization_id):
        partner = independent_partner(request)
        return Response(OrganizationSerializer(get_object_or_404(self.organizations(partner, request), pk=organization_id)).data)

    @transaction.atomic
    def patch(self, request, organization_id):
        partner = independent_partner(request, lock=True)
        TeamGraph(partner).require(str(request.user.pk), "manage_organizations")
        org = self.locked_organization(partner, organization_id, request)
        # Partner can maintain client details/status, but cannot take over the owner's login or email.
        if "email" in request.data or "owner" in request.data:
            raise ValidationError("Client owner credentials must be managed separately.")
        serializer = OrganizationUpdateSerializer(org, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        if org.status != Organization.Status.ACTIVE and request.session.get("organization_id") == str(org.pk):
            request.session.pop("organization_id", None)
        return Response(OrganizationSerializer(OrganizationService.get_organizations().get(pk=org.pk)).data)


class SelectClientView(ClientView):
    @transaction.atomic
    def post(self, request):
        partner = independent_partner(request, lock=True)
        org_id = request.data.get("organizationId") if isinstance(request.data, dict) else None
        if org_id is None:
            request.session.pop("organization_id", None)
        else:
            from uuid import UUID
            try:
                org_id = UUID(str(org_id))
            except (ValueError, TypeError, AttributeError):
                raise ValidationError("Invalid customer organization ID.")
            org = self.locked_organization(partner, org_id, request)
            if org.status != Organization.Status.ACTIVE:
                raise ValidationError("Only active customer organizations can be selected.")
            request.session["organization_id"] = str(org.pk)
        return Response(independent_partner_session(request, partner))
