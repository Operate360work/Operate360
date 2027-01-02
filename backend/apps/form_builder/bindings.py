"""Server-side model bindings, persisted inside each form schema/version."""
from uuid import UUID
from rest_framework.exceptions import ValidationError
from apps.data_model_engine.models import DataModel, DataModelVersion
from apps.data_model_engine.services.field_policy import auto_uuid

COMPATIBLE = {
    'uuid': {'text','select'}, 'text': {'text','textarea','email','phone','url','select','radio'},
    'integer': {'number','slider','rating','select','radio'}, 'decimal': {'number','currency','percentage','calculated'},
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
    return {f['id']: f for f in snapshot.schema['fields'] if not f['system'] and not f['deprecated'] and not (f['primaryKey'] and auto_uuid(f, snapshot.schema))}


def form_fields(nodes):
    for node in nodes:
        if node['kind'] == 'field':
            yield node
        elif node['kind'] == 'layout':
            yield from form_fields(node.get('children', []))
        elif node['kind'] == 'group':
            continue


def validate_binding(schema, organization_id, *, publishing=False, mode='create'):
    binding = schema.get('modelBinding')
    if binding is None:
        return None
    if not isinstance(binding, dict) or not {'modelId','modelVersion','fields'} <= set(binding) or set(binding)-{'modelId','modelVersion','fields','details'} or not isinstance(binding['fields'], dict):
        fail('Invalid form model binding.')
    model, snapshot = model_version(organization_id, binding['modelId'], binding['modelVersion'])
    mapping = binding['fields']
    fields = fields_for(snapshot)
    if any(value is not None and (not isinstance(value, str) or value not in fields) for value in mapping.values()):
        fail('Binding references an unavailable model field.')
    if not publishing:
        return model, snapshot, binding
    validate_model_sources(schema, organization_id)
    validate_details(schema, organization_id, model, snapshot, binding, mode)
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
    if mode == 'create':
        missing = [f['label'] for f in fields.values() if f['required'] and f['id'] not in seen and not auto_uuid(f, snapshot.schema)]
        if missing:
            fail('Required model fields must be mapped or made optional: ' + ', '.join(missing))
    return model, snapshot, binding


def groups(nodes):
    for node in nodes:
        if node['kind']=='group': yield node
        elif node['kind']=='layout': yield from groups(node.get('children',[]))


def validate_details(schema, organization_id, model, snapshot, binding, mode):
    details=binding.get('details',{})
    nodes={g['id']:g for g in groups(schema['nodes'])}
    if not isinstance(details,dict) or set(details)!=set(nodes): fail('Every repeating group must have a child relationship.')
    result={}; used_relationships=set()
    for gid,d in details.items():
        if not isinstance(d,dict) or set(d)!={'modelId','modelVersion','relationshipId','fields'} or not isinstance(d['fields'],dict): fail('Invalid child binding.')
        child,version=model_version(organization_id,d['modelId'],d['modelVersion'])
        rel=next((r for r in version.schema['relationships'] if r['id']==d['relationshipId'] and r['targetModelId']==str(model.pk) and r['type']=='many-to-one'),None)
        if not rel: fail('Invalid child relationship.')
        pair=(str(child.pk),rel['fieldId'])
        if pair in used_relationships: fail('A child relationship may be bound to only one grid.')
        used_relationships.add(pair)
        parent=next((f for f in snapshot.schema['fields'] if f['id']==rel['targetFieldId'] and not f['deprecated']),None)
        fk=next((f for f in version.schema['fields'] if f['id']==rel['fieldId'] and not f['deprecated'] and not f['system']),None)
        if not parent or not fk: fail('Relationship fields unavailable.')
        template=schema['groupTemplates'][nodes[gid]['templateId']]['nodes']
        if list(groups(template)): fail('Nested child groups are unsupported.')
        fields=fields_for(version); seen=set(); mapping={}
        for node in form_fields(template):
            if node['id'] not in d['fields']: fail('Every child field must be mapped or temporary.')
            target=d['fields'][node['id']]
            if target is None: continue
            if not isinstance(target,str) or target not in fields or target==fk['id'] or target in seen or node['type'] not in COMPATIBLE[fields[target]['type']]: fail('Invalid child field mapping.')
            seen.add(target); mapping[node['id']]=fields[target]['key']
        missing = [f['label'] for f in fields.values() if f['required'] and f['id'] not in seen and f['id'] != fk['id'] and not auto_uuid(f, version.schema)]
        if missing: fail('Required child fields must be mapped or made optional: ' + ', '.join(missing))
        result[gid]=(child,version,parent,fk,mapping,nodes[gid])
    return result


def validate_model_sources(schema, organization_id):
    for node in [*form_fields(schema['nodes']),*(n for t in schema.get('groupTemplates',{}).values() for n in form_fields(t['nodes']))]:
        source=node.get('config',{}).get('source') or {}
        source_id=source.get('sourceId','') if source.get('kind')=='registered' else ''
        if not source_id.startswith('model:'): continue
        parts=source_id.split(':')
        if len(parts) not in (4,5): fail('Invalid model dropdown source.')
        try: mid=UUID(parts[1])
        except ValueError: fail('Invalid model dropdown source ID.')
        model=DataModel.objects.filter(pk=mid,organization_id=organization_id,is_del=False,archived=False,version__gt=0).first()
        if not model: fail('Dropdown source model must be published in this organization.')
        fields={f['key']:f for f in model.published_schema['fields'] if not f['system'] and not f['deprecated']}
        value=fields.get(parts[2]); label=fields.get(parts[3])
        if not value or not label or value['type'] not in ('text','uuid','integer') or not (value['unique'] or value['primaryKey']): fail('Dropdown source needs a unique text/UUID/integer value and a label field.')
        if len(parts)==5 and parts[4]:
            for assignment in parts[4].split(','):
                pair=assignment.split('=')
                if len(pair)!=2 or not pair[0] or pair[1] not in fields: fail('Invalid dropdown autofill mapping.')
