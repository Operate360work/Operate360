"""Execute published business rules on tenant-scoped records. No user code evaluation."""
from datetime import date, timedelta
from decimal import Decimal, DecimalException, ROUND_HALF_UP, localcontext
import logging
from apps.form_builder.bindings import fields_for, model_version, fail
from apps.form_builder.services import owner_fields
from apps.automation_engine.models import AutomationDefinition
from apps.data_model_engine.services.records import flatten_record, matching_records

log=logging.getLogger(__name__)


def definitions(context, kind, model, trigger):
    for row in AutomationDefinition.objects.filter(**owner_fields(context),kind=kind,archived=False,is_del=False,version__gt=0).order_by('pk'):
        version=row.versions.filter(version=row.version,is_del=False).first()
        if not version: continue
        schema=version.schema
        if schema.get('modelId')==str(model.pk) and schema.get('trigger')==trigger:
            if kind=='rule' and (not schema.get('enabled') or schema.get('category')!='business'): continue
            if schema.get('modelVersion')!=model.version: fail('Republish automation for the current model version: '+schema['name'])
            yield row,version,schema


def numeric(v):
    if isinstance(v,bool) or v is None: fail('Expected numeric operand.')
    try:
        x=Decimal(str(v))
        if not x.is_finite() or abs(x.adjusted())>100: fail('Invalid numeric operand.')
        return x
    except (DecimalException,ValueError): fail('Expected numeric operand.')


def scalar(v):
    if not isinstance(v,Decimal): return v
    result=format(v,'f')
    return (result.rstrip('0').rstrip('.') if '.' in result else result) or '0'


def empty(v): return v is None or (isinstance(v,str) and not v.strip()) or v==[]


def boolean(v):
    if type(v) is not bool: fail('Expected boolean condition.')
    return v


def compare(a,b):
    try: a,b=numeric(a),numeric(b)
    except Exception:
        if not isinstance(a,str) or not isinstance(b,str):
            if a==b: return 0
            fail('Incompatible comparison operands.')
    return (a>b)-(a<b)


def evaluate(e, current, previous, fields, sources=None):
    sources=sources or {}
    def run(x):
        if x['kind']=='literal': return x['value']
        if x['kind']=='field':
            source=x['source']; fid=x['fieldId']
            if source in ('current','previous'):
                return (current if source=='current' else previous).get(fields[fid]['key'])
            f,rows,single=sources[source]; key=f[fid]['key']
            return (rows[0].get(key) if rows else None) if single else [r.get(key) for r in rows]
        fn=x['fn']; args=x['args']
        if fn=='IF': return run(args[1] if boolean(run(args[0])) else args[2])
        if fn=='AND': return all(boolean(run(a)) for a in args)
        if fn=='OR': return any(boolean(run(a)) for a in args)
        if fn=='COALESCE':
            for a in args:
                v=run(a)
                if not empty(v): return v
            return None
        v=[run(a) for a in args]; a=v[0]; b=v[1] if len(v)>1 else None
        if fn in ('ADD','SUBTRACT','MULTIPLY','DIVIDE'):
            p,q=numeric(a),numeric(b)
            if fn=='ADD': return scalar(p+q)
            if fn=='SUBTRACT': return scalar(p-q)
            if fn=='MULTIPLY': return scalar(p*q)
            if q==0: fail('Division by zero.')
            return scalar((p/q).quantize(Decimal('0.000000000001'),rounding='ROUND_DOWN'))
        if fn=='ROUND':
            n=numeric(b)
            if n!=int(n) or not 0<=n<=20: fail('Invalid round precision.')
            return scalar(numeric(a).quantize(Decimal(1).scaleb(-int(n)),rounding=ROUND_HALF_UP))
        if fn=='ABS': return scalar(abs(numeric(a)))
        if fn in ('EQ','NE'):
            equal=a==b and (type(a)==type(b) or (type(a) in (int,float) and type(b) in (int,float)))
            return equal if fn=='EQ' else not equal
        if fn in ('GT','GTE','LT','LTE'):
            c=compare(a,b); return {'GT':c>0,'GTE':c>=0,'LT':c<0,'LTE':c<=0}[fn]
        if fn=='NOT': return not boolean(a)
        if fn=='EMPTY': return empty(a)
        if fn=='CONTAINS': return b in a
        if fn=='CONCAT': return ''.join(v)
        if fn=='TRIM': return a.strip()
        if fn=='UPPER': return a.upper()
        if fn=='LOWER': return a.lower()
        if fn=='LENGTH': return len(a)
        if fn=='DATE_DIFF': return (date.fromisoformat(a)-date.fromisoformat(b)).days
        if fn=='DATE_ADD':
            n=numeric(b)
            if n!=int(n) or abs(n)>365000: fail('Invalid day count.')
            return (date.fromisoformat(a)+timedelta(days=int(n))).isoformat()
        if fn in ('SUM','COUNT','AVG','MIN','MAX'):
            if not isinstance(a,list) or len(a)>10000: fail('Expected bounded list.')
            arr=[x for x in a if x is not None]
            if fn=='COUNT': return len(arr)
            if fn=='SUM': return scalar(sum(map(numeric,arr),Decimal(0)))
            if not arr: return None
            if fn=='AVG': return scalar((sum(map(numeric,arr),Decimal(0))/len(arr)).quantize(Decimal('0.000000000001'),rounding='ROUND_DOWN'))
            from functools import cmp_to_key
            return (min if fn=='MIN' else max)(arr,key=cmp_to_key(compare))
        fail('Unsupported expression function.')
    try:
        with localcontext() as ctx:
            ctx.prec=60
            return run(e)
    except (DecimalException,ValueError,TypeError,AttributeError,KeyError,OverflowError,ZeroDivisionError): fail('Invalid runtime expression.')


def assigned(field, value):
    if value is None: return None
    if field['type']=='integer':
        n=numeric(value)
        if n!=int(n) or abs(n)>2**53-1: fail('Expected safe integer.')
        return int(n)
    if field['type']=='decimal':
        try: return scalar(numeric(value).quantize(Decimal('0.0000000001'),rounding=ROUND_HALF_UP).normalize())
        except DecimalException: fail('Invalid decimal assignment.')
    return value


def execute_rule(schema, context, current, previous, fields):
    sources={}
    for s in schema['sources']:
        model,version=model_version(context.organization_id,s['modelId'],s['version'])
        if model.version!=version.version: fail('Rule lookup model changed; republish rule.')
        f=fields_for(version); value=evaluate(s['match'],current,previous,fields)
        rows=[flatten_record(model,r) for r in matching_records(model,f[s['matchFieldId']],value)]
        if s['mode']=='one' and len(rows)>1: fail('Single-record lookup matched multiple records.')
        sources[s['id']]=(f,rows,s['mode']=='one')
    if schema['category']=='expression': return evaluate(schema['expression'],current,previous,fields,sources),{}
    changes={}
    branch='then' if boolean(evaluate(schema['condition'],current,previous,fields,sources)) else 'otherwise'
    for action in schema[branch]:
        kind=action['kind']
        if kind=='block': fail(action['message'])
        if kind=='warn': log.warning('Business rule %s warning: %s',schema['id'],action['message'])
        if kind=='set':
            field=fields[action['fieldId']]; key=field['key']
            changes[key]=current[key]=assigned(field,evaluate(action['value'],current,previous,fields,sources))
    return None,changes


def before_write(context,model,method,body,previous):
    trigger={'POST':'beforeCreate','PATCH':'beforeUpdate','DELETE':'beforeDelete'}[method]
    rules=[s for _,_,s in definitions(context,'rule',model,trigger) if s.get('enabled') and s.get('category')=='business']
    if not rules: return body
    _,version=model_version(context.organization_id,model.pk,model.version); fields=fields_for(version)
    old=flatten_record(model,previous) if previous else {}; current={**old,**(body or {})}; changes=dict(body or {})
    for schema in sorted(rules,key=lambda s:(s['priority'],s['id'])):
        _,patch=execute_rule(schema,context,current,old,fields); changes.update(patch)
    return changes
