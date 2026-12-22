from django.db import transaction
from django.db.models import Count, Prefetch, Q
from apps.identity.models import User
from .models import Organization, OrganizationMembership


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
