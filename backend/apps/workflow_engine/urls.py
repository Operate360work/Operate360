from django.urls import path
from apps.automation_engine.views import ListAPI, DetailAPI, ArchiveAPI

base = 'partner/workflows/'
urlpatterns = [
    path(base, ListAPI.as_view(), {'kind': 'workflow'}, name='automation-workflow-list'),
    path(base+'<uuid:definition_id>/', DetailAPI.as_view(), {'kind': 'workflow'}, name='automation-workflow-detail'),
    path(base+'<uuid:definition_id>/archive/', ArchiveAPI.as_view(), {'kind': 'workflow', 'action': 'archive'}, name='automation-workflow-archive'),
    path(base+'<uuid:definition_id>/restore/', ArchiveAPI.as_view(), {'kind': 'workflow', 'action': 'restore'}, name='automation-workflow-restore'),
]
