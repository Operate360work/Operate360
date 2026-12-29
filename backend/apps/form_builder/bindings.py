"""Server-side model bindings, persisted inside each form schema/version."""
from uuid import UUID
from rest_framework.exceptions import ValidationError
from apps.data_model_engine.models import DataModel, DataModelVersion

COMPATIBLE = {
    'uuid': {'text'}, 'text': {'text','textarea','email','phone','url','select','radio'},
    'integer': {'number','slider','rating'}, 'decimal': {'number','currency','percentage','calculated'},
    'boolean': {'checkbox','toggle'}, 'date': {'date'}, 'datetime': {'datetime'},
}


def fail(message):
    raise ValidationError({'schema': [message]})


def model_version(organization_id, model_id, version):
    try:
        model_id = UUID(str(model_id))
    except (ValueError, TypeError, AttributeError):
        fail('Invalid data model ID.')
    if type(version) is not int or version < 1:
        fail('Invalid model version.')
    model = DataModel.objects.filter(pk=model_id, organization_id=organization_id, is_del=False, archived=False, version__gt=0).first()
    if not model:
        fail('Active published model required.')
    snapshot = DataModelVersion.objects.filter(model=model, version=version, is_del=False).first()
    if not snapshot:
        fail('Published model version unavailable.')
    return model, snapshot


def fields_for(snapshot):
    return {f['id']: f for f in snapshot.schema['fields'] if not f['system'] and not f['deprecated']}


def form_fields(nodes):
    for node in nodes:
        if node['kind'] == 'field':
            yield node
        elif node['kind'] == 'layout':
            yield from form_fields(node.get('children', []))
        elif node['kind'] == 'group':
            fail('Repeating groups are not supported by flat model bindings.')


def validate_binding(schema, organization_id, *, publishing=False, mode='create'):
    binding = schema.get('modelBinding')
    if binding is None:
        return None
    if not isinstance(binding, dict) or set(binding) != {'modelId','modelVersion','fields'} or not isinstance(binding['fields'], dict):
        fail('Invalid form model binding.')
    model, snapshot = model_version(organization_id, binding['modelId'], binding['modelVersion'])
    mapping = binding['fields']
    fields = fields_for(snapshot)
    if any(value is not None and (not isinstance(value, str) or value not in fields) for value in mapping.values()):
        fail('Binding references an unavailable model field.')
    if not publishing:
        return model, snapshot, binding
    nodes = {f['id']: f for f in form_fields(schema['nodes'])}
    # Old mappings of removed form controls must not affect record writes.
    seen = set()
    for node_id, node in nodes.items():
        if node_id not in mapping:
            fail('Every form field must be mapped or marked temporary.')
        target = mapping[node_id]
        if target is None:
            continue
        if target in seen or node['type'] not in COMPATIBLE[fields[target]['type']]:
            fail('Duplicate or incompatible model field binding.')
        seen.add(target)
    if mode == 'create' and any(f['required'] and f['id'] not in seen for f in fields.values()):
        fail('Required model fields must be mapped.')
    return model, snapshot, binding
