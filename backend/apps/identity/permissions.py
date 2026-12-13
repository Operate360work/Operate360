from rest_framework.permissions import BasePermission

from .services import AuthenticationService


# ==========================================
# UBOS PLATFORM ADMINISTRATOR
# ==========================================

class IsPlatformAdministrator(BasePermission):

    message = "Platform administrator access is required."

    def has_permission(self, request, view):

        user = request.user

        return bool(

            user

            and user.is_authenticated

            and user.is_active
            and not user.is_del

            and user.is_platform_admin

            and request.session.get(
                "auth_scope"
            ) == "platform"
        )


# ==========================================
# ORGANIZATION MEMBER
# ==========================================

class IsOrganizationMember(BasePermission):

    message = "An active organization membership is required."

    def has_permission(self, request, view):

        if not request.user.is_authenticated:

            return False

        if request.session.get(
            "auth_scope"
        ) != "organization":

            return False

        membership = (
            AuthenticationService.get_membership(
                request
            )
        )

        if membership is None:

            return False

        request.membership = membership

        request.organization = membership.organization

        return True


# ==========================================
# ORGANIZATION OWNER / ADMINISTRATOR
# ==========================================

class IsOrganizationAdministrator(
    IsOrganizationMember
):

    message = "Organization administrator access is required."

    def has_permission(self, request, view):

        if not super().has_permission(request, view):

            return False

        return request.membership.role in [
            "Owner",
            "Admin",
        ]

class IsBusinessUser(IsOrganizationMember):
    message = "Manager or employee access is required."

    def has_permission(self, request, view):
        return (super().has_permission(request, view)
                and request.membership.role in ("Manager", "Employee"))
