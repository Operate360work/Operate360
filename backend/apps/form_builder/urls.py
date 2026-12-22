from django.urls import path
from . import views

urlpatterns = [
    path('partner/forms/', views.BuilderFormsView.as_view(), name='builder-forms'),
    path('partner/forms/validate/', views.BuilderFormValidateView.as_view(), name='builder-form-validate'),
    path('partner/forms/<uuid:form_id>/', views.BuilderFormDetailView.as_view(), name='builder-form-detail'),
    path('partner/forms/<uuid:form_id>/publish/', views.BuilderFormPublishView.as_view(), name='builder-form-publish'),
    path('partner/forms/<uuid:form_id>/unpublish/', views.BuilderFormLifecycleView.as_view(action='unpublish'), name='builder-form-unpublish'),
    path('partner/forms/<uuid:form_id>/archive/', views.BuilderFormLifecycleView.as_view(action='archive'), name='builder-form-archive'),
    path('partner/forms/<uuid:form_id>/restore/', views.BuilderFormLifecycleView.as_view(action='restore'), name='builder-form-restore'),
    path('partner/forms/<uuid:form_id>/versions/', views.BuilderFormVersionsView.as_view(), name='builder-form-versions'),
    path('partner/forms/<uuid:form_id>/versions/<int:version>/', views.BuilderFormVersionDetailView.as_view(), name='builder-form-version-detail'),
]
