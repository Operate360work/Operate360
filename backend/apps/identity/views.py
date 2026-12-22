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


from .models import UserEngineAccess
from rest_framework.exceptions import PermissionDenied, ValidationError

ENGINE_CODES = ("form_builder", "application_builder", "dashboard_builder", "report_builder", "workflow_designer", "rule_engine", "data_model_designer", "access_management")
FORM_PERMISSIONS = ("view", "create", "edit", "delete", "export", "publish")

def engine_payload(membership):
    return {row.engine: row.permissions for row in UserEngineAccess.objects.filter(membership=membership, is_del=False)}

class AdminEngineAccessView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def membership(self, user_id, organization_id):
        user = get_object_or_404(managed_users(), pk=user_id)
        return get_object_or_404(user.memberships.filter(is_del=False, role__in=["Manager", "Employee"]), organization_id=organization_id)

    def get(self, request, user_id, organization_id):
        return Response(engine_payload(self.membership(user_id, organization_id)))

    @transaction.atomic
    def put(self, request, user_id, organization_id):
        membership = self.membership(user_id, organization_id)
        OrganizationMembership.objects.select_for_update().get(pk=membership.pk)
        data = request.data
        if not isinstance(data, dict):
            raise ValidationError("Expected an engine permission object.")
        for code, permissions in data.items():
            allowed = FORM_PERMISSIONS if code == "form_builder" else ()
            if code not in ENGINE_CODES or not isinstance(permissions, list) or any(not isinstance(p, str) or p not in allowed for p in permissions):
                raise ValidationError("Invalid engine or permission.")
        UserEngineAccess.objects.filter(membership=membership).update(is_del=True)
        for code, permissions in data.items():
            UserEngineAccess.objects.update_or_create(membership=membership, engine=code, defaults={"permissions": sorted(set(permissions)), "is_del": False})
        return Response(engine_payload(membership))

@method_decorator(never_cache, name="dispatch")
class PartnerEnginesView(APIView):
    def get(self, request):
        if request.session.get("auth_scope") != "partner":
            raise PermissionDenied()
        membership = partner_memberships(request.user).filter(organization_id=request.session.get("organization_id")).first()
        if membership is None:
            raise PermissionDenied()
        return Response(engine_payload(membership))


from .models import BuilderForm
import json

def form_membership(request, action):
    if request.session.get("auth_scope") != "partner":
        raise PermissionDenied()
    member = partner_memberships(request.user).filter(organization_id=request.session.get("organization_id")).first()
    if member is None:
        raise PermissionDenied()
    permissions = engine_payload(member).get("form_builder", [])
    if "view" not in permissions or action not in permissions:
        raise PermissionDenied("Form Builder permission required.")
    return member

def form_schema(data):
    schema = data.get("schema") if isinstance(data, dict) else None
    if not isinstance(schema, dict) or schema.get("schemaVersion") != 1:
        raise ValidationError("Invalid form schema version.")
    metadata = schema.get("metadata")
    if not isinstance(metadata, dict) or any(not isinstance(metadata.get(k), str) or not metadata[k].strip() or len(metadata[k]) > 255 for k in ("name", "code")):
        raise ValidationError("Form name and code are required (maximum 255 characters).")
    if not isinstance(schema.get("nodes"), list) or not isinstance(schema.get("settings"), dict) or not isinstance(schema.get("groupTemplates"), dict):
        raise ValidationError("Invalid schema structure.")
    if len(json.dumps(schema)) > 2_000_000:
        raise ValidationError("Form schema is too large.")
    return schema

def form_payload(form):
    return {"id": str(form.pk), "schema": form.schema, "updatedAt": form.updated_at.isoformat(), "version": form.version,
            "status": "published" if form.published_schema == form.schema else "draft"}

@method_decorator(never_cache, name="dispatch")
class BuilderFormsView(APIView):
    permission_classes = [IsAuthenticated]
    def get(self, request):
        member = form_membership(request, "view")
        return Response([form_payload(f) for f in BuilderForm.objects.filter(membership=member, is_del=False).order_by("-updated_at")])
    def post(self, request):
        member = form_membership(request, "create")
        form = BuilderForm.objects.create(membership=member, schema=form_schema(request.data))
        return Response(form_payload(form), status=201)

@method_decorator(never_cache, name="dispatch")
class BuilderFormDetailView(APIView):
    permission_classes = [IsAuthenticated]
    def get(self, request, form_id):
        return Response(form_payload(get_object_or_404(BuilderForm, pk=form_id, membership=form_membership(request, "view"), is_del=False)))
    @transaction.atomic
    def patch(self, request, form_id):
        form = get_object_or_404(BuilderForm.objects.select_for_update(), pk=form_id, membership=form_membership(request, "edit"), is_del=False)
        form.schema = form_schema(request.data)
        form.save(update_fields=["schema", "updated_at"])
        return Response(form_payload(form))
    def delete(self, request, form_id):
        form = get_object_or_404(BuilderForm, pk=form_id, membership=form_membership(request, "delete"), is_del=False)
        form.is_del = True
        form.save(update_fields=["is_del", "updated_at"])
        return Response(status=204)

@method_decorator(never_cache, name="dispatch")
class BuilderFormPublishView(APIView):
    permission_classes = [IsAuthenticated]
    @transaction.atomic
    def post(self, request, form_id):
        form = get_object_or_404(BuilderForm.objects.select_for_update(), pk=form_id, membership=form_membership(request, "publish"), is_del=False)
        form_schema({"schema": form.schema})
        form.published_schema = form.schema
        form.version += 1
        form.save(update_fields=["published_schema", "version", "updated_at"])
        return Response(form_payload(form))
