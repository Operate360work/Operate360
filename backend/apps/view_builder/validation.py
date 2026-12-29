"""Validate JSON view definitions and resolve tenant-scoped published sources."""
import json
from uuid import UUID
from rest_framework.exceptions import ValidationError
from apps.access_management.services import engine_context
from apps.form_builder.bindings import model_version, fields_for, validate_binding
from apps.form_builder.models import BuilderForm
from apps.form_builder.services import owner_fields


def fail(message):
    raise ValidationError({'schema': [message]})


def require(condition, message):
    if not condition:
        fail(message)


def obj(value, keys, name):
    require(isinstance(value, dict) and set(value) == set(keys.split()), f'Invalid {name}.')
    return value


def string(value, maximum=255, required=False):
    return isinstance(value, str) and len(value) <= maximum and (not required or bool(value.strip()))


def uuid(value):
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        fail('Invalid UUID.')


def resolve_form(request, context, schema, action):
    ref = schema['actions'][action]
    require(bool(ref), f'{action} action is disabled.')
    engine_context(request, 'form_builder', 'view')
    try:
        form_id, version = ref.split('@')
        form_id, version = uuid(form_id), int(version)
    except (ValueError, TypeError):
        fail('Invalid published form reference.')
    form = BuilderForm.objects.filter(**owner_fields(context), pk=form_id, version=version, is_published=True, is_archived=False, is_del=False).first()
    require(form is not None and form.published_schema is not None, 'Bound form is unavailable or has a newer publication. Rebind the view.')
    binding_result = validate_binding(form.published_schema, context.organization_id, publishing=True, mode=action)
    require(binding_result is not None, 'Form has no server-side model binding. Re-save and publish the form.')
    model, snapshot, binding = binding_result
    require(str(model.pk) == schema['modelId'] and snapshot.version == schema['modelVersion'], 'Form must bind to the same model and version.')
    return form.published_schema, binding, snapshot


def validate(request, context, schema, *, publishing=False):
    require(isinstance(schema, dict), 'Expected a view schema.')
    try:
        require(len(json.dumps(schema, allow_nan=False).encode()) <= 1024 * 1024, 'View schema too large.')
    except (ValueError, TypeError, RecursionError):
        fail('Invalid JSON schema.')
    obj(schema, 'schemaVersion id name description modelId modelVersion type columns settings actions kanban calendar conditional', 'view schema')
    require(type(schema['schemaVersion']) is int and schema['schemaVersion'] == 1, 'Unsupported schema version.')
    schema_id = uuid(schema['id'])
    require(str(schema_id) == schema['id'], 'Use a canonical view UUID.')
    require(string(schema['name'], 255, publishing) and string(schema['description'], 10000), 'Invalid view name or description.')
    require(schema['type'] in ('table','kanban','calendar'), 'Invalid view type.')
    engine_context(request, 'data_model_designer', 'view')
    model, snapshot = model_version(context.organization_id, schema['modelId'], schema['modelVersion'])
    require(str(model.pk) == schema['modelId'], 'Use a canonical model UUID.')
    fields = fields_for(snapshot)
    def field(value, optional=False, types=None):
        return isinstance(value, str) and ((optional and value == '') or (value in fields and (types is None or fields[value]['type'] in types)))
    columns = schema['columns']
    require(isinstance(columns, list) and len(columns) <= 500, 'Invalid columns.')
    seen = set()
    for col in columns:
        obj(col, 'fieldId label width align format searchable sortable filterable', 'column')
        require(field(col['fieldId']) and col['fieldId'] not in seen, 'Missing or duplicate column field.')
        seen.add(col['fieldId'])
        require(string(col['label'], 255, publishing) and type(col['width']) is int and 60 <= col['width'] <= 600, 'Invalid column label or width.')
        require(col['align'] in ('left','center','right') and col['format'] in ('plain','currency','date','badge'), 'Invalid column format.')
        require(all(type(col[k]) is bool for k in ('searchable','sortable','filterable')), 'Invalid column flags.')
    settings = obj(schema['settings'], 'search sort filter pagination pageSize density stripe csv delete', 'settings')
    require(all(type(settings[k]) is bool for k in ('search','sort','filter','pagination','stripe','csv','delete')), 'Invalid settings flags.')
    require(type(settings['pageSize']) is int and settings['pageSize'] in (5,10,20,50) and settings['density'] in ('compact','comfortable'), 'Invalid pagination or density.')
    actions = obj(schema['actions'], 'create edit details', 'actions')
    for ref in actions.values():
        require(string(ref, 100), 'Invalid form reference.')
        if ref:
            parts = ref.split('@')
            require(len(parts) == 2 and parts[1].isdigit() and len(parts[1]) <= 9 and int(parts[1]) > 0, 'Invalid form reference.')
            uuid(parts[0])
    kanban = obj(schema['kanban'], 'groupFieldId titleFieldId cardFieldIds groups movable', 'kanban')
    require(field(kanban['groupFieldId'], True, {'text'}) and field(kanban['titleFieldId'], True), 'Invalid Kanban field.')
    require(isinstance(kanban['cardFieldIds'], list) and len(kanban['cardFieldIds']) <= 500 and all(field(f) for f in kanban['cardFieldIds']), 'Invalid Kanban card fields.')
    require(isinstance(kanban['groups'], list) and len(kanban['groups']) <= 200 and all(string(g,255,True) for g in kanban['groups']) and len(set(kanban['groups'])) == len(kanban['groups']) and type(kanban['movable']) is bool, 'Invalid Kanban groups.')
    calendar = obj(schema['calendar'], 'dateFieldId titleFieldId colorFieldId', 'calendar')
    require(field(calendar['dateFieldId'], True, {'date','datetime'}) and field(calendar['titleFieldId'], True) and field(calendar['colorFieldId'], True), 'Invalid calendar field.')
    conditional = obj(schema['conditional'], 'fieldId equals color', 'conditional formatting')
    require(field(conditional['fieldId'], True) and string(conditional['equals'],1000) and conditional['color'] in ('amber','green','red','blue'), 'Invalid conditional formatting.')
    if publishing:
        require(schema['type'] != 'table' or bool(columns), 'Select at least one table column.')
        require(schema['type'] != 'kanban' or bool(kanban['groupFieldId'] and kanban['titleFieldId']), 'Kanban requires grouping and title fields.')
        require(schema['type'] != 'calendar' or bool(calendar['dateFieldId'] and calendar['titleFieldId']), 'Calendar requires date and title fields.')
        for action, ref in actions.items():
            if ref:
                resolve_form(request, context, schema, action)
    return schema
