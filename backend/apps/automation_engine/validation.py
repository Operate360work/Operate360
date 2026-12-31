"""Bounded JSON definitions; publication additionally resolves authorized dependencies."""
import json
import math
from uuid import UUID
from apps.access_management.services import engine_context
from apps.form_builder.bindings import fields_for, model_version, fail
from apps.form_builder.models import BuilderForm, FormVersion
from apps.form_builder.services import owner_fields
from apps.view_builder.models import BuilderView, ViewVersion
from .models import AutomationVersion

ARITY = {k:(2,2) for k in 'ADD SUBTRACT MULTIPLY DIVIDE ROUND EQ NE GT GTE LT LTE CONTAINS DATE_DIFF DATE_ADD'.split()}
ARITY.update({k:(1,1) for k in 'ABS NOT EMPTY TRIM UPPER LOWER LENGTH SUM COUNT AVG MIN MAX'.split()})
ARITY.update(AND=(2,20), OR=(2,20), COALESCE=(1,20), CONCAT=(1,20), IF=(3,3))


def need(ok, message):
    if not ok:
        fail(message)


def string(v):
    return isinstance(v,str) and bool(v.strip())


def uuid(v):
    try:
        return isinstance(v,str) and str(UUID(v)) == v
    except (ValueError, AttributeError):
        return False


def json_check(v, depth=0, budget=None):
    if budget is None: budget = [0]
    budget[0] += 1
    need(depth <= 40 and budget[0] <= 100000, 'JSON resource limit exceeded.')
    if isinstance(v,dict):
        for k,x in v.items():
            need(k not in ('__proto__','constructor','prototype'), 'Reserved JSON key.')
            json_check(x,depth+1,budget)
    elif isinstance(v,list):
        for x in v: json_check(x,depth+1,budget)
    elif isinstance(v,float): need(math.isfinite(v),'Non-finite number.')
    else: need(v is None or isinstance(v,(str,bool,int)), 'Invalid JSON value.')


def expression(e, fields=None, sources=None, depth=0, budget=None):
    if budget is None: budget=[0]
    budget[0]+=1
    need(isinstance(e,dict) and depth<=12 and budget[0]<=500,'Invalid expression tree.')
    kind=e.get('kind')
    if kind=='literal':
        need('value' in e and len(json.dumps(e['value']))<=20000,'Invalid literal.')
    elif kind=='field':
        source=e.get('source'); fid=e.get('fieldId')
        need(string(source) and isinstance(fid,str),'Invalid field reference.')
        if fields is not None:
            need(fid in (fields if source in ('current','previous') else (sources or {}).get(source,{})), 'Unavailable expression field.')
    elif kind=='call':
        fn=e.get('fn'); args=e.get('args'); arity=ARITY.get(fn) if isinstance(fn,str) else None
        need(arity and isinstance(args,list) and arity[0]<=len(args)<=arity[1], 'Invalid function or arguments.')
        for arg in args: expression(arg,fields,sources,depth+1,budget)
    else: fail('Unsupported expression.')


class Validator:
    def __init__(self, request, context):
        self.request=request; self.context=context; self.cache={}; self.allowed=set()

    def permission(self, engine):
        if engine not in self.allowed:
            engine_context(self.request,engine,'view'); self.allowed.add(engine)

    def fields(self, mid, version):
        self.permission('data_model_designer')
        need(uuid(mid) and type(version) is int and version>0,'Published model required.')
        key=(mid,version)
        if key not in self.cache: self.cache[key]=fields_for(model_version(self.context.organization_id,mid,version)[1])
        return self.cache[key]

    def form(self, fid, version):
        self.permission('form_builder')
        need(uuid(fid) and type(version) is int and version>=0,'Invalid form reference.')
        row=BuilderForm.objects.filter(pk=fid, is_del=False, is_archived=False, **owner_fields(self.context)).first()
        need(row is not None,'Form unavailable.')
        if version==0: return row.schema
        snapshot=FormVersion.objects.filter(form=row,version=version).first()
        need(row.is_published and snapshot is not None,'Published form unavailable.')
        return snapshot.schema

    def view(self, vid, version):
        self.permission('view_builder')
        need(uuid(vid) and type(version) is int and version>0,'Invalid view reference.')
        snapshot=ViewVersion.objects.filter(view_id=vid,version=version,view__is_del=False,view__archived=False, **{'view__'+k:v for k,v in owner_fields(self.context).items()}).first()
        need(snapshot is not None,'Published view unavailable.')
        return snapshot.schema

    def rule(self, rid, version):
        self.permission('rule_engine')
        need(uuid(rid) and type(version) is int and version>0,'Invalid rule reference.')
        row=AutomationVersion.objects.filter(definition_id=rid,version=version,definition__kind='rule',definition__is_del=False,definition__archived=False, **{'definition__'+k:v for k,v in owner_fields(self.context).items()}).first()
        need(row is not None,'Published rule unavailable.')
        return row.schema


def validate(kind, schema, request, context, publish=False):
    from apps.rule_engine.validation import validate_rule
    from apps.workflow_engine.validation import validate_workflow
    try:
        need(isinstance(schema,dict),'Expected schema object.')
        json_check(schema); need(len(json.dumps(schema))<=1000000,'Schema exceeds 1 MB.')
        need(type(schema.get('schemaVersion')) is int and schema['schemaVersion']==1 and uuid(schema.get('id')) and string(schema.get('name')) and len(schema['name'])<=255 and isinstance(schema.get('description'),str),'Invalid definition metadata.')
        need(isinstance(schema.get('modelId'),str) and type(schema.get('modelVersion')) is int,'Invalid model reference.')
        if kind=='rule': need(isinstance(schema.get('resourceId'),str) and type(schema.get('resourceVersion')) is int,'Invalid resource reference.')
        (validate_rule if kind=='rule' else validate_workflow)(schema,Validator(request,context) if publish else None)
    except (KeyError,TypeError,ValueError,AttributeError,OverflowError):
        fail('Malformed automation definition.')
    return schema
