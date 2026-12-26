from django.urls import path
from . import views, platform_user_admin

urlpatterns = [
    path("admin/platform-users/", platform_user_admin.PlatformUserListView.as_view()),
    path("admin/platform-users/<uuid:user_id>/", platform_user_admin.PlatformUserDetailView.as_view()),
    path("auth/csrf/", views.CsrfTokenView.as_view(), name="csrf"),
    path("auth/admin/login/", views.AdminLoginView.as_view(), name="admin-login"),
    path("auth/organization/login/", views.OrganizationLoginView.as_view(), name="organization-login"),
    path("auth/partner/login/", views.PartnerLoginView.as_view(), name="partner-login"),
    path("auth/session/", views.CurrentSessionView.as_view(), name="current-session"),
    path("auth/logout/", views.LogoutView.as_view(), name="logout"),
    path("admin/users/", views.AdminUserListCreateView.as_view(), name="admin-users"),
    path("admin/users/<uuid:user_id>/", views.AdminUserDetailView.as_view(), name="admin-user-detail"),
]
