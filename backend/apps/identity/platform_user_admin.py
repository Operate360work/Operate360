from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import User
from .permissions import IsPlatformAdministrator
from apps.organizations.partner_admin import PasswordInput


class PlatformUserInput(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    active = serializers.BooleanField(default=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128, required=False)
    confirmPassword = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128, required=False)

    def validate(self, attrs):
        user = self.instance
        email = attrs.get("email", user.email if user else "").lower()
        name = attrs.get("name", user.full_name if user else "")
        attrs["email"] = email
        if User.objects.filter(email__iexact=email).exclude(pk=user.pk if user else None).exists():
            raise ValidationError({"email": "An account with this email already exists."})
        if not user or "password" in attrs or "confirmPassword" in attrs:
            s = PasswordInput(data={k: attrs[k] for k in ("password", "confirmPassword") if k in attrs},
                              context={"candidate": User(email=email, full_name=name)})
            s.is_valid(raise_exception=True)
        attrs.pop("confirmPassword", None)
        return attrs


def payload(user, request):
    return dict(id=str(user.pk), name=user.full_name, email=user.email, active=user.is_active,
                role="Super Admin" if user.is_superuser else "Platform Administrator",
                protected=user.is_superuser or user.pk == request.user.pk)


@method_decorator(never_cache, name="dispatch")
class PlatformUserView(APIView):
    permission_classes = [IsPlatformAdministrator]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            return Response({"detail": "Email already exists."}, status=409)
        return super().handle_exception(exc)

    def require_superuser(self, request):
        if not request.user.is_superuser:
            raise PermissionDenied("Only a super administrator may manage platform administrator accounts.")

    def accounts(self):
        return User.objects.filter(is_platform_admin=True, is_del=False)


class PlatformUserListView(PlatformUserView):
    def get(self, request):
        return Response({"canManage": request.user.is_superuser,
                         "users": [payload(u, request) for u in self.accounts()]})

    @transaction.atomic
    def post(self, request):
        self.require_superuser(request)
        s = PlatformUserInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        u = User.objects.create_user(email=d["email"], full_name=d["name"], password=d["password"],
                                     is_platform_admin=True, is_active=d["active"],
                                     is_superuser=False, is_staff=False)
        return Response(payload(u, request), status=201)


class PlatformUserDetailView(PlatformUserView):
    @transaction.atomic
    def patch(self, request, user_id):
        self.require_superuser(request)
        u = get_object_or_404(self.accounts().select_for_update(), pk=user_id)
        if u.is_superuser or u.pk == request.user.pk:
            raise PermissionDenied("This administrator account is protected.")
        s = PlatformUserInput(u, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        u.email = d.get("email", u.email)
        u.full_name = d.get("name", u.full_name)
        u.is_active = d.get("active", u.is_active)
        if "password" in d:
            u.set_password(d["password"])
        u.save()
        return Response(payload(u, request))
