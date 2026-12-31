from django.contrib import admin
from django.urls import include, path


urlpatterns = [

    path("django-admin/", admin.site.urls),

    path("api/v1/", include("apps.identity.urls")),
    path("api/v1/", include("apps.organizations.urls")),
    path("api/v1/", include("apps.access_management.urls")),
    path("api/v1/", include("apps.form_builder.urls")),
    path("api/v1/", include("apps.data_model_engine.urls")),
    path("api/v1/", include("apps.view_builder.urls")),
    path("api/v1/", include("apps.automation_engine.urls")),

]
