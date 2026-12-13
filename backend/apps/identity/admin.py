from django.contrib import admin

from django.contrib.auth.admin import UserAdmin

from django.contrib.auth.forms import (
    UserCreationForm,
    UserChangeForm,
)

from .models import (
    User,
    Organization,
    OrganizationMembership,
)


class UBOSUserCreationForm(UserCreationForm):

    class Meta(UserCreationForm.Meta):

        model = User

        fields = (
            "email",
            "full_name",
        )


class UBOSUserChangeForm(UserChangeForm):

    class Meta(UserChangeForm.Meta):

        model = User

        fields = "__all__"


class NoHardDeleteMixin:
    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(User)
class UBOSUserAdmin(NoHardDeleteMixin, UserAdmin):

    add_form = UBOSUserCreationForm

    form = UBOSUserChangeForm

    model = User

    ordering = ("email",)

    list_display = (
        "email",
        "full_name",
        "is_platform_admin",
        "is_del",
        "is_active",
        "created_at",
    )

    list_filter = (
        "is_platform_admin",
        "is_staff",
        "is_active",
    )

    search_fields = (
        "email",
        "full_name",
    )

    readonly_fields = (
        "created_at",
        "updated_at",
        "last_login",
    )

    fieldsets = (

        (
            None,
            {
                "fields": (
                    "email",
                    "password",
                )
            },
        ),

        (
            "Personal information",
            {
                "fields": (
                    "full_name",
                )
            },
        ),

        (
            "Permissions",
            {
                "fields": (
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "is_platform_admin",
                    "groups",
                    "user_permissions",
                )
            },
        ),

        (
            "Dates",
            {
                "fields": (
                    "last_login",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )

    add_fieldsets = (

        (
            None,
            {
                "classes": ("wide",),

                "fields": (
                    "email",
                    "full_name",
                    "password1",
                    "password2",
                ),
            },
        ),
    )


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