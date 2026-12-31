from django.db import transaction, IntegrityError, DatabaseError
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.access_management.services import engine_context
from apps.form_builder.services import owner_fields
from apps.form_builder.bindings import fail
from apps.organizations.models import Organization
from .models import AutomationDefinition, AutomationVersion
from .validation import validate

ENGINES = {'rule':'rule_engine', 'workflow':'workflow_designer'}


def with_versions(qs):
    return qs.prefetch_related(Prefetch('versions', queryset=AutomationVersion.objects.filter(is_del=False).order_by('version')))


def payload(row):
    return {'draft':row.draft, 'archived':row.archived, 'updatedAt':row.updated_at.isoformat(),
            'versions':[{'version':v.version, 'publishedAt':v.created_at.isoformat(), 'schema':v.schema} for v in row.versions.all()]}


def body(request):
    if not isinstance(request.data, dict): fail('Expected an object.')
    return request.data


def protect_rule(context, row):
    if row.kind != 'rule': return
    # Check server-owned drafts and immutable versions regardless of caller's workflow grants.
    workflows=with_versions(AutomationDefinition.objects.filter(**owner_fields(context), kind='workflow', is_del=False))
    for w in workflows:
        for schema in [w.draft, *(v.schema for v in w.versions.all())]:
            if any(n.get('ruleId')==str(row.pk) for n in schema.get('nodes', [])):
                fail('Rule is referenced by a workflow draft or published version. Remove the dependent workflow first.')


@method_decorator(never_cache, name='dispatch')
class AutomationAPI(APIView):
    permission_classes = [IsAuthenticated]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError): exc=ValidationError('Database constraint violation. No changes committed.')
        elif isinstance(exc, DatabaseError): exc=ValidationError('Database operation failed. No changes committed.')
        return super().handle_exception(exc)

    def scope(self, request, kind, action, write=False):
        context=engine_context(request, ENGINES[kind], action, lock=write)
        if write: Organization.objects.select_for_update().get(pk=context.organization_id)
        qs=AutomationDefinition.objects.filter(**owner_fields(context), kind=kind, is_del=False)
        return context, qs.select_for_update() if write else qs

    def save(self, request, kind, context, row=None):
        data=body(request); publish=data.get('publish',False)
        if type(publish) is not bool: fail('Invalid publish flag.')
        if publish: engine_context(request, ENGINES[kind], 'publish')
        schema=validate(kind,data.get('schema'),request,context,publish)
        if row is None:
            if AutomationDefinition.objects.filter(pk=schema['id']).exists(): fail('Definition ID already exists. Reload or create a new ID.')
            row=AutomationDefinition.objects.create(pk=schema['id'],kind=kind,**owner_fields(context),created_by=request.user,draft=schema)
        else:
            if row.archived: fail('Restore the archived definition before editing.')
            if schema['id']!=str(row.pk): fail('Definition ID does not match URL.')
            if data.get('updatedAt')!=row.updated_at.isoformat(): fail('Definition changed in another session. Reload before saving.')
            row.draft=schema
        if publish:
            last=row.versions.filter(version=row.version).first() if row.version else None
            if last is None or last.schema!=schema:
                row.version+=1
                AutomationVersion.objects.create(definition=row,version=row.version,schema=schema,published_by=request.user)
        row.save(update_fields=['draft','version','updated_at'])
        return payload(row)


class ListAPI(AutomationAPI):
    def get(self, request, kind):
        _, qs=self.scope(request,kind,'view')
        return Response([payload(row) for row in with_versions(qs.order_by('-updated_at'))])

    @transaction.atomic
    def post(self, request, kind):
        context,_=self.scope(request,kind,'create',True)
        return Response(self.save(request,kind,context),status=201)


class DetailAPI(AutomationAPI):
    def get(self, request, kind, definition_id):
        _,qs=self.scope(request,kind,'view')
        return Response(payload(get_object_or_404(with_versions(qs),pk=definition_id)))

    @transaction.atomic
    def patch(self, request, kind, definition_id):
        context,qs=self.scope(request,kind,'edit',True)
        return Response(self.save(request,kind,context,get_object_or_404(qs,pk=definition_id)))

    @transaction.atomic
    def delete(self, request, kind, definition_id):
        context,qs=self.scope(request,kind,'delete',True)
        row=get_object_or_404(qs,pk=definition_id)
        protect_rule(context,row)
        row.is_del=True; row.save(update_fields=['is_del','updated_at'])
        return Response(status=204)


class ArchiveAPI(AutomationAPI):
    @transaction.atomic
    def post(self, request, kind, definition_id, action):
        context,qs=self.scope(request,kind,action,True)
        row=get_object_or_404(qs,pk=definition_id)
        if action=='archive': protect_rule(context,row)
        row.archived=action=='archive'; row.save(update_fields=['archived','updated_at'])
        return Response(payload(row))
