from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import BuilderForm
from .bindings import validate_binding
from apps.access_management.services import engine_context
from .services import (form_membership, form_schema, form_payload, owned_form,
                       editable, publish, lifecycle_action, version_payload, owner_fields)


@method_decorator(never_cache, name='dispatch')
class FormAPIView(APIView):
    permission_classes = [IsAuthenticated]


class BuilderFormsView(FormAPIView):
    def get(self, request):
        member = form_membership(request, 'view')
        forms = BuilderForm.objects.filter(**owner_fields(member), is_del=False).order_by('-updated_at')
        return Response([form_payload(f) for f in forms])

    @transaction.atomic
    def post(self, request):
        member = form_membership(request, 'create', lock=True)
        schema = form_schema(request.data)
        if schema.get("modelBinding") is not None:
            engine_context(request, "data_model_designer", "view")
            validate_binding(schema, member.organization_id)
        form = BuilderForm.objects.create(**owner_fields(member), schema=schema)
        return Response(form_payload(form), status=201)


class BuilderFormDetailView(FormAPIView):
    def get(self, request, form_id):
        return Response(form_payload(owned_form(form_membership(request, 'view'), form_id)))

    @transaction.atomic
    def patch(self, request, form_id):
        member = form_membership(request, 'edit', lock=True)
        form = owned_form(member, form_id, lock=True)
        editable(form)
        # New builders send the exact updatedAt returned by the GET/save.
        # This check is inside the existing row lock, so two editors cannot
        # both overwrite the same draft revision. Legacy clients may omit it.
        if isinstance(request.data, dict) and 'expectedUpdatedAt' in request.data and request.data.get('expectedUpdatedAt') != form.updated_at.isoformat():
            return Response({'detail': 'This form was changed by another session. Export your unsaved JSON if needed, then reopen the form and reapply your changes.'}, status=409)
        form.schema = form_schema(request.data)
        if form.schema.get("modelBinding") is not None:
            engine_context(request, "data_model_designer", "view")
            validate_binding(form.schema, member.organization_id)
        form.save(update_fields=['schema', 'updated_at'])
        return Response(form_payload(form))

    @transaction.atomic
    def delete(self, request, form_id):
        form = owned_form(form_membership(request, 'delete', lock=True), form_id, lock=True)
        form.is_del = True
        form.is_published = False
        form.save(update_fields=['is_del', 'is_published', 'updated_at'])
        return Response(status=204)


class BuilderFormPublishView(FormAPIView):
    @transaction.atomic
    def post(self, request, form_id):
        member = form_membership(request, 'publish', lock=True)
        form = owned_form(member, form_id, lock=True)
        form_schema({'schema': form.schema}, publishing=True)
        if form.schema.get('modelBinding') is not None:
            engine_context(request, 'data_model_designer', 'view')
            validate_binding(form.schema, member.organization_id, publishing=True)
        return Response(form_payload(publish(form, request.user)))


class BuilderFormLifecycleView(FormAPIView):
    action = ''

    @transaction.atomic
    def post(self, request, form_id):
        form = owned_form(form_membership(request, self.action if self.action in ('archive', 'restore') else 'publish', lock=True), form_id, lock=True)
        return Response(form_payload(lifecycle_action(form, self.action)))


class BuilderFormVersionsView(FormAPIView):
    def get(self, request, form_id):
        form = owned_form(form_membership(request, 'view'), form_id)
        return Response([version_payload(version) for version in form.versions.all()])


class BuilderFormVersionDetailView(FormAPIView):
    def get(self, request, form_id, version):
        form = owned_form(form_membership(request, 'view'), form_id)
        return Response(version_payload(get_object_or_404(form.versions, version=version), include_schema=True))


class BuilderFormValidateView(FormAPIView):
    def post(self, request):
        # View permission alone is sufficient for a non-persisting schema check.
        member = form_membership(request, 'view')
        schema = form_schema(request.data, publishing=True)
        if schema.get('modelBinding') is not None:
            engine_context(request, 'data_model_designer', 'view')
            validate_binding(schema, member.organization_id, publishing=True)
        return Response({'valid': True})
