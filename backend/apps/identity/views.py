from typing import Any, TypedDict, cast

from django.contrib.auth import authenticate, logout
from django.db import IntegrityError, transaction
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import (
    csrf_protect,
    ensure_csrf_cookie,
)
from django.views.decorators.cache import never_cache
from django.shortcuts import get_object_or_404

from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import (
    AllowAny,
    IsAuthenticated,
)
from rest_framework.throttling import ScopedRateThrottle

from .models import (
    User,
    Organization,
    OrganizationMembership,
)

from .serializers import (
    AdminUserInputSerializer,
    AdminLoginSerializer,
    OrganizationLoginSerializer,
    OrganizationCreateSerializer,
    OrganizationSerializer,
    OrganizationUpdateSerializer,
)

from .services import (
    AdminUserService, managed_users, managed_user_payload,
    OrganizationService,
    AuthenticationService,
)

from .permissions import (
    IsPlatformAdministrator,
    IsOrganizationMember,
)


# ==========================================
# VALIDATED DATA TYPE DEFINITIONS
# ==========================================

class AdminLoginData(TypedDict):
    email: str
    password: str
    rememberMe: bool


class OrganizationLoginData(AdminLoginData):
    workspace: str


# ==========================================
# CSRF TOKEN INITIALIZATION
# ==========================================

@method_decorator(ensure_csrf_cookie, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class CsrfTokenView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):

        return Response({
            "detail": "CSRF cookie initialized."
        })


# ==========================================
# PLATFORM ADMIN LOGIN
# ==========================================

@method_decorator(csrf_protect, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class AdminLoginView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):

        serializer = AdminLoginSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        data = cast(
            AdminLoginData,
            serializer.validated_data,
        )

        user = cast(
            User | None,
            authenticate(
                request=request,
                email=data["email"],
                password=data["password"],
            ),
        )

        if (
            not isinstance(user, User)
            or not user.is_platform_admin
            or not user.is_active
            or user.is_del
        ):
            return Response(
                {
                    "detail": (
                        "Invalid administrator email "
                        "or password."
                    )
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        AuthenticationService.create_session(
            request=request,
            user=user,
            scope="platform",
            remember_me=data["rememberMe"],
        )

        return Response(
            AuthenticationService.session_response(
                user=user,
                scope="platform",
            )
        )


# ==========================================
# PUBLIC ORGANIZATION REGISTRATION
# ==========================================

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


# ==========================================
# ORGANIZATION LOGIN
# ==========================================

@method_decorator(csrf_protect, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class OrganizationLoginView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):

        serializer = OrganizationLoginSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        data = cast(
            OrganizationLoginData,
            serializer.validated_data,
        )

        user = cast(
            User | None,
            authenticate(
                request=request,
                email=data["email"],
                password=data["password"],
            ),
        )

        invalid_response = {
            "detail": (
                "Invalid workspace, email address "
                "or password."
            )
        }

        if not isinstance(user, User) or not user.is_active or user.is_del:

            return Response(
                invalid_response,
                status=status.HTTP_401_UNAUTHORIZED,
            )

        membership = (
            OrganizationMembership.objects
            .select_related("organization")
            .filter(
                user=user,
                organization__workspace=data["workspace"],
                organization__is_del=False,
                is_del=False,
                is_active=True,
            )
            .first()
        )

        if membership is None:

            return Response(
                invalid_response,
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if (
            membership.organization.status
            != Organization.Status.ACTIVE
        ):

            return Response(
                {
                    "detail": (
                        "This organization is not active. "
                        "Contact your administrator."
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        AuthenticationService.create_session(
            request=request,
            user=user,
            scope="organization",
            remember_me=data["rememberMe"],
            membership=membership,
        )

        return Response(
            AuthenticationService.session_response(
                user=user,
                scope="organization",
                membership=membership,
            )
        )


# ==========================================
# CURRENT AUTHENTICATED SESSION
# ==========================================

def partner_memberships(user):
    if (not isinstance(user, User) or not user.is_active or user.is_del
            or user.is_platform_admin or user.is_staff or user.is_superuser):
        return OrganizationMembership.objects.none()
    if user.memberships.filter(is_del=False, role__in=["Owner", "Admin"]).exists():
        return OrganizationMembership.objects.none()
    return OrganizationMembership.objects.select_related("organization").filter(
        user=user, is_active=True, is_del=False, role__in=["Manager", "Employee"],
        organization__is_del=False, organization__status=Organization.Status.ACTIVE,
    ).order_by("pk")


@method_decorator(csrf_protect, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class PartnerLoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        serializer = AdminLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = authenticate(request=request, email=data["email"], password=data["password"])
        membership = partner_memberships(user).first()
        if membership is None:
            return Response({"detail": "Invalid partner email or password, or account unavailable."},
                            status=status.HTTP_401_UNAUTHORIZED)
        AuthenticationService.create_session(request=request, user=user, scope="partner",
            remember_me=data["rememberMe"], membership=membership)
        return Response(AuthenticationService.session_response(user=user, scope="partner", membership=membership))


@method_decorator(never_cache, name="dispatch")
class CurrentSessionView(APIView):

    permission_classes = [AllowAny]

    def get(self, request):

        if not request.user.is_authenticated:

            return Response({
                "authenticated": False,
            })

        user = cast(User, request.user)

        scope = request.session.get("auth_scope")

        if (
            scope == "platform"
            and user.is_platform_admin
            and user.is_active
            and not user.is_del
        ):

            return Response(
                AuthenticationService.session_response(
                    user=user,
                    scope="platform",
                )
            )

        if scope == "partner":
            membership = partner_memberships(user).filter(
                organization_id=request.session.get("organization_id")
            ).first()
            if membership is not None:
                return Response(AuthenticationService.session_response(
                    user=user, scope="partner", membership=membership))

        if scope == "organization":

            membership = (
                AuthenticationService.get_membership(
                    request
                )
            )

            if membership is not None:

                return Response(
                    AuthenticationService.session_response(
                        user=user,
                        scope="organization",
                        membership=membership,
                    )
                )

        logout(request)

        return Response({
            "authenticated": False,
        })


# ==========================================
# LOGOUT
# ==========================================

@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):

    permission_classes = [IsAuthenticated]

    def post(self, request):

        logout(request)

        return Response({
            "detail": "Logged out successfully."
        })


# ==========================================
# ADMIN ORGANIZATIONS: LIST AND CREATE
# ==========================================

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


# ==========================================
# ADMIN ORGANIZATION: VIEW AND UPDATE
# ==========================================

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


# ==========================================
# ORGANIZATION DASHBOARD
# ==========================================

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


class AdminUserListCreateView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def get(self, request):
        return Response([managed_user_payload(user) for user in managed_users()])

    def post(self, request):
        serializer = AdminUserInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            user = AdminUserService.create(serializer.validated_data)
        except IntegrityError:
            return Response({'detail': 'Email or membership already exists.'}, status=409)
        return Response(managed_user_payload(user), status=status.HTTP_201_CREATED)


class AdminUserDetailView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def get(self, request, user_id):
        return Response(managed_user_payload(get_object_or_404(managed_users(), pk=user_id)))

    def patch(self, request, user_id):
        try:
            with transaction.atomic():
                user = AdminUserService.locked_user(user_id)
                serializer = AdminUserInputSerializer(user, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                user = AdminUserService.update(user, serializer.validated_data)
                return Response(managed_user_payload(user))
        except IntegrityError:
            return Response({'detail': 'Email or membership already exists.'}, status=409)

    def delete(self, request, user_id):
        AdminUserService.soft_delete(user_id)
        return Response(status=status.HTTP_204_NO_CONTENT)
