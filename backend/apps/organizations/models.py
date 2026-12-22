from django.conf import settings
from django.db import models
from django.core.validators import RegexValidator
from apps.core.models import BaseModel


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
        settings.AUTH_USER_MODEL,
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
