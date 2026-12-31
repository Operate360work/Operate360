import re
from uuid import UUID
from rest_framework.exceptions import ValidationError

TYPES = {'uuid':'uuid','text':'text','integer':'integer','decimal':'numeric','boolean':'boolean','date':'date','datetime':'timestamptz'}
FLAGS = ('primaryKey','required','unique','indexed','system','deprecated')
RESERVED = {'data','created_at','updated_at','tableoid','xmin','xmax','cmin','cmax','ctid'}

def fail(message):
    raise ValidationError(message)

def identifier(value):
    return isinstance(value,str) and re.fullmatch(r'[a-z][a-z0-9_]{0,62}',value)

def uuid_value(value):
    try: return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError): fail('Invalid UUID.')

def validate(raw):
    if not isinstance(raw,dict): fail('Expected schema object.')
    s = {k:raw.get(k) for k in ('name','key','description','strategy','fields','relationships')}
    if not isinstance(s['name'],str) or not s['name'].strip() or len(s['name'])>255 or not identifier(s['key']): fail('Invalid model name or key.')
    if not isinstance(s['description'],str) or len(s['description'])>10000 or s['strategy'] not in ('strict','jsonb','hybrid'): fail('Invalid description or strategy.')
    if not isinstance(s['fields'],list) or not 2<=len(s['fields'])<=100 or not isinstance(s['relationships'],list) or len(s['relationships'])>100: fail('Invalid field or relationship count.')
    ids=set(); keys=set(); fields=[]
    for f in s['fields']:
        if not isinstance(f,dict): fail('Invalid field.')
        f={k:f.get(k) for k in ('id','label','key','type','storage',*FLAGS)}
        f['id']=uuid_value(f['id']); k=f['key']
        if not identifier(k) or k in RESERVED or k in keys or f['id'] in ids: fail('Invalid or duplicate field key/ID.')
        if not isinstance(f['label'],str) or not f['label'].strip() or len(f['label'])>255 or f['type'] not in tuple(TYPES) or f['storage'] not in ('column','jsonb') or any(type(f[x]) is not bool for x in FLAGS): fail('Invalid field configuration.')
        legacy_id = k == 'id' and f['system']
        system = k == 'organization_id' or legacy_id
        if f['system'] != system: fail('Only organization_id is a system field in new models.')
        if system and (f['type'] != 'uuid' or f['storage'] != 'column' or not f['required'] or f['deprecated']): fail('Invalid system field.')
        if k == 'organization_id':
            if f['primaryKey'] or f['unique']: fail('Organization ID cannot be a primary or unique key.')
            f['label'] = 'Organization ID'
        if f['primaryKey'] and (not f['required'] or not f['unique'] or f['deprecated'] or f['storage'] != 'column'): fail('Primary key must be an active, required, unique column.')
        if f["deprecated"] and f["required"]: fail("Required fields cannot be deprecated.")
        if not system and ((s['strategy']=='strict' and f['storage']!='column') or (s['strategy']=='jsonb' and f['storage']!='jsonb' and not f['primaryKey'])): fail('Storage strategy mismatch.')
        if f['storage']=='jsonb' and (f['unique'] or f['indexed']): fail('JSONB unique/index flags are not supported yet.')
        ids.add(f['id']); keys.add(k); fields.append(f)
    if 'organization_id' not in keys: fail('Organization ID is required.')
    if sum(f['primaryKey'] for f in fields) != 1: fail('Select exactly one primary key.')
    if any(f['key']=='id' and f['system'] and not f['primaryKey'] for f in fields): fail('Legacy system ID must remain primary.')
    s['fields']=fields; rels=[]; seen=set(); sources=set(); byid={f['id']:f for f in fields}
    for r in s['relationships']:
        if not isinstance(r,dict): fail('Invalid relationship.')
        r={k:uuid_value(r.get(k)) for k in ('id','fieldId','targetModelId','targetFieldId')} | {'type':r.get('type')}
        f=byid.get(r['fieldId'])
        if not f or f['system'] or f['deprecated'] or f['storage']!='column' or r['type'] not in ('many-to-one','one-to-one') or r['id'] in seen or r['fieldId'] in sources: fail('Invalid relationship source.')
        seen.add(r['id']); sources.add(r['fieldId']); rels.append(r)
    s['relationships']=rels
    return s
