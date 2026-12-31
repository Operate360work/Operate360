from django.urls import include, path

urlpatterns = [
    path("", include("apps.rule_engine.urls")),
    path("", include("apps.workflow_engine.urls")),
]
