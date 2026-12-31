from uuid import uuid4
from django.test import SimpleTestCase
from rest_framework.exceptions import ValidationError
from .services.validation import validate


def field(key, **kwargs):
    return dict(id=str(uuid4()), key=key, label=key, type='text', storage='column',
                primaryKey=False, required=False, unique=False, indexed=False,
                system=False, deprecated=False) | kwargs


class CustomPrimaryKeyTests(SimpleTestCase):
    def schema(self, key='order_id'):
        return dict(name='Orders', key='orders', description='', strategy='strict',
                    fields=[field('organization_id', type='uuid', required=True, system=True),
                            field(key, primaryKey=True, required=True, unique=True)], relationships=[])

    def test_custom_key(self):
        self.assertEqual(validate(self.schema())['fields'][1]['key'], 'order_id')

    def test_user_id(self):
        self.assertFalse(validate(self.schema('id'))['fields'][1]['system'])

    def test_missing_primary_key(self):
        schema = self.schema()
        schema['fields'][1]['primaryKey'] = False
        with self.assertRaises(ValidationError):
            validate(schema)

    def test_organization_is_not_primary(self):
        schema = self.schema()
        schema['fields'][0].update(primaryKey=True, unique=True)
        with self.assertRaises(ValidationError):
            validate(schema)
