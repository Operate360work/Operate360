from django.urls import path
from apps.automation_engine.views import ListAPI, DetailAPI, ArchiveAPI

from .live_views import LiveRunsAPI

base = 'partner/workflows/'
urlpatterns = [
    path(base+"runs/", LiveRunsAPI.as_view(), name="workflow-live-runs"),
    path(base+"runs/<uuid:run_id>/", LiveRunsAPI.as_view(), name="workflow-live-resume"),
    path(base, ListAPI.as_view(), {'kind': 'workflow'}, name='automation-workflow-list'),
    path(base+'<uuid:definition_id>/', DetailAPI.as_view(), {'kind': 'workflow'}, name='automation-workflow-detail'),
    path(base+'<uuid:definition_id>/archive/', ArchiveAPI.as_view(), {'kind': 'workflow', 'action': 'archive'}, name='automation-workflow-archive'),
    path(base+'<uuid:definition_id>/restore/', ArchiveAPI.as_view(), {'kind': 'workflow', 'action': 'restore'}, name='automation-workflow-restore'),
]
