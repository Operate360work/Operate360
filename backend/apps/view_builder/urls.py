from django.urls import path
from .views import ViewsAPI, DetailAPI, ValidateAPI, ActionAPI, VersionsAPI, RecordsAPI

base = 'partner/views/'
urlpatterns = [
    path(base, ViewsAPI.as_view(), name='builder-views'),
    path(base+'validate/', ValidateAPI.as_view(), name='builder-view-validate'),
    path(base+'<uuid:view_id>/', DetailAPI.as_view(), name='builder-view-detail'),
    path(base+'<uuid:view_id>/versions/', VersionsAPI.as_view(), name='builder-view-versions'),
    path(base+'<uuid:view_id>/versions/<int:version>/', VersionsAPI.as_view(), name='builder-view-version'),
    path(base+'<uuid:view_id>/records/', RecordsAPI.as_view(), name='builder-view-records'),
    path(base+'<uuid:view_id>/records/<uuid:record_id>/', RecordsAPI.as_view(), name='builder-view-record'),
]
urlpatterns += [path(base+'<uuid:view_id>/'+action+'/', ActionAPI.as_view(action=action), name='builder-view-'+action) for action in ('publish','archive','restore')]
