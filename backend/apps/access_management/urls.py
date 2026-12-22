from django.urls import path
from . import views

urlpatterns = [
    path("admin/users/<uuid:user_id>/engine-access/<uuid:organization_id>/", views.AdminEngineAccessView.as_view(), name="admin-engine-access"),
    path("partner/engines/", views.PartnerEnginesView.as_view(), name="partner-engines"),
]
