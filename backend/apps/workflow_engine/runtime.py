"""Durable workflow execution. Runs are pinned to immutable workflow versions."""
from datetime import timedelta
from django.utils import timezone
from apps.automation_engine.models import AutomationVersion, WorkflowRun
from apps.form_builder.bindings import model_version, fields_for, fail
from apps.form_builder.services import owner_fields
from apps.data_model_engine.services.records import records, flatten_record, matching_records, record_identity
from apps.access_management.services import engine_context
from apps.rule_engine.runtime import definitions, evaluate, boolean, assigned, execute_rule


def edge(schema,node,outcome):
    match=next((e['to'] for e in schema['edges'] if e['from']==node and e['outcome']==outcome),None)
    if match is None: fail('Workflow output is not connected.')
    return match


def advance(run,context,actor, outcome=None, *, request=None):
    schema=run.version.schema; model,snapshot=model_version(context.organization_id,schema['modelId'],schema['modelVersion'])
    if model.version!=snapshot.version: fail('Workflow model changed; existing run cannot continue.')
    fields=fields_for(snapshot); nodes={n['id']:n for n in schema['nodes']}
    state=run.state; related=state.get('related',{}); previous=state.get('previous',{}); trace=state.setdefault('trace',[])
    current=flatten_record(model,records(model,'GET',record_id=run.record_id))
    if outcome:
        trace.append({'node':run.node_id,'outcome':outcome,'actor':str(actor.pk)})
        run.node_id=edge(schema,run.node_id,outcome); run.assignee=''; run.due_at=None
    run.status='running'
    def lookup_context():
        result={}
        for nid,rows in related.items():
            n=nodes[nid]; m,v=model_version(context.organization_id,n['modelId'],n['modelVersion']); result[nid]=(fields_for(v),rows,False)
        return result
    def ev(expr): return evaluate(expr,current,previous,fields,lookup_context())
    for _ in range(len(nodes)+1):
        n=nodes[run.node_id]; kind=n['kind']; out='next'
        if kind=='end':
            run.status='completed'; trace.append({'node':n['id'],'outcome':'completed'}); break
        if kind in ('approval','task','input','delay'):
            run.status='waiting'; run.assignee=n['assignee'] if kind!='delay' else ''
            run.due_at=timezone.now()+timedelta(minutes=n['delayMinutes']) if kind=='delay' else None
            trace.append({'node':n['id'],'outcome':'waiting'}); break
        if kind in ('condition','rule'):
            if n.get('ruleId'):
                version=AutomationVersion.objects.filter(definition_id=n['ruleId'],version=n['ruleVersion'],definition__kind='rule',definition__is_del=False,definition__archived=False,**{'definition__'+k:v for k,v in owner_fields(context).items()}).first()
                if not version or not version.schema['enabled']: fail('Workflow rule unavailable.')
                result,patch=execute_rule(version.schema,context,current,previous,fields if version.schema['modelId'] else {})
                if patch:
                    if request is not None: engine_context(request,'data_model_designer','edit_records')
                    current=flatten_record(model,records(model,'PATCH',patch,record_id=run.record_id,runtime_context=context,actor=actor,start_workflows=False,runtime_request=request))
            elif kind=='condition': result=ev(n['condition'])
            if kind=='condition': out='true' if boolean(result) else 'false'
        elif kind=='lookup':
            target,v=model_version(context.organization_id,n['modelId'],n['modelVersion']); tf=fields_for(v)
            if target.version!=v.version: fail('Workflow lookup version changed.')
            related[n['id']]=[flatten_record(target,r) for r in matching_records(target,tf[n['fieldId']],ev(n['value']))]
        elif kind in ('create','update'):
            target,v=(model,snapshot) if kind=='update' else model_version(context.organization_id,n['modelId'],n['modelVersion']); tf=fields_for(v)
            if target.version!=v.version: fail('Workflow target version changed.')
            patch={tf[a['fieldId']]['key']:assigned(tf[a['fieldId']],ev(a['value'])) for a in n['assignments']}
            if request is not None: engine_context(request,'data_model_designer','edit_records' if kind=='update' else 'create_records')
            result=records(target,'PATCH' if kind=='update' else 'POST',patch,record_id=run.record_id if kind=='update' else None,runtime_context=context,actor=actor,start_workflows=False,runtime_request=request)
            if kind=='update': current=flatten_record(model,result)
        elif kind=='notification':
            # Durable in-app notification trace; no email/SMS integration assumed.
            trace.append({'node':n['id'],'recipient':n['assignee'],'message':n['message']})
        trace.append({'node':n['id'],'outcome':out}); run.node_id=edge(schema,n['id'],out)
    else: fail('Workflow exceeded graph limit.')
    state['related']=related; run.state=state; run.save()


def start_for_record(context,actor,model,method,row,previous=None,*,request=None):
    if method not in ('POST','PATCH'): return False
    started=False
    for _,version,schema in definitions(context,'workflow',model,'created' if method=='POST' else 'updated'):
        started=True
        run=WorkflowRun.objects.create(version=version,record_id=record_identity(row),node_id=next(n['id'] for n in schema['nodes'] if n['kind']=='trigger'),state={'previous':flatten_record(model,previous) if previous else {},'trace':[]},started_by=actor)
        advance(run,context,actor,request=request)
    return started
