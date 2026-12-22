from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership


class AdminLoginSerializer(serializers.Serializer):

    email = serializers.EmailField(
        max_length=254,
    )

    password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        max_length=128,
    )

    rememberMe = serializers.BooleanField(
        default=False,
    )

    def validate_email(self, value):

        return value.strip().lower()


# ==========================================
# ORGANIZATION LOGIN
# ==========================================

class OrganizationLoginSerializer(
    AdminLoginSerializer
):

    workspace = serializers.RegexField(
        regex=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
        min_length=3,
        max_length=63,
    )


class UserSerializer(serializers.ModelSerializer):

    fullName = serializers.CharField(
        source="full_name",
        read_only=True,
    )

    isPlatformAdmin = serializers.BooleanField(
        source="is_platform_admin",
        read_only=True,
    )

    class Meta:

        model = User

        fields = [
            "id",
            "email",
            "fullName",
            "isPlatformAdmin",
        ]


MANAGED_USER_ROLES = (OrganizationMembership.Role.MANAGER, OrganizationMembership.Role.EMPLOYEE)

class AdminUserInputSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False,
        max_length=128, required=False)
    organization_id = serializers.PrimaryKeyRelatedField(
        queryset=Organization.objects.filter(is_del=False, status=Organization.Status.ACTIVE))
    role = serializers.ChoiceField(choices=MANAGED_USER_ROLES)
    is_active = serializers.BooleanField(default=True)

    def validate(self, attrs):
        user = self.instance
        if 'email' in attrs:
            attrs['email'] = attrs['email'].strip().lower()
            existing = User.objects.filter(email__iexact=attrs['email'])
            if user:
                existing = existing.exclude(pk=user.pk)
            if existing.exists():
                raise serializers.ValidationError({'email': 'Email already exists, including deleted accounts.'})
        if not user and not attrs.get('password'):
            raise serializers.ValidationError({'password': 'Password is required.'})
        if 'password' in attrs:
            candidate = User(email=attrs.get('email', getattr(user, 'email', '')),
                full_name=attrs.get('full_name', getattr(user, 'full_name', '')))
            try:
                validate_password(attrs['password'], candidate)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({'password': exc.messages})
        return attrs
