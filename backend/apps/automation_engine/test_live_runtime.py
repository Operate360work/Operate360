from types import SimpleNamespace
from unittest.mock import patch
from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError
from apps.form_builder.live_form import apply_grid_totals
from apps.rule_engine.runtime import evaluate, execute_rule
from apps.workflow_engine.runtime import advance


def lit(v): return {'kind':'literal','value':v}
def call(fn,*args): return {'kind':'call','fn':fn,'args':list(args)}
def ref(fid): return {'kind':'field','source':'current','fieldId':fid}
def calc_ref(fid): return {'kind':'field','reference':{'scope':'currentGroup','fieldId':fid}}


class LiveRuntimeTests(SimpleTestCase):
    def test_server_recalculates_grid_sum_and_row_amounts(self):
        qty={'id':'qty','key':'quantity','type':'number','kind':'field'}
        rate={'id':'rate','key':'rate','type':'currency','kind':'field'}
        amount={'id':'amount','key':'amount','type':'calculated','kind':'field','config':{'expression':{'kind':'binary','operator':'multiply','left':calc_ref('qty'),'right':calc_ref('rate')}}}
        total={'id':'total','key':'total','type':'calculated','kind':'field','config':{'expression':{'kind':'sum','groupId':'grid','fieldId':'amount'}}}
        schema={'nodes':[total,{'kind':'group','id':'grid','templateId':'line'}],'groupTemplates':{'line':{'nodes':[qty,rate,amount]}}}
        binding={'fields':{'total':'total-id'},'details':{'grid':{'fields':{'qty':'qty-id','rate':'rate-id','amount':'amount-id'}}}}
        values={'total':'99999'}; details={'grid':[{'qty':3,'rate':'12.50','amount':'99999'},{'qty':2,'rate':'5','amount':'0'}]}
        apply_grid_totals(schema,binding,{'total-id':{'key':'total'}},values,details)
        self.assertEqual(values['total'],'47.5')
        self.assertEqual(details['grid'][0]['amount'],'37.5')
        details['grid'].pop(); apply_grid_totals(schema,binding,{'total-id':{'key':'total'}},values,details)
        self.assertEqual(values['total'],'37.5')

    def test_business_rule_sets_or_blocks(self):
        fields={'qty':{'key':'quantity','type':'integer'},'state':{'key':'status','type':'text'}}
        schema={'id':'rule','sources':[],'category':'business','condition':call('GT',ref('qty'),lit(0)),
                'then':[{'kind':'set','fieldId':'state','value':lit('Pending')}],'otherwise':[{'kind':'block','message':'Quantity must be positive'}]}
        _,patch=execute_rule(schema,None,{'quantity':2},{},fields)
        self.assertEqual(patch,{'status':'Pending'})
        with self.assertRaises(ValidationError): execute_rule(schema,None,{'quantity':0},{},fields)
        self.assertEqual(evaluate(call('SUM',lit(['2.5','3.25'])),{},{},{}),'5.75')

    @patch('apps.workflow_engine.runtime.records')
    @patch('apps.workflow_engine.runtime.model_version')
    def test_approval_pauses_and_resumes_pinned_graph(self, model_version, records):
        model=SimpleNamespace(version=1,published_schema={'fields':[]}); snapshot=SimpleNamespace(version=1,schema={'fields':[]})
        model_version.return_value=model,snapshot; records.return_value={}
        schema={'modelId':'model','modelVersion':1,'nodes':[{'id':'start','kind':'trigger'},{'id':'approval','kind':'approval','assignee':'approver@example.com'},{'id':'yes','kind':'end'},{'id':'no','kind':'end'}],
                'edges':[{'from':'start','outcome':'next','to':'approval'},{'from':'approval','outcome':'approved','to':'yes'},{'from':'approval','outcome':'rejected','to':'no'}]}
        from unittest.mock import Mock
        run=SimpleNamespace(version=SimpleNamespace(schema=schema),record_id='record',node_id='start',state={},save=Mock())
        ctx=SimpleNamespace(organization_id='org'); actor=SimpleNamespace(pk='actor')
        advance(run,ctx,actor)
        self.assertEqual((run.status,run.node_id,run.assignee),('waiting','approval','approver@example.com'))
        advance(run,ctx,actor,'approved')
        self.assertEqual((run.status,run.node_id),('completed','yes'))
        self.assertEqual(run.state['trace'][-1]['outcome'],'completed')
