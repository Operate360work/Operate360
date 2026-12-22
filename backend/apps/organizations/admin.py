from django.contrib import admin
from apps.core.admin import NoHardDeleteMixin
from .models import Organization, OrganizationMembership


@admin.register(Organization)
class OrganizationAdmin(NoHardDeleteMixin, admin.ModelAdmin):

    list_display = (
        "name",
        "workspace",
        "status",
        "is_del",
        "created_at",
    )

    list_filter = (
        "status",
        "is_del",
    )

    search_fields = (
        "name",
        "workspace",
    )

    readonly_fields = (
        "created_at",
        "updated_at",
    )

    def has_add_permission(self, request):

        # Organization creation must use the atomic service.
        return False


@admin.register(OrganizationMembership)
class OrganizationMembershipAdmin(NoHardDeleteMixin, admin.ModelAdmin):

    list_display = (
        "organization",
        "user",
        "role",
        "is_del",
        "is_active",
    )

    list_filter = (
        "role",
        "is_del",
        "is_active",
    )

    search_fields = (
        "organization__name",
        "organization__workspace",
        "user__email",
    )
