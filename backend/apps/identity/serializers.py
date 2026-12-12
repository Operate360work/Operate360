from django.contrib.auth.password_validation import (
    validate_password,
)

from django.core.exceptions import (
    ValidationError as DjangoValidationError,
)

from rest_framework import serializers

from .models import (
    User,
    Organization,
    OrganizationMembership,
)


# ==========================================
# ADMINISTRATOR LOGIN
# ==========================================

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


# ==========================================
# CREATE ORGANIZATION
# ==========================================

class OrganizationCreateSerializer(
    serializers.Serializer
):

    organizationName = serializers.CharField(
        max_length=255,
    )

    workspace = serializers.RegexField(
        regex=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
        min_length=3,
        max_length=63,
    )

    fullName = serializers.CharField(
        max_length=150,
    )

    email = serializers.EmailField(
        max_length=254,
    )

    password = serializers.CharField(
        write_only=True,
        min_length=8,
        max_length=128,
        trim_whitespace=False,
    )

    confirmPassword = serializers.CharField(
        write_only=True,
        max_length=128,
        trim_whitespace=False,
    )

    def validate_email(self, value):

        return value.strip().lower()

    def validate_workspace(self, value):

        reserved = {
            "admin",
            "api",
            "www",
            "login",
            "register",
            "support",
            "static",
            "media",
            "system",
            "operate360",
            "ubos",
        }

        if value in reserved:

            raise serializers.ValidationError(
                "This workspace name is reserved."
            )

        if Organization.objects.filter(
            workspace=value
        ).exists():

            raise serializers.ValidationError(
                "This workspace is already registered."
            )

        return value

    def validate(self, attrs):

        if attrs["password"] != attrs["confirmPassword"]:

            raise serializers.ValidationError({
                "confirmPassword": (
                    "Passwords do not match."
                )
            })

        existing_user = User.objects.filter(
            email=attrs["email"]
        ).exists()

        if existing_user:

            raise serializers.ValidationError({
                "email": (
                    "An account with this email already exists."
                )
            })

        candidate_user = User(
            email=attrs["email"],
            full_name=attrs["fullName"],
        )

        try:

            validate_password(
                attrs["password"],
                user=candidate_user,
            )

        except DjangoValidationError as error:

            raise serializers.ValidationError({
                "password": list(error.messages)
            })

        return attrs


# ==========================================
# USER RESPONSE
# ==========================================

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


# ==========================================
# ORGANIZATION DASHBOARD RESPONSE
# ==========================================

class OrganizationSerializer(
    serializers.ModelSerializer
):

    owner = serializers.SerializerMethodField()

    email = serializers.SerializerMethodField()

    users = serializers.IntegerField(
        source="active_user_count",
        read_only=True,
    )

    registeredDate = serializers.DateTimeField(
    source="created_at",
    format="%d %b %Y",  # pyright: ignore[reportArgumentType]
    read_only=True,
    )

    class Meta:

        model = Organization

        fields = [
            "id",
            "name",
            "workspace",
            "owner",
            "email",
            "users",
            "registeredDate",
            "status",
        ]

    def get_owner(self, obj):

        owners = obj.owner_memberships

        return (
            owners[0].user.full_name
            if owners
            else ""
        )

    def get_email(self, obj):

        owners = obj.owner_memberships

        return (
            owners[0].user.email
            if owners
            else ""
        )


# ==========================================
# ORGANIZATION UPDATE
# ==========================================

class OrganizationUpdateSerializer(
    serializers.ModelSerializer
):

    class Meta:

        model = Organization

        fields = [
            "name",
            "status",
        ]