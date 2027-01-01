"""Regression tests: partial forms, generated IDs and optional-column publication."""
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import UUID, uuid4
import json

from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError

from .database.schema import plan
from .services.field_policy import auto_uuid
from .services.records import records
from .test_custom_primary_key import field
from apps.form_builder.bindings import validate_binding


class PartialFormTests(SimpleTestCase):
    def setUp(self):
        self.org = field('organization_id', type='uuid', system=True, required=True)
        self.pk = field('order_id', primaryKey=True, required=True, unique=True)
        self.uid = field('tracking_uuid', type='uuid', required=True, storage='jsonb')
        self.optional = field('remarks')
        self.optional_json = field('note', storage='jsonb')
        self.required = field('status', required=True)
        self.schema = dict(name='Orders', key='orders', description='', strategy='hybrid',
                           fields=[self.org,self.pk,self.uid,self.optional,self.optional_json,self.required], relationships=[])
        self.model = SimpleNamespace(pk=uuid4(), organization_id=uuid4(), physical_table='orders',
                                     version=1, archived=False, published_schema=self.schema, schema=deepcopy(self.schema))
        self.snapshot = SimpleNamespace(schema=self.schema, version=1)

    def test_auto_uuid_excludes_system_and_foreign_keys(self):
        self.assertTrue(auto_uuid(self.uid,self.schema))
        self.assertFalse(auto_uuid(self.org,self.schema))
        self.assertFalse(auto_uuid(self.pk,self.schema))
        self.schema['relationships'] = [{'fieldId': self.uid['id']}]
        self.assertFalse(auto_uuid(self.uid,self.schema))

    def form(self):
        nodes=[{'id':'order','kind':'field','type':'text','key':'order_id'},
               {'id':'status','kind':'field','type':'text','key':'status'}]
        return {'nodes':nodes,'groupTemplates':{},'modelBinding':{'modelId':str(self.model.pk),'modelVersion':1,
                'fields':{'order':self.pk['id'],'status':self.required['id']}}}

    @patch('apps.form_builder.bindings.model_version')
    def test_binding_allows_omitting_uuid_and_optional_fields(self, lookup):
        lookup.return_value=(self.model,self.snapshot)
        doc=self.form()
        self.assertEqual(validate_binding(doc,self.model.organization_id,publishing=True)[0],self.model)
        doc['nodes'].pop()
        with self.assertRaises(ValidationError):
            validate_binding(doc,self.model.organization_id,publishing=True)
        self.required['required']=False
        validate_binding(doc,self.model.organization_id,publishing=True)

    @patch('apps.form_builder.bindings.model_version')
    def test_detail_omits_uuid_and_optional_but_not_foreign_key_inputs(self, lookup):
        child_fk=field('order_id',required=True)
        child_pk=field('order_detail_id',type='uuid',primaryKey=True,required=True,unique=True)
        product=field('product_id',required=True)
        child_uid=field('line_uuid',type='uuid',required=True)
        rel={'id':str(uuid4()),'fieldId':child_fk['id'],'targetModelId':str(self.model.pk),'targetFieldId':self.pk['id'],'type':'many-to-one'}
        child=SimpleNamespace(pk=uuid4())
        child_version=SimpleNamespace(schema={'fields':[self.org,child_fk,child_pk,child_uid,product,self.optional], 'relationships':[rel]},version=1)
        lookup.side_effect=lambda org,mid,version: (self.model,self.snapshot) if mid==str(self.model.pk) else (child,child_version)
        doc=self.form()
        doc['nodes'].append({'kind':'group','id':'lines','templateId':'line','key':'lines'})
        doc['groupTemplates']['line']={'nodes':[{'kind':'field','id':'product','type':'text','key':'product_id'}]}
        doc['modelBinding']['details']={'lines':{'modelId':str(child.pk),'modelVersion':1,'relationshipId':rel['id'],'fields':{'product':product['id']}}}
        validate_binding(doc,self.model.organization_id,publishing=True)
        doc['groupTemplates']['line']['nodes']=[]
        with self.assertRaises(ValidationError):
            validate_binding(doc,self.model.organization_id,publishing=True)

    @patch('apps.data_model_engine.services.records.table', return_value='"org"."orders"')
    @patch('apps.data_model_engine.services.records.connection')
    def test_insert_generates_uuid_and_leaves_optional_null(self, connection, table):
        cursor=connection.cursor.return_value.__enter__.return_value
        cursor.fetchone.return_value=({'order_id':'SO-1'},)
        records(self.model,'POST',{'order_id':'SO-1','status':'Draft'})
        sql,args=cursor.execute.call_args.args
        values=json.loads(args[-1])
        self.assertIsInstance(UUID(values['tracking_uuid']),UUID)
        self.assertIsNone(values['note'])
        self.assertNotIn('"remarks"',sql)  # omitted physical column is NULL
        with self.assertRaises(ValidationError):
            records(self.model,'POST',{'order_id':'SO-2'})
        self.schema['relationships']=[{'fieldId':self.uid['id']}]
        with self.assertRaises(ValidationError):
            records(self.model,'POST',{'order_id':'SO-2','status':'Draft'})

    @patch('apps.data_model_engine.database.schema.table',return_value='"org"."orders"')
    def test_relax_required_column_without_dropping_column(self, table):
        self.model.schema['fields'][-1]['required']=False
        self.assertEqual(plan(self.model),['ALTER TABLE "org"."orders" ALTER COLUMN "status" DROP NOT NULL'])
        self.model.schema['fields'][1]['required']=False
        with self.assertRaises(ValidationError):
            plan(self.model)

    @patch('apps.data_model_engine.database.schema.table',return_value='"org"."orders"')
    def test_cannot_make_existing_optional_column_required(self, table):
        self.model.schema['fields'][3]['required']=True
        with self.assertRaises(ValidationError):
            plan(self.model)
