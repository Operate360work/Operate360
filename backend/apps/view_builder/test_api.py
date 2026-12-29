from copy import deepcopy
from unittest.mock import patch
from uuid import uuid4
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership
from apps.access_management.models import UserEngineAccess
from apps.data_model_engine.models import DataModel, DataModelVersion
from apps.form_builder.models import BuilderForm
from apps.form_builder.test_schema import schema as form_schema
from .models import BuilderView, ViewVersion


def field(key, type='text', system=False):
    return dict(id=str(uuid4()), key=key, label=key, type=type, storage='column', primaryKey=key=='id', required=system or key=='name', unique=key=='id', indexed=False, system=system, deprecated=False)


class ViewBuilderTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org', workspace='org')
        self.user = User.objects.create_user(email='view@example.com', full_name='View User', password='StrongTest!789')
        self.member = OrganizationMembership.objects.create(organization=self.org, user=self.user, role='Manager')
        self.grant = UserEngineAccess.objects.create(membership=self.member, engine='view_builder', permissions=['view','create','edit','delete','archive','publish'])
        self.model_grant = UserEngineAccess.objects.create(membership=self.member, engine='data_model_designer', permissions=['view','view_records','create_records','edit_records','delete_records'])
        UserEngineAccess.objects.create(membership=self.member, engine='form_builder', permissions=['view','create','edit','publish'])
        self.client = APIClient(); self.client.force_login(self.user)
        session = self.client.session; session['auth_scope']='partner'; session['organization_id']=str(self.org.pk); session.save()
        self.name_field = field('name')
        self.model_schema = dict(name='Employees', key='employees', description='', strategy='hybrid', fields=[field('id','uuid',True),field('organization_id','uuid',True),self.name_field,field('status')], relationships=[])
        self.model = DataModel.objects.create(organization=self.org, created_by=self.user, key='employees', schema=self.model_schema, published_schema=self.model_schema, version=1)
        DataModelVersion.objects.create(model=self.model, version=1, schema=self.model_schema, published_by=self.user)
        self.doc = dict(schemaVersion=1,id=str(uuid4()),name='Employees',description='',modelId=str(self.model.pk),modelVersion=1,type='table',
            columns=[dict(fieldId=self.name_field['id'],label='Name',width=180,align='left',format='plain',searchable=True,sortable=True,filterable=True)],
            settings=dict(search=True,sort=True,filter=True,pagination=True,pageSize=10,density='comfortable',stripe=False,csv=True,delete=True),
            actions=dict(create='',edit='',details=''),kanban=dict(groupFieldId='',titleFieldId='',cardFieldIds=[],groups=[],movable=True),
            calendar=dict(dateFieldId='',titleFieldId='',colorFieldId=''),conditional=dict(fieldId='',equals='',color='amber'))
        self.list_url=reverse('builder-views')

    def url(self, action='detail', **kwargs):
        return reverse('builder-view-'+action, kwargs={'view_id':self.doc['id'], **kwargs})

    def create(self):
        r=self.client.post(self.list_url, {'schema':self.doc}, format='json'); self.assertEqual(r.status_code,201,r.data); return r.data

    def publish(self):
        return self.client.post(self.url('publish'), {}, format='json')

    def bind_form(self):
        schema=form_schema(); schema['modelBinding']={'modelId':str(self.model.pk),'modelVersion':1,'fields':{'employee-name':self.name_field['id']}}
        result=self.client.post(reverse('builder-forms'), {'schema':schema}, format='json')
        self.assertEqual(result.status_code,201,result.data)
        form=BuilderForm.objects.get(pk=result.data['id'])
        r=self.client.post(reverse('builder-form-publish',kwargs={'form_id':form.pk}),{},format='json')
        self.assertEqual(r.status_code,200,r.data)
        form.refresh_from_db(); self.assertEqual(form.versions.get(version=1).schema['modelBinding'],schema['modelBinding'])
        self.doc['actions']={action:f'{form.pk}@1' for action in ('create','edit','details')}
        return form

    def test_lifecycle_and_versions(self):
        self.create(); self.assertEqual(self.publish().data['version'],1)
        self.assertEqual(self.publish().data['version'],1)
        self.doc['name']='New draft'; self.assertEqual(self.client.patch(self.url(),{'schema':self.doc},format='json').status_code,200)
        self.assertEqual(self.client.get(self.url()).data['published']['name'],'Employees')
        self.assertEqual(self.publish().data['version'],2)
        self.assertEqual(self.client.get(self.url('versions')).data[1]['schema']['name'],'Employees')
        self.assertEqual(self.client.post(self.url('archive'),{},format='json').status_code,200)
        self.assertEqual(self.publish().status_code,400)
        self.assertEqual(self.client.post(self.url('restore'),{},format='json').status_code,200)
        self.assertEqual(self.client.delete(self.url()).status_code,204)
        self.assertEqual(self.client.get(self.list_url).data,[])
        self.assertEqual(ViewVersion.objects.count(),2)

    def test_isolation_and_permissions(self):
        self.create()
        self.grant.permissions=['view']; self.grant.save()
        self.assertEqual(self.client.patch(self.url(),{'schema':self.doc},format='json').status_code,403)
        self.assertEqual(self.publish().status_code,403)
        other=Organization.objects.create(name='Other',workspace='other')
        other_member=OrganizationMembership.objects.create(organization=other,user=self.user,role='Manager')
        UserEngineAccess.objects.create(membership=other_member,engine='view_builder',permissions=['view','create'])
        UserEngineAccess.objects.create(membership=other_member,engine='data_model_designer',permissions=['view'])
        session=self.client.session; session['organization_id']=str(other.pk); session.save()
        self.assertEqual(self.client.get(self.list_url).data,[])
        self.assertEqual(self.client.get(self.url()).status_code,404)
        self.doc['id']=str(uuid4()); self.assertEqual(self.client.post(self.list_url,{'schema':self.doc},format='json').status_code,400)

    def test_invalid_schema_and_cross_model_actions(self):
        invalid=deepcopy(self.doc); invalid['columns'][0]['fieldId']=str(uuid4())
        self.assertEqual(self.client.post(self.list_url,{'schema':invalid},format='json').status_code,400)
        self.doc['actions']['create']=f'{uuid4()}@1'; self.create()
        self.assertEqual(self.publish().status_code,400)
        self.assertEqual(ViewVersion.objects.count(),0)

    @patch('apps.view_builder.views.records')
    def test_runtime_delegation_and_write_allowlist(self, records):
        form=self.bind_form(); self.create(); self.assertEqual(self.publish().status_code,200)
        records.return_value={'id':str(uuid4()),'name':'Ada','data':{}}
        r=self.client.post(self.url('records'),{'version':1,'values':{'name':'Ada'}},format='json')
        self.assertEqual(r.status_code,201,r.data)
        self.assertEqual(records.call_args.args[0].pk,self.model.pk)
        self.assertEqual(records.call_args.args[2],{'name':'Ada'})
        records.reset_mock()
        self.assertEqual(self.client.post(self.url('records'),{'version':1,'values':{'status':'Hidden'}},format='json').status_code,400)
        self.assertEqual(self.client.post(self.url('records'),{'version':2,'values':{'name':'Ada'}},format='json').status_code,400)
        records.assert_not_called()
        self.model_grant.permissions=['view','view_records'];self.model_grant.save()
        self.assertEqual(self.client.post(self.url('records'),{'version':1,'values':{'name':'Ada'}},format='json').status_code,403)
        form.is_published=False;form.save()
        self.model_grant.permissions=['view','view_records','create_records'];self.model_grant.save()
        self.assertEqual(self.client.post(self.url('records'),{'version':1,'values':{'name':'Ada'}},format='json').status_code,400)
        records.assert_not_called()
