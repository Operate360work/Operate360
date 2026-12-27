from django.db import transaction
from django.contrib.auth import login
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from .models import User
from apps.organizations.models import Organization, OrganizationMembership, Partner, PartnerOrganization, PartnerMember
from .serializers import UserSerializer, MANAGED_USER_ROLES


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

        request.session.pop("partner_id", None)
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


def managed_users():
    # Never manage privileged users or organization owners/admins here.
    return User.objects.filter(is_del=False, is_platform_admin=False,
        is_staff=False, is_superuser=False).filter(
        memberships__role__in=MANAGED_USER_ROLES, memberships__is_del=False
    ).exclude(partner_profile__isnull=False).exclude(partner_member__isnull=False).exclude(memberships__role__in=['Owner', 'Admin']).distinct().order_by('full_name', 'pk')


def managed_user_payload(user):
    return dict(id=user.pk, full_name=user.full_name, email=user.email,
        is_active=user.is_active, created_at=user.created_at,
        memberships=[dict(organization_id=m.organization_id,
            organization=m.organization.name, role=m.role)
            for m in user.memberships.filter(is_del=False, role__in=MANAGED_USER_ROLES)
            .select_related('organization')])



class AdminUserService:
    @staticmethod
    @transaction.atomic
    def create(data):
        data = dict(data)
        organization = data.pop('organization_id')
        role = data.pop('role')
        user = User.objects.create_user(**data)
        OrganizationMembership.objects.create(user=user, organization=organization, role=role)
        return user

    @staticmethod
    def locked_user(user_id):
        return get_object_or_404(User.objects.select_for_update(), pk=user_id,
                                 pk__in=managed_users().values('pk'))

    @staticmethod
    def update(user, data):
        data = dict(data)
        organization = data.pop('organization_id', None)
        role = data.pop('role', None)
        if organization is not None or role is not None:
            memberships = user.memberships.filter(is_del=False, role__in=MANAGED_USER_ROLES)
            if memberships.count() != 1:
                raise serializers.ValidationError({'detail': 'Membership changes require exactly one existing membership.'})
            membership = memberships.get()
            if organization is not None and organization.pk != membership.organization_id:
                membership.is_del = True
                membership.is_active = False
                membership.save(update_fields=['is_del', 'is_active', 'updated_at'])
                OrganizationMembership.objects.update_or_create(user=user, organization=organization,
                    defaults={'role': role or membership.role, 'is_del': False, 'is_active': True})
            elif role is not None:
                membership.role = role
                membership.save(update_fields=['role', 'updated_at'])
        password = data.pop('password', None)
        for field, value in data.items():
            setattr(user, field, value)
        if password is not None:
            user.set_password(password)
        user.save()
        return user

    @staticmethod
    @transaction.atomic
    def soft_delete(user_id):
        user = AdminUserService.locked_user(user_id)
        user.is_del = True
        user.is_active = False
        user.save(update_fields=['is_del', 'is_active', 'updated_at'])


def partner_memberships(user):
    if (not isinstance(user, User) or not user.is_active or user.is_del
            or user.is_platform_admin or user.is_staff or user.is_superuser):
        return OrganizationMembership.objects.none()
    if Partner.objects.filter(user=user).exists() or PartnerMember.objects.filter(user=user).exists():
        return OrganizationMembership.objects.none()
    if user.memberships.filter(is_del=False, role__in=["Owner", "Admin"]).exists():
        return OrganizationMembership.objects.none()
    return OrganizationMembership.objects.select_related("organization").filter(
        user=user, is_active=True, is_del=False, role__in=["Manager", "Employee"],
        organization__is_del=False, organization__status=Organization.Status.ACTIVE,
    ).order_by("pk")

    

def active_partner(user):
    if not isinstance(user, User) or not user.is_active or user.is_del or user.is_platform_admin or user.is_superuser or user.is_staff:
        return None
    return Partner.objects.filter(user=user, user__is_active=True, user__is_del=False,
                                  status=Partner.Status.ACTIVE, is_del=False).first()


def partner_profile(user):
    from apps.organizations.partner_team import active_team_partner
    return active_partner(user) or active_team_partner(user)


def independent_partner_session(request, profile, user=None):
    response = AuthenticationService.session_response(user or request.user, "partner")
    response["partnerId"] = str(profile.pk)
    response["partnerName"] = profile.name
    actor = str((user or request.user).pk)
    owner = actor == str(profile.user_id)
    response["partnerRole"] = "partner-admin" if owner else "partner-user"
    org_id = request.session.get("organization_id")
    if org_id:
        assignment = PartnerOrganization.objects.filter(partner=profile, is_del=False, organization_id=org_id,
            organization__is_del=False, organization__status=Organization.Status.ACTIVE).select_related("organization").first()
        if assignment and not owner:
            from apps.organizations.partner_team import TeamGraph
            if str(assignment.organization_id) not in TeamGraph(profile).client_ids(actor):
                assignment = None
        if not assignment:
            request.session.pop("organization_id", None)
        if assignment:
            org = assignment.organization
            response["organization"] = {"id": str(org.pk), "name": org.name, "workspace": org.workspace,
                                        "role": "Partner", "status": org.status}
    return response
