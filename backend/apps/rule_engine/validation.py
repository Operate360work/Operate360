from copy import deepcopy
from apps.form_builder.validation import validate_schema
from apps.automation_engine.validation import fail, need, string, expression

CATEGORIES = {'form','formula','group','business','expression','view'}

def form_logic(v, d):
    # Apply to a copy only; the existing Form Builder remains the actual deploy path.
    schema=deepcopy(v.form(d['resourceId'],d['resourceVersion']))
    logic=d['formLogic']; expected={'form':'rules','formula':'formula','group':'groupCondition'}[d['category']]
    need(isinstance(logic,dict) and logic.get('kind')==expected,'Configure matching form logic.')
    path=logic.get('path'); need(isinstance(path,list) and path and len(path)<=40 and isinstance(path[0],dict) and path[0].get('kind')=='root','Invalid form scope.')
    nodes=schema['nodes']; rules=schema['rules']; seen=set()
    for i,ref in enumerate(path):
        need(isinstance(ref,dict),'Invalid form path.')
        kind=ref.get('kind')
        if kind=='root': need(i==0,'Invalid root scope.')
        elif kind=='template':
            tid=ref.get('templateId'); need(string(tid) and tid not in seen and any(n.get('kind')=='group' and n.get('templateId')==tid for n in nodes),'Group template unavailable.')
            seen.add(tid); template=schema.get('groupTemplates',{}).get(tid)
            need(isinstance(template,dict),'Group template unavailable.')
            nodes=template['nodes']; rules=template['rules']
        elif kind=='layout':
            node=next((n for n in nodes if n.get('id')==ref.get('nodeId') and n.get('kind')=='layout'),None)
            need(node is not None,'Layout unavailable.'); nodes=node['children']
        else: fail('Invalid form scope.')
    if expected=='rules':
        rule=logic.get('rule'); need(isinstance(rule,dict) and rule.get('id')==d['id'],'Invalid form rule ID.')
        index=next((i for i,r in enumerate(rules) if r.get('id')==rule['id']),None)
        if index is None: rules.append(rule)
        else: rules[index]=rule
    else:
        node=next((n for n in nodes if n.get('id')==logic.get('nodeId')),None)
        need(node is not None,'Form node unavailable.')
        if expected=='formula':
            need(node.get('kind')=='field' and node.get('type')=='calculated','Calculated field required.')
            node['config']['expression']=logic.get('expression'); node['readOnly']=True
        else:
            need(node.get('kind')=='group','Group required.')
            node['generation']={'kind':'conditional','when':logic.get('condition')}
    errors=validate_schema(schema)
    need(not errors, 'Invalid form logic: '+ '; '.join(errors[:5]))


def validate_rule(d,v=None):
    cat=d.get('category'); need(isinstance(cat,str) and cat in CATEGORIES,'Invalid rule category.')
    triggers={'form':['reactive'],'formula':['reactive'],'group':['reactive'],'business':['beforeCreate','beforeUpdate','beforeDelete','manual'],'expression':['manual'],'view':['render']}
    need(d.get('trigger') in triggers[cat] and type(d.get('priority')) is int and abs(d['priority'])<=2**53-1 and type(d.get('enabled')) is bool,'Invalid rule settings.')
    for key in ('sources','then','otherwise'):
        need(isinstance(d.get(key),list) and len(d[key])<=150,'Invalid rule collection.')
    need(all(isinstance(x,dict) for key in ('sources','then','otherwise') for x in d[key]),'Invalid rule entry.')
    if cat in ('form','formula','group'):
        logic=d.get('formLogic')
        need(logic is None or (isinstance(logic,dict) and isinstance(logic.get('path'),list) and logic.get('kind')=={'form':'rules','formula':'formula','group':'groupCondition'}[cat]),'Invalid form logic.')
        if logic is not None and cat=='form': need(isinstance(logic.get('rule'),dict),'Invalid form rule.')
        if v: form_logic(v,d)
        return
    fields=None; sources={}
    if v:
        fields=v.fields(d['modelId'],d['modelVersion']) if d.get('modelId') else {}
        need(cat=='expression' or bool(fields),'Published model required.')
        if cat=='business': need(d.get('resourceId')==d.get('modelId') and d.get('resourceVersion')==d.get('modelVersion'),'Business model mismatch.')
        if cat=='view':
            view=v.view(d['resourceId'],d['resourceVersion']); need((view['modelId'],view['modelVersion'])==(d['modelId'],d['modelVersion']),'View model mismatch.')
    for s in d['sources']:
        sid=s.get('id'); need(string(sid) and sid not in sources and sid not in ('current','previous') and s.get('mode') in ('one','many'),'Invalid lookup source.')
        need(isinstance(s.get('modelId'),str) and type(s.get('version')) is int and isinstance(s.get('matchFieldId'),str),'Invalid source settings.')
        sources[sid]=v.fields(s.get('modelId'),s.get('version')) if v else {}
        if v: need(s.get('matchFieldId') in sources[sid],'Invalid lookup field.')
        expression(s.get('match'),fields,{})
    expression(d.get('expression') if cat=='expression' else d.get('condition'),fields,sources)
    if v and cat!='expression': need(bool(d['then']),'Add at least one THEN action.')
    for a in d['then']+d['otherwise']:
        k=a.get('kind'); need(k in ('set','block','warn','highlight'),'Invalid action.')
        if k=='set':
            need(isinstance(a.get('fieldId'),str),'Invalid assignment field.')
            if v: need(cat=='business' and d['trigger']!='beforeDelete' and a.get('fieldId') in fields,'Invalid assignment.')
            expression(a.get('value'),fields,sources)
        elif k=='highlight': need(cat=='view' and a.get('color') in ('amber','green','red','blue'),'Invalid highlight.')
        else: need((cat!='view' or k!='block') and isinstance(a.get('message'),str) and (not v or string(a.get('message'))),'Invalid action message.')


