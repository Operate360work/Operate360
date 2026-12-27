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
from apps.organizations.models import Organization, OrganizationMembership, Partner, PartnerMember
from apps.identity.permissions import IsPlatformAdministrator, IsOrganizationMember
from .serializers import AdminLoginSerializer, OrganizationLoginSerializer, AdminUserInputSerializer
from .services import AuthenticationService, AdminUserService, managed_users, managed_user_payload, partner_memberships, partner_profile, independent_partner_session


class AdminLoginData(TypedDict):
    email: str
    password: str
    rememberMe: bool


class OrganizationLoginData(AdminLoginData):
    workspace: str


@method_decorator(ensure_csrf_cookie, name="dispatch")
@method_decorator(never_cache, name="dispatch")
class CsrfTokenView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):

        return Response({
            "detail": "CSRF cookie initialized."
        })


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

        if not isinstance(user, User) or not user.is_active or user.is_del or Partner.objects.filter(user=user).exists() or PartnerMember.objects.filter(user=user).exists():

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
        profile = partner_profile(user)
        if profile is not None:
            AuthenticationService.create_session(request=request, user=user, scope="partner",
                remember_me=data["rememberMe"])
            request.session["partner_id"] = str(profile.pk)
            return Response(independent_partner_session(request, profile, user))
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

        if scope == "partner" and request.session.get("partner_id"):
            profile = partner_profile(user)
            if profile and str(profile.pk) == request.session["partner_id"]:
                return Response(independent_partner_session(request, profile))
            logout(request)
            return Response({"authenticated": False})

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


@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):

    permission_classes = [IsAuthenticated]

    def post(self, request):

        logout(request)

        return Response({
            "detail": "Logged out successfully."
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
