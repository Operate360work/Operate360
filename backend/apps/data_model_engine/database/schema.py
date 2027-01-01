from django.db import connection
from ..models import DataModel
from ..services.validation import TYPES, fail
from .naming import allocate_name, organization_schema

def q(name):
    return '"'+name.replace('"','""')+'"'

def table(model):
    return q(organization_schema(model.organization_id))+'.'+q(model.physical_table)

def plan(model):
    s=model.schema; old=model.published_schema; ops=[]
    if not old:
        model.physical_table_name = allocate_name(model)
    t=table(model)
    if old and (old['key']!=s['key'] or old['strategy']!=s['strategy']): fail('Published key and strategy cannot change.')
    previous={f['id']:f for f in old['fields']} if old else {}
    current={f['id']:f for f in s['fields']}
    for fid,f in previous.items():
        n=current.get(fid)
        if not n or any(n[k]!=f[k] for k in ('key','type','storage','unique','indexed','primaryKey','system','deprecated')): fail('Published fields cannot be removed or structurally changed.')
        if n['required'] != f['required']:
            if n['required'] or f['primaryKey'] or f['system']:
                fail('Making a published field required or changing system/primary key nullability is not supported.')
            if f['storage'] == 'column':
                ops.append(f'ALTER TABLE {t} ALTER COLUMN {q(f["key"])} DROP NOT NULL')
    if not old:
        org=str(model.organization_id)
        legacy = any(f['key']=='id' and f['system'] for f in s['fields'])
        identity = 'id uuid PRIMARY KEY' if legacy else '_record_id uuid NOT NULL UNIQUE'
        ops.append(f'CREATE TABLE {t} ({identity}, organization_id uuid NOT NULL REFERENCES public.ubos_organizations(id) CHECK (organization_id = \'{org}\'::uuid), data jsonb NOT NULL DEFAULT \'{{}}\'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())')
    for f in s['fields']:
        if f['system'] or f['id'] in previous: continue
        if old and f['required']: fail('New published fields must be optional.')
        if f['storage']=='column':
            col=q(f['key']); ops.append(f'ALTER TABLE {t} ADD COLUMN {col} {TYPES[f["type"]]}' + (' NOT NULL' if f['required'] else '') + (' PRIMARY KEY' if f['primaryKey'] else ' UNIQUE' if f['unique'] else ''))
            if f['indexed'] and not f['unique']: ops.append(f'CREATE INDEX ON {t} ({col})')
    oldrels={r['id']:r for r in old['relationships']} if old else {}
    rels={r['id']:r for r in s['relationships']}
    if any(rels.get(k)!=v for k,v in oldrels.items()): fail('Published relationships cannot be changed or removed.')
    for r in s['relationships']:
        f=current[r['fieldId']]
        target=DataModel.objects.filter(pk=r['targetModelId'],organization_id=model.organization_id,archived=False,is_del=False,version__gt=0).first()
        if not target: fail('Relationship target must be a published model in this organization.')
        tf=next((x for x in target.published_schema['fields'] if x['id']==r['targetFieldId']),None)
        if not tf or tf['deprecated'] or not tf['unique'] or tf['storage']!='column' or tf['type']!=f['type']: fail('Invalid relationship target field.')
        if r['id'] not in oldrels:
            col=q(f['key']); ops.append(f'ALTER TABLE {t} ADD FOREIGN KEY ({col}) REFERENCES {table(target)} ({q(tf["key"])}) ON DELETE RESTRICT')
            if r['type']=='one-to-one' and not f['unique']: ops.append(f'ALTER TABLE {t} ADD UNIQUE ({col})')
    return ops

def execute(ops):
    with connection.cursor() as cursor:
        cursor.execute("SET LOCAL lock_timeout = '5s'")
        cursor.execute("SET LOCAL statement_timeout = '30s'")
        for op in ops: cursor.execute(op)
