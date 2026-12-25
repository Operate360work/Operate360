from django.urls import path
from .views import ModelsView, ValidateView, DetailView, ActionView, VersionsView, RecordsView
base='partner/data-models/'
urlpatterns=[path(base,ModelsView.as_view()),path(base+'validate/',ValidateView.as_view()),path(base+'<uuid:model_id>/',DetailView.as_view()),path(base+'<uuid:model_id>/versions/',VersionsView.as_view()),path(base+'<uuid:model_id>/versions/<int:version>/',VersionsView.as_view()),path(base+'<uuid:model_id>/records/',RecordsView.as_view()),path(base+'<uuid:model_id>/records/<uuid:record_id>/',RecordsView.as_view())]
urlpatterns += [path(base+'<uuid:model_id>/'+action+'/',ActionView.as_view(action=action)) for action in ('publish','archive','restore','migration-preview')]
