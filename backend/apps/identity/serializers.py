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

class OrganizationUpdateSerializer(serializers.ModelSerializer):
    workspace = serializers.RegexField(
        regex=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=3, max_length=63,
        required=False,
    )
    owner = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(max_length=254, required=False)

    class Meta:
        model = Organization
        fields = ["name", "workspace", "owner", "email", "status"]

    def validate_workspace(self, value):
        if value == self.instance.workspace:
            return value
        # Reuse registration rules, including reserved names and deleted rows.
        return OrganizationCreateSerializer().validate_workspace(value)

    def validate(self, attrs):
        if "owner" not in attrs and "email" not in attrs:
            return attrs
        membership = self.instance.memberships.select_related("user").filter(
            role=OrganizationMembership.Role.OWNER, is_del=False, user__is_del=False
        ).first()
        if membership is None:
            raise serializers.ValidationError({"owner": "No existing owner account."})
        user = membership.user
        if "email" in attrs:
            attrs["email"] = attrs["email"].strip().lower()
            if User.objects.filter(email__iexact=attrs["email"]).exclude(pk=user.pk).exists():
                raise serializers.ValidationError({"email": "This email is already registered."})
        changed = attrs.get("owner", user.full_name) != user.full_name or attrs.get("email", user.email) != user.email
        if changed and (user.is_platform_admin or user.is_superuser or user.is_staff or user.memberships.exclude(organization=self.instance).exists()):
            raise serializers.ValidationError({"owner": "Shared or privileged user accounts must be edited separately."})
        self.owner_user = user
        return attrs

    def update(self, instance, validated_data):
        owner = validated_data.pop("owner", None)
        email = validated_data.pop("email", None)
        if owner is not None or email is not None:
            user = self.owner_user
            if owner is not None:
                user.full_name = owner
            if email is not None:
                user.email = email
            user.save(update_fields=["full_name", "email", "updated_at"])
        return super().update(instance, validated_data)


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


