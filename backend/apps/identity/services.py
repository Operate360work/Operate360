from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.contrib.auth import login

from .models import (
    User,
    Organization,
    OrganizationMembership,
)

from .serializers import UserSerializer


# ==========================================
# ORGANIZATION CREATION SERVICE
# ==========================================

class OrganizationService:

    @staticmethod
    @transaction.atomic
    def create_organization(data):

        # Create the organization
        organization = Organization.objects.create(
            name=data["organizationName"],
            workspace=data["workspace"],
            status=Organization.Status.ACTIVE,
        )

        # Create the organization owner
        owner = User.objects.create_user(  # pyright: ignore[reportAttributeAccessIssue]
            email=data["email"],
            full_name=data["fullName"],
            password=data["password"],
            is_platform_admin=False,
            is_staff=False,
            is_superuser=False,
        )

        # Assign owner membership
        OrganizationMembership.objects.create(
            organization=organization,
            user=owner,
            role=OrganizationMembership.Role.OWNER,
            is_active=True,
        )

        return organization

    @staticmethod
    def get_organizations():

        owner_queryset = (
            OrganizationMembership.objects
            .filter(
                role=OrganizationMembership.Role.OWNER,
                is_del=False, user__is_del=False,
            )
            .select_related("user")
        )

        return (
            Organization.objects.filter(is_del=False)
            .annotate(
                active_user_count=Count(
                    "memberships",
                    filter=Q(
                        memberships__is_active=True,
                        memberships__is_del=False,
                        memberships__user__is_del=False,
                        memberships__user__is_active=True,
                    ),
                    distinct=True,
                )
            )
            .prefetch_related(
                Prefetch(
                    "memberships",
                    queryset=owner_queryset,
                    to_attr="owner_memberships",
                )
            )
        )


# ==========================================
# AUTHENTICATION SERVICE
# ==========================================

class AuthenticationService:

    @staticmethod
    def create_session(
        request,
        user,
        scope,
        remember_me=False,
        membership=None,
    ):

        login(request, user)

        request.session.pop(
            "organization_id",
            None,
        )

        request.session["auth_scope"] = scope

        if membership is not None:
            request.session["organization_id"] = str(
                membership.organization_id
            )

        request.session.set_expiry(
            60 * 60 * 24 * 14
            if remember_me
            else 0
        )

    @staticmethod
    def get_membership(request):

        organization_id = request.session.get(
            "organization_id"
        )

        if not organization_id:
            return None

        return (
            OrganizationMembership.objects
            .select_related(
                "organization",
                "user",
            )
            .filter(
                organization_id=organization_id,
                user=request.user,
                user__is_active=True,
                user__is_del=False,
                is_active=True,
                is_del=False,
                organization__is_del=False,
                organization__status=Organization.Status.ACTIVE,
            )
            .first()
        )

    @staticmethod
    def session_response(
        user,
        scope,
        membership=None,
    ):

        response = {
            "authenticated": True,
            "scope": scope,
            "user": UserSerializer(user).data,
            "organization": None,
        }

        if membership is not None:
            response["organization"] = {
                "id": str(membership.organization.id),
                "name": membership.organization.name,
                "workspace": membership.organization.workspace,
                "role": membership.role,
                "status": membership.organization.status,
            }

        return response