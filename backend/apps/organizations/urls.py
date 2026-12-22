from django.urls import path
from . import views

urlpatterns = [
    path("auth/organization/register/", views.OrganizationRegisterView.as_view(), name="organization-register"),
    path("admin/organizations/", views.AdminOrganizationListCreateView.as_view(), name="admin-organizations"),
    path("admin/organizations/<uuid:organization_id>/", views.AdminOrganizationDetailView.as_view(), name="admin-organization-detail"),
    path("workspace/dashboard/", views.OrganizationDashboardView.as_view(), name="workspace-dashboard"),
]
