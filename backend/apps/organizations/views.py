from typing import Any, TypedDict, cast
from django.contrib.auth import authenticate, logout
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.cache import never_cache
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.throttling import ScopedRateThrottle
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership
from apps.identity.permissions import IsPlatformAdministrator, IsOrganizationMember
from .serializers import OrganizationCreateSerializer, OrganizationSerializer, OrganizationUpdateSerializer
from .services import OrganizationService


@method_decorator(csrf_protect, name="dispatch")
class OrganizationRegisterView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "registration"

    def post(self, request):

        serializer = OrganizationCreateSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        data = cast(
            dict[str, Any],
            serializer.validated_data,
        )

        try:
            organization = (
                OrganizationService.create_organization(
                    data
                )
            )

        except IntegrityError:

            return Response(
                {
                    "detail": (
                        "Workspace or email already exists."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        return Response(
            {
                "detail": (
                    "Organization created successfully."
                ),
                "id": str(organization.id),
                "name": organization.name,
                "workspace": organization.workspace,
                "status": organization.status,
            },
            status=status.HTTP_201_CREATED,
        )


class AdminOrganizationListCreateView(APIView):

    permission_classes = [
        IsPlatformAdministrator
    ]

    def get(self, request):

        organizations = (
            OrganizationService.get_organizations()
        )

        serializer = OrganizationSerializer(
            organizations,
            many=True,
        )

        return Response(serializer.data)

    def post(self, request):

        serializer = OrganizationCreateSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        data = cast(
            dict[str, Any],
            serializer.validated_data,
        )

        try:
            organization = (
                OrganizationService.create_organization(
                    data
                )
            )

        except IntegrityError:

            return Response(
                {
                    "detail": (
                        "Workspace or email already exists."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        organization = (
            OrganizationService.get_organizations()
            .get(pk=organization.pk)
        )

        return Response(
            OrganizationSerializer(organization).data,
            status=status.HTTP_201_CREATED,
        )


class AdminOrganizationDetailView(APIView):

    permission_classes = [
        IsPlatformAdministrator
    ]

    def get(self, request, organization_id):

        organization = get_object_or_404(
            OrganizationService.get_organizations(),
            pk=organization_id,
        )

        return Response(
            OrganizationSerializer(organization).data
        )

    def patch(self, request, organization_id):

        try:
            with transaction.atomic():
                organization = get_object_or_404(
                    Organization.objects.select_for_update().filter(is_del=False),
                    pk=organization_id,
                )
                serializer = OrganizationUpdateSerializer(
                    organization, data=request.data, partial=True,
                )
                serializer.is_valid(raise_exception=True)
                serializer.save()
                organization = OrganizationService.get_organizations().get(pk=organization_id)
                return Response(OrganizationSerializer(organization).data)
        except IntegrityError:
            return Response({"detail": "Workspace or email already exists."}, status=status.HTTP_409_CONFLICT)

    def delete(self, request, organization_id):
        with transaction.atomic():
            organization = get_object_or_404(
                Organization.objects.select_for_update().filter(is_del=False),
                pk=organization_id,
            )
            organization.is_del = True
            organization.save(update_fields=["is_del", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class OrganizationDashboardView(APIView):

    permission_classes = [
        IsOrganizationMember
    ]

    def get(self, request):

        organization = request.organization

        membership = request.membership

        user = cast(User, request.user)

        total_users = (
            organization.memberships
            .filter(
                is_active=True,
                is_del=False,
                user__is_active=True,
                user__is_del=False,
            )
            .count()
        )

        return Response({
            "organizationId": str(organization.id),
            "organizationName": organization.name,
            "workspace": organization.workspace,
            "fullName": user.full_name,
            "email": user.email,
            "role": membership.role,
            "totalUsers": total_users,
            "status": organization.status,
        })
