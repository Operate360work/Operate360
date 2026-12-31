from copy import deepcopy
from django.db import transaction, DatabaseError, IntegrityError
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.access_management.services import engine_context
from apps.organizations.models import Organization
from apps.form_builder.services import owner_fields
from apps.form_builder.bindings import model_version, fields_for, form_fields, validate_details
from apps.data_model_engine.services.records import records
from .models import BuilderView, ViewVersion
from .validation import validate, resolve_form, fail


def payload(view):
    return {'draft': view.draft, 'published': view.published, 'version': view.version,
            'archived': view.archived, 'updatedAt': view.updated_at.isoformat()}


def version_payload(version):
    return {'version':version.version, 'schema':version.schema,
            'publishedAt':version.created_at.isoformat(), 'publishedBy':str(version.published_by_id)}


@method_decorator(never_cache, name='dispatch')
class ViewAPI(APIView):
    permission_classes = [IsAuthenticated]

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            exc = ValidationError('Database constraint violation. No changes committed.')
        elif isinstance(exc, DatabaseError):
            exc = ValidationError('Database operation failed. No changes committed.')
        return super().handle_exception(exc)

    def scope(self, request, action, write=False):
        context = engine_context(request, 'view_builder', action, lock=write)
        if write:
            Organization.objects.select_for_update().get(pk=context.organization_id)
        qs = BuilderView.objects.filter(**owner_fields(context), is_del=False)
        return context, qs.select_for_update() if write else qs

    def schema(self, request, context, publishing=False):
        if not isinstance(request.data, dict):
            fail('Expected a schema object.')
        return validate(request, context, request.data.get('schema'), publishing=publishing)


class ViewsAPI(ViewAPI):
    def get(self, request):
        _, qs = self.scope(request, 'view')
        return Response([payload(v) for v in qs.order_by('-updated_at')])

    @transaction.atomic
    def post(self, request):
        context, _ = self.scope(request, 'create', True)
        schema = self.schema(request, context)
        if BuilderView.objects.filter(pk=schema['id']).exists():
            fail('View ID already exists. Reload the library or create a new ID.')
        view = BuilderView.objects.create(pk=schema['id'], **owner_fields(context), created_by=request.user, draft=schema)
        return Response(payload(view), status=201)


class DetailAPI(ViewAPI):
    def get(self, request, view_id):
        _, qs = self.scope(request, 'view')
        return Response(payload(get_object_or_404(qs, pk=view_id)))

    @transaction.atomic
    def patch(self, request, view_id):
        context, qs = self.scope(request, 'edit', True)
        view = get_object_or_404(qs, pk=view_id)
        if view.archived:
            fail('Restore the view before editing.')
        schema = self.schema(request, context)
        expected = request.data.get('updatedAt')
        if expected is not None and expected != view.updated_at.isoformat():
            fail('View changed in another session. Reload before saving.')
        if schema['id'] != str(view.pk):
            fail('View ID does not match URL.')
        view.draft = schema
        view.save(update_fields=['draft','updated_at'])
        return Response(payload(view))

    @transaction.atomic
    def delete(self, request, view_id):
        _, qs = self.scope(request, 'delete', True)
        view = get_object_or_404(qs, pk=view_id)
        view.is_del = True
        view.save(update_fields=['is_del','updated_at'])
        return Response(status=204)


class ValidateAPI(ViewAPI):
    def post(self, request):
        context, _ = self.scope(request, 'view')
        self.schema(request, context, publishing=True)
        return Response({'valid': True})


class ActionAPI(ViewAPI):
    action = ''

    @transaction.atomic
    def post(self, request, view_id):
        context, qs = self.scope(request, self.action, True)
        view = get_object_or_404(qs, pk=view_id)
        if self.action in ('archive','restore'):
            view.archived = self.action == 'archive'
            view.save(update_fields=['archived','updated_at'])
        else:
            if view.archived:
                fail('Restore the view before publishing.')
            if isinstance(request.data, dict) and 'expectedDraft' in request.data and request.data['expectedDraft'] != view.draft:
                fail('Draft changed in another session. Reload before publishing.')
            validate(request, context, view.draft, publishing=True)
            if view.published != view.draft:
                view.version += 1
                view.published = deepcopy(view.draft)
                ViewVersion.objects.create(view=view, version=view.version, schema=view.published, published_by=request.user)
                view.save(update_fields=['version','published','updated_at'])
        return Response(payload(view))


class VersionsAPI(ViewAPI):
    def get(self, request, view_id, version=None):
        _, qs = self.scope(request, 'view')
        view = get_object_or_404(qs, pk=view_id)
        if version is not None:
            return Response(version_payload(get_object_or_404(view.versions, version=version)))
        return Response([version_payload(v) for v in view.versions.all()])


class RecordsAPI(ViewAPI):
    """Published view actions, not a second record store. Reuse model record validation/SQL."""
    @transaction.atomic
    def run(self, request, view_id, record_id=None):
        method = request.method
        action = {'GET':'view','POST':'create','PATCH':'edit','DELETE':'delete'}[method]
        # View-definition edit/create grants are also the runtime action grants.
        context, qs = self.scope(request, action, True)
        view = get_object_or_404(qs, pk=view_id, archived=False, version__gt=0)
        schema = view.published
        if not schema:
            fail('Published view required.')
        engine_context(request, 'data_model_designer', 'view_records')
        if action != 'view':
            engine_context(request, 'data_model_designer', action + '_records')
        model, snapshot = model_version(context.organization_id, schema['modelId'], schema['modelVersion'])
        model = type(model).objects.select_for_update().get(pk=model.pk)
        if method == 'GET':
            expected = request.query_params.get('version')
            if expected is not None and expected != str(view.version):
                fail('View publication changed. Reopen the published view.')
            try:
                limit, offset = int(request.query_params.get('limit',50)), int(request.query_params.get('offset',0))
            except ValueError:
                fail('Invalid pagination.')
            if not 1 <= limit <= 200 or not 0 <= offset <= 1000000:
                fail('Invalid pagination.')
            return Response(records(model, method, record_id=record_id, limit=limit, offset=offset))
        expected = request.query_params.get('version') if method == 'DELETE' else request.data.get('version') if isinstance(request.data, dict) else None
        if (str(expected) != str(view.version)):
            fail('View publication changed. Reopen the published view.')
        if (method == 'POST' and record_id is not None) or (method != 'POST' and record_id is None):
            fail('Invalid record endpoint.')
        if method == 'DELETE':
            if not schema['settings']['delete']:
                raise PermissionDenied('Delete is disabled for this view.')
            records(model, method, record_id=record_id)
            return Response(status=204)
        form_schema, binding, snapshot = resolve_form(request, context, schema, action)
        fields = fields_for(snapshot)
        values = request.data.get('values')
        if not isinstance(values, dict):
            fail('Expected record values.')
        if request.data.get('operation') == 'move':
            if method != 'PATCH' or schema['type'] != 'kanban' or not schema['kanban']['movable']:
                raise PermissionDenied('Card movement is disabled.')
            allowed = {fields[schema['kanban']['groupFieldId']]['key']}
            if set(values) != allowed:
                fail('Card movement may only change the grouping field.')
        else:
            allowed = {fields[target]['key'] for node in form_fields(form_schema['nodes'])
                       if (target := binding['fields'].get(node['id'])) is not None}
        values=dict(values)
        details=values.pop('__details',None)
        child_specs=validate_details(form_schema,context.organization_id,model,snapshot,binding,action)
        if child_specs: engine_context(request, 'data_model_designer', 'create_records')
        if child_specs:
            if method!='POST' or not isinstance(details,dict) or set(details)!=set(child_specs): fail('Expected child rows for every bound grid.')
            if model.version!=snapshot.version: fail('Parent model version changed; republish the form.')
            for gid,(child,version,parent,fk,mapping,node) in child_specs.items():
                child=type(child).objects.select_for_update().get(pk=child.pk)
                if child.version!=version.version: fail('Child model version changed; republish the form.')
                rows=details[gid]; generation=node['generation']
                if generation['kind']!='manual' or not isinstance(rows,list) or not generation['minInstances']<=len(rows)<=generation['maxInstances']: fail('Invalid child row count.')
                if any(not isinstance(row,dict) for row in rows): fail('Invalid child row.')
        elif details is not None: fail('Unexpected child rows.')
        if not set(values).issubset(allowed):
            fail('Only fields mapped to this published action may be changed.')
        result = records(model, method, values, record_id=record_id)
        for gid,(child,version,parent,fk,mapping,node) in child_specs.items():
            parent_value=result.get(parent['key'],result.get('data',{}).get(parent['key']))
            if parent_value is None: fail('Parent relationship value missing.')
            for row in details[gid]:
                body={key:row[node_id] for node_id,key in mapping.items() if node_id in row}
                body[fk['key']]=parent_value
                records(child,'POST',body)
        return Response(result, status=201 if method == 'POST' else 200)

    get = post = patch = delete = run
