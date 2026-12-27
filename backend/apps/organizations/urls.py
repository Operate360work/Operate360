from django.urls import path
from . import views, partner_admin, partner_clients, partner_team_views

urlpatterns = [
    path("partner/team/workspace/", partner_team_views.WorkspaceView.as_view()),
    path("partner/team/roles/", partner_team_views.RoleView.as_view()),
    path("partner/team/roles/<uuid:role_id>/", partner_team_views.RoleView.as_view()),
    path("partner/team/members/", partner_team_views.MemberView.as_view()),
    path("partner/team/members/<uuid:user_id>/", partner_team_views.MemberView.as_view()),
    path("partner/organizations/", partner_clients.ClientListView.as_view(), name="partner-organizations"),
    path("partner/organizations/select/", partner_clients.SelectClientView.as_view(), name="partner-select-organization"),
    path("partner/organizations/<uuid:organization_id>/", partner_clients.ClientDetailView.as_view(), name="partner-organization-detail"),
    path("admin/partners/", partner_admin.PartnerListView.as_view()),
    path("admin/partners/<uuid:partner_id>/", partner_admin.PartnerDetailView.as_view()),
    path("admin/partners/<uuid:partner_id>/account/", partner_admin.PartnerAccountView.as_view()),
    path("admin/partners/<uuid:partner_id>/engine-access/", partner_admin.PartnerEngineAccessView.as_view()),
    path("admin/partners/<uuid:partner_id>/archive/", partner_admin.PartnerLifecycleView.as_view(action="archive")),
    path("admin/partners/<uuid:partner_id>/restore/", partner_admin.PartnerLifecycleView.as_view(action="restore")),
    path("auth/organization/register/", views.OrganizationRegisterView.as_view(), name="organization-register"),
    path("admin/organizations/", views.AdminOrganizationListCreateView.as_view(), name="admin-organizations"),
    path("admin/organizations/<uuid:organization_id>/", views.AdminOrganizationDetailView.as_view(), name="admin-organization-detail"),
    path("workspace/dashboard/", views.OrganizationDashboardView.as_view(), name="workspace-dashboard"),
]
