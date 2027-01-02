import {findRuleConflicts} from './rule-conflicts';
import {summarizeRows} from './view-analysis';
import {startSimulation,resumeSimulation,validateWorkflow,type WorkflowResources} from './workflow-engine.service';
import {literal,newNode,newRule,type WorkflowDefinition} from '../models/automation-schema.model';

describe('Engine enhancement regressions',()=>{
 const fields=[{id:'price',key:'price',label:'Price',type:'decimal'}];
 const resources:WorkflowResources={fields:()=>fields,rules:[],formAvailable:()=>true};
 function graph(parallel=true){
  const start=newNode('trigger'),approval=newNode('approval'),yes=newNode('end'),no=newNode('end');
  approval.assignee='Manager';if(parallel)approval.additionalApprovers=['Finance'];
  const flow:WorkflowDefinition={schemaVersion:1,id:'flow',name:'Order approval',description:'',modelId:'model',modelVersion:1,trigger:'manual',nodes:[start,approval,yes,no],edges:[{id:'e1',from:start.id,to:approval.id,outcome:'next'},{id:'e2',from:approval.id,to:yes.id,outcome:'approved'},{id:'e3',from:approval.id,to:no.id,outcome:'rejected'}]};
  return {flow,approval,yes,no};
 }
 it('requires all parallel reviewers and rejects duplicated decisions',()=>{
  const {flow,yes}=graph();
  const initial=startSimulation(flow,resources,{}, {}, {});
  expect(initial.status).toBe('waiting');
  const one=resumeSimulation(flow,resources,initial,'approved',undefined,'Finance');
  expect(one.status).toBe('waiting');expect(one.approvedReviewers).toEqual(['Finance']);
  expect(()=>resumeSimulation(flow,resources,one,'approved',undefined,'Finance')).toThrow();
  const done=resumeSimulation(flow,resources,one,'approved',undefined,'Manager');
  expect(done.status).toBe('completed');expect(done.nodeId).toBe(yes.id);
 });
 it('routes any rejection down the rejected path and retains old single approvals',()=>{
  const {flow,no}=graph();const initial=startSimulation(flow,resources,{},{},{});
  expect(resumeSimulation(flow,resources,initial,'rejected',undefined,'Finance').nodeId).toBe(no.id);
  const legacy=graph(false);expect(resumeSimulation(legacy.flow,resources,startSimulation(legacy.flow,resources,{},{},{}),'approved').nodeId).toBe(legacy.yes.id);
 });
 it('rejects duplicate parallel reviewers',()=>{
  const {flow,approval}=graph();approval.additionalApprovers=['manager'];expect(validateWorkflow(flow,resources).length).toBeGreaterThan(0);
 });
 it('reports potential same-field conflicts without changing the rules',()=>{
  const a=newRule('business','A','model',1,'model',1),b=newRule('business','B','model',1,'model',1);
  a.then=[{kind:'set',fieldId:'price',value:literal(10)}];b.then=[{kind:'set',fieldId:'price',value:literal(20)}];
  expect(findRuleConflicts(a,[b])[0].fields).toEqual(['price']);
  b.enabled=false;expect(findRuleConflicts(a,[b])).toEqual([]);
 });
 it('groups counts and ignores blank numeric values',()=>{
  const rows=[{status:'Open',amount:'12.5'},{status:'Open',amount:7.5},{status:'Closed',amount:null}];
  const result=summarizeRows(rows,'status','amount',(r,k)=>r[k]);
  expect(result[0]).toEqual({group:'Open',count:2,numericCount:2,sum:20,average:10,min:7.5,max:12.5});
  expect(result[1].average).toBeNull();
 });
});
