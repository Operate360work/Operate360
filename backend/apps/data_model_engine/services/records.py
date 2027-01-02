import json
from uuid import uuid4
from django.db import connection
from rest_framework.exceptions import NotFound
from ..database.schema import q, table
from .validation import fail, uuid_value
from .field_policy import auto_uuid
from rest_framework import serializers

FIELD_TYPES={'uuid':serializers.UUIDField,'text':serializers.CharField,'integer':serializers.IntegerField,'decimal':lambda: serializers.DecimalField(max_digits=38,decimal_places=10),'boolean':serializers.BooleanField,'date':serializers.DateField,'datetime':serializers.DateTimeField}

def _records(model, method, body=None, record_id=None, limit=50, offset=0):
    if model.archived or not model.version: fail('Active published model required.')
    fields={f['key']:f for f in model.published_schema['fields'] if not f['system']}
    t=table(model); org=str(model.organization_id)
    legacy = any(f['key']=='id' and f['system'] for f in model.published_schema['fields'])
    identity = 'id' if legacy else '_record_id'
    identity_sql = q(identity)
    record_id=str(record_id) if record_id else None
    with connection.cursor() as c:
        if method=='GET':
            sql=f'SELECT to_jsonb(r) FROM {t} r WHERE organization_id=%s'; args=[org]
            if record_id: sql+=f' AND {identity_sql}=%s'; args.append(record_id)
            else: sql+=f' ORDER BY {identity_sql} LIMIT %s OFFSET %s'; args.extend([limit,offset])
            c.execute(sql,args); rows=[json.loads(r[0]) if isinstance(r[0],str) else r[0] for r in c.fetchall()]
            if record_id and not rows: raise NotFound()
            return rows[0] if record_id else rows
        if method=='DELETE':
            c.execute(f'DELETE FROM {t} WHERE organization_id=%s AND {identity_sql}=%s',[org,record_id])
            if not c.rowcount: raise NotFound()
            return None
        if not isinstance(body,dict) or any(k not in fields or fields[k]['deprecated'] for k in body): fail('Unknown or read-only record field.')
        cols={}; data={}
        for k,f in fields.items():
            if k not in body:
                if method == 'POST' and auto_uuid(f, model.published_schema):
                    (cols if f['storage']=='column' else data)[k] = str(uuid4())
                    continue
                if method=='POST' and f['required']: fail(f'{k} is required.')
                if method=='POST' and not f['deprecated'] and f['storage']=='jsonb':
                    data[k] = None
                continue
            v=body[k]
            if v == '' and f['type'] != 'text' and not f['required']:
                v = None
            if v is None:
                if f['required']: fail(f'{k} is required.')
            else:
                serializer = serializers.CharField(allow_blank=not f['required'], trim_whitespace=False) if f['type']=='text' else FIELD_TYPES[f['type']]()
                if f['type']=='text' and f['required'] and isinstance(v,str) and not v.strip(): fail(f'{k} is required.')
                v=serializer.run_validation(v)
                if f['type'] in ('uuid','decimal','date','datetime'): v=str(v)
            (cols if f['storage']=='column' else data)[k]=v
        if method=='POST':
            cols.update({identity: str(uuid4()), 'organization_id': org})
            names=list(cols); c.execute(f'INSERT INTO {t} ({", ".join(map(q,names))},data) VALUES ({", ".join(["%s"]*len(names))},%s::jsonb) RETURNING to_jsonb({q(model.physical_table)})',list(cols.values())+[json.dumps(data)])
        else:
            assignments=[q(k)+'=%s' for k in cols]+['data=data || %s::jsonb','updated_at=now()']
            c.execute(f'UPDATE {t} SET {", ".join(assignments)} WHERE organization_id=%s AND {identity_sql}=%s RETURNING to_jsonb({q(model.physical_table)})',list(cols.values())+[json.dumps(data),org,record_id])
        row=c.fetchone()
        if not row: raise NotFound()
        return json.loads(row[0]) if isinstance(row[0],str) else row[0]


def flatten_record(model, row):
    return {f['key']: (row.get('data', {}).get(f['key']) if f['storage']=='jsonb' else row.get(f['key']))
            for f in model.published_schema['fields'] if not f['system'] and not f['deprecated']}


def matching_records(model, field, value, *, cap=10000):
    if model.archived or not model.version: fail('Active published model required.')
    if value is None: return []
    identity = 'id' if any(f['key']=='id' and f['system'] for f in model.published_schema['fields']) else '_record_id'
    # Compare typed JSON values as text, for both physical and JSONB fields.
    column = f'r.data ->> %s' if field['storage']=='jsonb' else f'r.{q(field["key"])}::text'
    args=[str(model.organization_id)] + ([field['key']] if field['storage']=='jsonb' else [])
    if field['type']=='boolean': value=str(value).lower()
    if field['type']=='decimal':
        column=f'({column})::numeric'; comparison='%s::numeric'
    else: comparison='%s'
    with connection.cursor() as c:
        c.execute(f'SELECT to_jsonb(r) FROM {table(model)} r WHERE organization_id=%s AND {column}={comparison} ORDER BY {q(identity)} LIMIT %s', args+[str(value),cap+1])
        rows=[json.loads(r[0]) if isinstance(r[0],str) else r[0] for r in c.fetchall()]
    if len(rows)>cap: fail('Matching record limit exceeded.')
    return rows


def record_identity(row):
    return str(row.get('_record_id') or row['id'])


def records(model, method, body=None, record_id=None, limit=50, offset=0, *, runtime_context=None, actor=None, start_workflows=True, runtime_request=None):
    if method=='GET' or runtime_context is None: return _records(model,method,body,record_id,limit,offset)
    from django.db import transaction
    from apps.rule_engine.runtime import before_write
    from apps.workflow_engine.runtime import start_for_record
    if str(runtime_context.organization_id)!=str(model.organization_id): fail('Organization mismatch.')
    with transaction.atomic():
        previous=_records(model,'GET',record_id=record_id) if method in ('PATCH','DELETE') else None
        if method!='DELETE' and not isinstance(body,dict): fail('Expected record values.')
        body=before_write(runtime_context,model,method,{} if method=='DELETE' else body,previous)
        row=_records(model,method,body,record_id,limit,offset)
        if start_workflows and method!='DELETE':
            if start_for_record(runtime_context,actor,model,method,row,previous,request=runtime_request):
                row=_records(model,'GET',record_id=record_identity(row))
        return row
