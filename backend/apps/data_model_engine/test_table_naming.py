from io import StringIO
from types import SimpleNamespace
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.core.management import call_command
from django.db import connection
from django.test import SimpleTestCase, TestCase

from apps.identity.models import User
from apps.organizations.models import Organization
from .database.naming import base_name, suffixed_name, allocate_name, organization_schema, ensure_organization_schema, schema_base
from .database.schema import plan, execute, q
from .models import DataModel
from .services.records import records


class NamingTests(SimpleTestCase):
    def test_workspace_and_key(self):
        self.assertEqual(base_name('tech-mahindra', 'employee_master'),
                         'tech_mahindra_employee_master')

    def test_long_names_are_stable(self):
        model_id = uuid4()
        name = suffixed_name('a' * 100, model_id)
        self.assertLessEqual(len(name.encode('ascii')), 63)
        self.assertTrue(name.endswith(model_id.hex[:16]))
        self.assertEqual(name, suffixed_name('a' * 100, model_id))

    @patch('apps.data_model_engine.database.naming.organization_schema', return_value='org_a_b')
    @patch('apps.data_model_engine.database.naming.relation_exists', side_effect=[True, False])
    @patch('apps.data_model_engine.models.DataModel.objects.exclude')
    def test_collision_gets_suffix(self, exclude, relation_exists, schema):
        exclude.return_value.filter.return_value.exists.return_value = False
        model = SimpleNamespace(pk=uuid4(), organization_id=uuid4(), organization=SimpleNamespace(workspace='a-b'), key='c')
        self.assertEqual(allocate_name(model), suffixed_name('a_b_c', model.pk))

    def test_stored_name_survives_workspace_change(self):
        model = DataModel(physical_table_name='old_workspace_employees', version=1)
        self.assertEqual(model.physical_table, 'old_workspace_employees')


@skipUnless(connection.vendor == 'postgresql', 'Physical tables require PostgreSQL')
class PhysicalTableTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='naming@example.com', full_name='Naming Test', password='StrongTest!789')
        self.org = Organization.objects.create(name='Naming Test', workspace='naming-test')

    def create_model(self, key, organization=None):
        ensure_organization_schema((organization or self.org).pk)
        def field(key, kind='text', system=False):
            return dict(id=str(uuid4()), key=key, label=key, type=kind,
                        storage='column', primaryKey=key == 'id', required=system,
                        unique=key == 'id', indexed=False, system=system, deprecated=False)
        schema = dict(name=key, key=key, description='', strategy='strict',
                      fields=[field('id', 'uuid', True), field('organization_id', 'uuid', True), field('name')], relationships=[])
        return DataModel.objects.create(organization=organization or self.org, created_by=self.user, key=key, schema=schema)

    def publish(self, model):
        execute(plan(model))
        model.version = 1
        model.published_schema = model.schema
        model.save()
        model.refresh_from_db()
        return model

    def test_schema_names_are_stable_and_unique(self):
        first = ensure_organization_schema(self.org.pk)
        self.assertEqual(first, 'org_naming_test')
        other = Organization.objects.create(name=self.org.name, workspace='other-workspace')
        self.assertNotEqual(first, ensure_organization_schema(other.pk))
        self.org.name = 'Renamed'
        self.org.save(update_fields=['name'])
        self.assertEqual(first, ensure_organization_schema(self.org.pk))

    def test_publish_and_workspace_change(self):
        model = self.create_model('employees')
        plan(model)  # Preview allocates in memory but does not persist.
        model.refresh_from_db()
        self.assertIsNone(model.physical_table_name)
        self.publish(model)
        self.assertEqual(model.physical_table, 'naming_test_employees')
        self.org.workspace = 'renamed-workspace'
        self.org.save()
        model.refresh_from_db()
        self.assertEqual(model.physical_table, 'naming_test_employees')
        row = records(model, 'POST', {'name': 'Alice'})
        self.assertEqual(records(model, 'GET', record_id=row['id'])['name'], 'Alice')

    def test_legacy_rename_keeps_rows(self):
        model = self.publish(self.create_model('employees'))
        row = records(model, 'POST', {'name': 'Alice'})
        old = 'dm_' + model.pk.hex
        with connection.cursor() as cursor:
            cursor.execute(f'ALTER TABLE {q(organization_schema(model.organization_id))}.{q(model.physical_table)} RENAME TO {q(old)}')
        model.physical_table_name = old
        model.save(update_fields=['physical_table_name'])
        call_command('rename_model_table', str(model.pk), stdout=StringIO())
        model.refresh_from_db()
        self.assertEqual(model.physical_table, old)
        call_command('rename_model_table', str(model.pk), '--apply', stdout=StringIO())
        model.refresh_from_db()
        self.assertEqual(model.physical_table, 'naming_test_employees')
        self.assertEqual(records(model, 'GET', record_id=row['id'])['name'], 'Alice')
