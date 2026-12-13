from django.urls import path

from .views import (
    AdminUserListCreateView,
    AdminUserDetailView,
    CsrfTokenView,
    UserLoginView,
    UserDashboardView,
    AdminLoginView,
    OrganizationRegisterView,
    OrganizationLoginView,
    CurrentSessionView,
    LogoutView,
    AdminOrganizationListCreateView,
    AdminOrganizationDetailView,
    OrganizationDashboardView,
)


urlpatterns = [
    path("admin/users/", AdminUserListCreateView.as_view(), name="admin-users"),
    path("admin/users/<uuid:user_id>/", AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("auth/user/login/", UserLoginView.as_view(), name="user-login"),
    path("user/dashboard/", UserDashboardView.as_view(), name="user-dashboard"),

    # Authentication

    path(
        "auth/csrf/",
        CsrfTokenView.as_view(),
        name="csrf",
    ),

    path(
        "auth/admin/login/",
        AdminLoginView.as_view(),
        name="admin-login",
    ),

    path(
        "auth/organization/register/",
        OrganizationRegisterView.as_view(),
        name="organization-register",
    ),

    path(
        "auth/organization/login/",
        OrganizationLoginView.as_view(),
        name="organization-login",
    ),

    path(
        "auth/session/",
        CurrentSessionView.as_view(),
        name="current-session",
    ),

    path(
        "auth/logout/",
        LogoutView.as_view(),
        name="logout",
    ),

    # Platform administration

    path(
        "admin/organizations/",
        AdminOrganizationListCreateView.as_view(),
        name="admin-organizations",
    ),

    path(
        "admin/organizations/<uuid:organization_id>/",
        AdminOrganizationDetailView.as_view(),
        name="admin-organization-detail",
    ),

    # Organization workspace

    path(
        "workspace/dashboard/",
        OrganizationDashboardView.as_view(),
        name="workspace-dashboard",
    ),
]