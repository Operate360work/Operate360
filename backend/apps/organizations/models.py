from django.conf import settings
from django.db import models
from django.db.models.functions import Lower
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

    business_schema = models.CharField(max_length=63, null=True, blank=True, unique=True, editable=False)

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


class Partner(BaseModel):
    """An independent implementation partner, not a business organization."""

    class Status(models.TextChoices):
        PENDING = "Pending", "Pending"
        ACTIVE = "Active", "Active"
        SUSPENDED = "Suspended", "Suspended"
        ARCHIVED = "Archived", "Archived"

    name = models.CharField(max_length=255)
    code = models.CharField(max_length=63, unique=True)
    type = models.CharField(max_length=10, choices=[("Internal", "Internal"), ("External", "External")])
    contact_person = models.CharField(max_length=150)
    email = models.EmailField(max_length=254, unique=True)
    phone = models.CharField(max_length=20, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True,
                                on_delete=models.PROTECT, related_name="partner_profile")

    class Meta:
        db_table = "ubos_partners"
        ordering = ["-created_at"]

    

class PartnerOrganization(BaseModel):
    """Explicit assignment of a real customer to an implementation partner.
    
    Initially one managing partner per customer; a partner may manage many customers.
    """
    partner = models.ForeignKey(Partner, on_delete=models.PROTECT, related_name="clients")
    organization = models.OneToOneField(Organization, on_delete=models.PROTECT, related_name="implementation_assignment")

    class Meta:
        db_table = "ubos_partner_organizations"


class PartnerRole(BaseModel):
    partner = models.ForeignKey(Partner, on_delete=models.PROTECT, related_name="team_roles")
    name = models.CharField(max_length=100)
    permissions = models.JSONField(default=list)

    class Meta:
        db_table = "ubos_partner_roles"
        constraints = [
            models.UniqueConstraint(Lower("name"), "partner", name="ubos_partner_role_name_ci"),
        ]


class PartnerMember(BaseModel):
    """One independent partner login. The public member ID is its user ID."""
    partner = models.ForeignKey(Partner, on_delete=models.PROTECT, related_name="team_members")
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="partner_member")
    role = models.ForeignKey(PartnerRole, on_delete=models.PROTECT)
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="partner_reports")
    designation = models.CharField(max_length=100)
    grants = models.JSONField(default=list)

    class Meta:
        db_table = "ubos_partner_members"
        indexes = [models.Index(fields=["partner", "manager"], name="ubos_partner_manager_idx")]
