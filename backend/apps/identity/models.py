import uuid

from django.db import models
from django.db.models.functions import Lower

from django.contrib.auth.models import (
    AbstractBaseUser,
    PermissionsMixin,
)

from django.core.validators import RegexValidator

from .managers import UserManager


# ==========================================
# BASE MODEL
# ==========================================

class BaseModel(models.Model):

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    is_del = models.BooleanField(default=False, db_index=True)

    class Meta:
        abstract = True


# ==========================================
# GLOBAL UBOS USER
# ==========================================

class User(
    AbstractBaseUser,
    PermissionsMixin,
    BaseModel
):

    email = models.EmailField(
        unique=True,
        max_length=254,
    )

    full_name = models.CharField(
        max_length=150,
    )

    is_platform_admin = models.BooleanField(
        default=False,
    )

    is_staff = models.BooleanField(
        default=False,
    )

    is_active = models.BooleanField(
        default=True,
    )

    objects = UserManager()

    USERNAME_FIELD = "email"

    REQUIRED_FIELDS = ["full_name"]

    class Meta:

        db_table = "ubos_users"

        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                Lower("email"),
                name="ubos_unique_email_ci",
            ),
        ]

    def save(self, *args, **kwargs):

        self.email = self.email.strip().lower()

        super().save(*args, **kwargs)

    def __str__(self):

        return self.email


# ==========================================
# ORGANIZATION / TENANT
# ==========================================

class Organization(BaseModel):

    class Status(models.TextChoices):

        ACTIVE = "Active", "Active"

        PENDING = "Pending", "Pending"

        SUSPENDED = "Suspended", "Suspended"

    name = models.CharField(
        max_length=255,
    )

    workspace = models.CharField(
        max_length=63,
        unique=True,

        validators=[
            RegexValidator(
                regex=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
                message=(
                    "Workspace may contain lowercase "
                    "letters, numbers and hyphens."
                ),
            ),
        ],
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:

        db_table = "ubos_organizations"

        ordering = ["-created_at"]

        constraints = [
            models.CheckConstraint(
                condition=models.Q(
                    status__in=[
                        "Active",
                        "Pending",
                        "Suspended",
                    ],
                ),
                name="ubos_valid_organization_status",
            ),
        ]

    def save(self, *args, **kwargs):

        self.workspace = self.workspace.strip().lower()

        super().save(*args, **kwargs)

    def __str__(self):

        return self.name


# ==========================================
# ORGANIZATION MEMBERSHIP
# ==========================================

class OrganizationMembership(BaseModel):

    class Role(models.TextChoices):

        OWNER = "Owner", "Owner"

        ADMIN = "Admin", "Admin"

        MANAGER = "Manager", "Manager"

        EMPLOYEE = "Employee", "Employee"

    organization = models.ForeignKey(
        Organization,
        on_delete=models.CASCADE,
        related_name="memberships",
    )

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="memberships",
    )

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.EMPLOYEE,
    )

    is_active = models.BooleanField(
        default=True,
    )

    class Meta:

        db_table = "ubos_memberships"

        constraints = [

            models.UniqueConstraint(
                fields=["organization", "user"],
                name="ubos_unique_org_membership",
            ),

            models.UniqueConstraint(
                fields=["organization"],
                condition=models.Q(role="Owner"),
                name="ubos_single_org_owner",
            ),

            models.CheckConstraint(
                condition=models.Q(
                    role__in=[
                        "Owner",
                        "Admin",
                        "Manager",
                        "Employee",
                    ],
                ),
                name="ubos_valid_membership_role",
            ),
        ]

        indexes = [
            models.Index(
                fields=[
                    "organization",
                    "role",
                    "is_active",
                ],
                name="ubos_org_role_active_idx",
            ),
        ]

    def __str__(self):

        return (
            f"{self.user.email} - "
            f"{self.organization.workspace} - "
            f"{self.role}"
        )

class UserEngineAccess(BaseModel):
    membership = models.ForeignKey(OrganizationMembership, on_delete=models.CASCADE)
    engine = models.CharField(max_length=64)
    permissions = models.JSONField(default=list)
    class Meta:
        db_table = "ubos_user_engine_access"
        constraints = [models.UniqueConstraint(fields=["membership", "engine"], name="ubos_unique_engine_access")]


class BuilderForm(BaseModel):
    membership = models.ForeignKey(OrganizationMembership, on_delete=models.PROTECT)
    schema = models.JSONField()
    published_schema = models.JSONField(null=True, blank=True)
    version = models.PositiveIntegerField(default=0)
    class Meta:
        db_table = "ubos_builder_forms"
