from django.urls import path
from apps.automation_engine.views import ListAPI, DetailAPI, ArchiveAPI

base = 'partner/rules/'
urlpatterns = [
    path(base, ListAPI.as_view(), {'kind': 'rule'}, name='automation-rule-list'),
    path(base+'<uuid:definition_id>/', DetailAPI.as_view(), {'kind': 'rule'}, name='automation-rule-detail'),
    path(base+'<uuid:definition_id>/archive/', ArchiveAPI.as_view(), {'kind': 'rule', 'action': 'archive'}, name='automation-rule-archive'),
    path(base+'<uuid:definition_id>/restore/', ArchiveAPI.as_view(), {'kind': 'rule', 'action': 'restore'}, name='automation-rule-restore'),
]
