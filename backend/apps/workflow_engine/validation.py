from apps.automation_engine.validation import need, string, uuid, expression
from apps.rule_engine.validation import validate_rule

PORTS = {k: ['next'] for k in ('trigger','rule','create','update','lookup','notification','delay','merge')}
PORTS.update(condition=['true','false'], approval=['approved','rejected'], task=['completed'], input=['completed'], end=[])

def validate_workflow(d,v=None):
    need(d.get('trigger') in ('created','updated','manual'),'Invalid workflow trigger.')
    nodes=d.get('nodes'); edges=d.get('edges')
    need(isinstance(nodes,list) and isinstance(edges,list) and len(nodes)<=150 and len(edges)<=400,'Invalid graph limits.')
    ids={}
    for n in nodes:
        need(isinstance(n,dict) and string(n.get('id')) and n['id'] not in ids and isinstance(n.get('kind'),str) and n['kind'] in PORTS,'Invalid node.')
        need(string(n.get('name')) and all(type(n.get(k)) in (int,float) for k in ('x','y')) and isinstance(n.get('assignments'),list) and len(n['assignments'])<=150,'Invalid node configuration.')
        need(all(isinstance(n.get(k),str) for k in ('ruleId','assignee','message','formId','modelId','fieldId')) and all(type(n.get(k)) is int for k in ('ruleVersion','formVersion','modelVersion','delayMinutes')),'Invalid node settings.')
        if 'additionalApprovers' in n:
            approvers=n['additionalApprovers']
            need(n['kind']=='approval' and isinstance(approvers,list) and len(approvers)<=10 and all(string(a) and len(a)<=255 for a in approvers),'Invalid additional approvers.')
            need(len({a.strip().lower() for a in [n['assignee'],*approvers]})==len(approvers)+1,'Approvers must be distinct.')
        expression(n.get('condition')); expression(n.get('value'))
        for a in n['assignments']:
            need(isinstance(a,dict) and isinstance(a.get('fieldId'),str),'Invalid assignment.')
            expression(a.get('value'))
        ids[n['id']]=n
    ports={}; edgeids=set()
    for e in edges:
        need(isinstance(e,dict) and string(e.get('id')) and e['id'] not in edgeids and string(e.get('from')) and string(e.get('to')) and e['from'] in ids and e['to'] in ids and e['from']!=e['to'],'Invalid edge.')
        edgeids.add(e['id']); a,z=e['from'],e['to']; out=e.get('outcome')
        need(out in PORTS[ids[a]['kind']] and ids[z]['kind']!='trigger' and (a,out) not in ports,'Invalid output connection.')
        ports[a,out]=z
    if not v: return
    fields=v.fields(d['modelId'],d['modelVersion']); need(bool(fields),'Published source model required.')
    starts=[i for i,n in ids.items() if n['kind']=='trigger']; need(len(starts)==1 and any(n['kind']=='end' for n in nodes),'Exactly one trigger and an end required.')
    lookups={i:v.fields(n['modelId'],n['modelVersion']) for i,n in ids.items() if n['kind']=='lookup'}
    for i,n in ids.items():
        k=n['kind']; need(all((i,o) in ports for o in PORTS[k]),'Connect every output.')
        if k in ('rule','condition') and (k=='rule' or n.get('ruleId')):
            r=v.rule(n.get('ruleId'),n.get('ruleVersion'))
            need(r['enabled'] and (r['category']=='expression' or (k=='rule' and r['category']=='business' and r['trigger']=='manual')) and (not r['modelId'] or (r['modelId'],r['modelVersion'])==(d['modelId'],d['modelVersion'])),'Incompatible rule.')
            validate_rule(r,v)
        elif k=='condition': expression(n.get('condition'),fields,lookups)
        elif k in ('approval','task','input','notification'):
            need(string(n.get('assignee')),'Assignee required.')
            if k=='notification': need(string(n.get('message')),'Message required.')
            if k=='input':
                need(type(n.get('formVersion')) is int and n['formVersion']>0,'Published form required.')
                form=v.form(n.get('formId'),n['formVersion']); binding=form.get('modelBinding')
                need(not binding or (binding['modelId'],binding['modelVersion'])==(d['modelId'],d['modelVersion']),'Input form model mismatch.')
        elif k in ('create','update'):
            target=v.fields(n['modelId'],n['modelVersion']) if k=='create' else fields; used=set()
            need(bool(n['assignments']),'Assignments required.')
            for a in n['assignments']:
                need(isinstance(a,dict) and string(a.get('fieldId')) and a['fieldId'] in target and a['fieldId'] not in used,'Invalid assignment.')
                used.add(a['fieldId']); expression(a.get('value'),fields,lookups)
        elif k=='lookup':
            need(n.get('fieldId') in lookups[i],'Lookup field unavailable.'); expression(n.get('value'),fields,lookups)
        elif k=='delay': need(type(n.get('delayMinutes')) is int and 1<=n['delayMinutes']<=525600,'Invalid delay.')
    visited=set(); active=set()
    def visit(i):
        need(i not in active,'Cycles not supported.')
        if i in visited: return
        visited.add(i); active.add(i)
        for o in PORTS[ids[i]['kind']]: visit(ports[i,o])
        active.remove(i)
    visit(starts[0]); need(len(visited)==len(ids),'Unreachable nodes.')


