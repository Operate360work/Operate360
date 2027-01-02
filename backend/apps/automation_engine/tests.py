from copy import deepcopy
from uuid import uuid4
from django.test import TestCase
from rest_framework.test import APIClient
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership
from apps.access_management.models import UserEngineAccess
from apps.data_model_engine.models import DataModel, DataModelVersion
from .models import AutomationDefinition, AutomationVersion


def literal(value): return {'kind':'literal','value':value}


def node(kind):
    return dict(id=str(uuid4()),kind=kind,name=kind,x=0,y=0,condition=literal(True),ruleId='',ruleVersion=0,assignee='',message='',formId='',formVersion=0,modelId='',modelVersion=0,fieldId='',value=literal(None),assignments=[],delayMinutes=60)


class AutomationTests(TestCase):
    def setUp(self):
        self.org=Organization.objects.create(name='Test',workspace='automation-test')
        self.user=User.objects.create_user(email='automation@example.com',full_name='Automation',password='StrongTest!789')
        self.member=OrganizationMembership.objects.create(organization=self.org,user=self.user,role='Manager')
        self.grants={}
        for engine in ('rule_engine','workflow_designer','data_model_designer'):
            self.grants[engine]=UserEngineAccess.objects.create(membership=self.member,engine=engine,permissions=['view','create','edit','delete','archive','publish'])
        self.client=APIClient(); self.client.force_login(self.user)
        session=self.client.session; session['auth_scope']='partner'; session['organization_id']=str(self.org.pk); session.save()
        self.rule=dict(schemaVersion=1,id=str(uuid4()),name='Calculation',description='',category='expression',resourceId='',resourceVersion=0,modelId='',modelVersion=0,enabled=True,priority=0,trigger='manual',formLogic=None,sources=[],condition=literal(True),then=[],otherwise=[],expression=literal(1))
        self.rules='/api/v1/partner/rules/'
        self.workflows='/api/v1/partner/workflows/'

    def post(self, base, schema, publish=False):
        return self.client.post(base,{'schema':schema,'publish':publish},format='json')

    def test_atomic_publish_permissions_versions_and_stale_write(self):
        grant=self.grants['rule_engine']; grant.permissions=['view','create']; grant.save()
        self.assertEqual(self.post(self.rules,self.rule,True).status_code,403)
        self.assertEqual(AutomationDefinition.objects.count(),0)
        grant.permissions=['view','create','edit','publish','archive','delete']; grant.save()
        created=self.post(self.rules,self.rule,True); self.assertEqual(created.status_code,201,created.data)
        self.assertEqual(len(created.data['versions']),1)
        url=self.rules+self.rule['id']+'/'
        repeat=self.client.patch(url,{'schema':self.rule,'publish':True,'updatedAt':created.data['updatedAt']},format='json')
        self.assertEqual(repeat.status_code,200,repeat.data); self.assertEqual(len(repeat.data['versions']),1)
        self.rule['name']='Updated'
        self.assertEqual(self.client.patch(url,{'schema':self.rule,'publish':True,'updatedAt':created.data['updatedAt']},format='json').status_code,400)
        second=self.client.patch(url,{'schema':self.rule,'publish':True,'updatedAt':repeat.data['updatedAt']},format='json')
        self.assertEqual(second.status_code,200,second.data); self.assertEqual([v['version'] for v in second.data['versions']],[1,2]); self.assertEqual(second.data['versions'][0]['schema']['name'],'Calculation')
        self.assertEqual(self.client.post(url+'archive/',{},format='json').status_code,200)
        self.assertEqual(self.client.post(url+'restore/',{},format='json').status_code,200)
        self.assertEqual(self.client.delete(url).status_code,204)
        self.assertEqual(self.client.get(self.rules).data,[]); self.assertEqual(AutomationVersion.objects.count(),2)

    def test_invalid_expression_and_isolation(self):
        bad=deepcopy(self.rule); bad['expression']={'kind':'call','fn':'EXEC','args':[]}
        self.assertEqual(self.post(self.rules,bad,True).status_code,400)
        self.assertEqual(self.post(self.rules,self.rule,True).status_code,201)
        other=Organization.objects.create(name='Other',workspace='automation-other')
        member=OrganizationMembership.objects.create(organization=other,user=self.user,role='Manager')
        UserEngineAccess.objects.create(membership=member,engine='rule_engine',permissions=['view','edit','delete'])
        session=self.client.session; session['organization_id']=str(other.pk); session.save()
        self.assertEqual(self.client.get(self.rules).data,[])
        self.assertEqual(self.client.get(self.rules+self.rule['id']+'/').status_code,404)

    def test_graph_and_rule_dependency(self):
        field=dict(id=str(uuid4()),key='name',label='Name',type='text',system=False,deprecated=False,storage='column',required=False,unique=False,indexed=False,primaryKey=False)
        schema=dict(name='Employees',key='employees',description='',strategy='hybrid',fields=[field],relationships=[])
        model=DataModel.objects.create(organization=self.org,created_by=self.user,key='employees',schema=schema,published_schema=schema,version=1)
        DataModelVersion.objects.create(model=model,version=1,schema=schema,published_by=self.user)
        self.assertEqual(self.post(self.rules,self.rule,True).status_code,201)
        start,call,end=node('trigger'),node('rule'),node('end')
        call.update(ruleId=self.rule['id'],ruleVersion=1)
        workflow=dict(schemaVersion=1,id=str(uuid4()),name='Process',description='',modelId=str(model.pk),modelVersion=1,trigger='manual',nodes=[start,call,end],edges=[])
        self.assertEqual(self.post(self.workflows,workflow,True).status_code,400)
        workflow['edges']=[dict(id=str(uuid4()),**{'from':a['id'],'to':b['id'],'outcome':'next'}) for a,b in [(start,call),(call,end)]]
        result=self.post(self.workflows,workflow,True); self.assertEqual(result.status_code,201,result.data)
        url=self.rules+self.rule['id']+'/'
        self.assertEqual(self.client.delete(url).status_code,400)
        self.assertEqual(self.client.post(url+'archive/',{},format='json').status_code,400)
        self.assertEqual(self.client.delete(self.workflows+workflow['id']+'/').status_code,204)
        self.assertEqual(self.client.delete(url).status_code,204)


    def test_parallel_approver_draft_configuration(self):
        start,approval,yes,no=node('trigger'),node('approval'),node('end'),node('end')
        approval.update(assignee='Manager',additionalApprovers=['Finance'])
        workflow=dict(schemaVersion=1,id=str(uuid4()),name='Parallel approval',description='',modelId='',modelVersion=0,trigger='manual',nodes=[start,approval,yes,no],edges=[dict(id=str(uuid4()),**{'from':a['id'],'to':b['id'],'outcome':o}) for a,b,o in [(start,approval,'next'),(approval,yes,'approved'),(approval,no,'rejected')]])
        bad=deepcopy(workflow); bad['nodes'][1]['additionalApprovers']=['manager']
        self.assertEqual(self.post(self.workflows,bad).status_code,400)
        good=self.post(self.workflows,workflow)
        self.assertEqual(good.status_code,201,good.data)
        self.assertEqual(good.data['draft']['nodes'][1]['additionalApprovers'],['Finance'])
