from copy import deepcopy
from unittest import TestCase
from .validation import validate_schema


def schema(code='employee_form'):
    return {'schemaVersion': 1, 'metadata': {'name': 'Employee', 'code': code},
            'settings': {'columns': 1, 'hiddenValuePolicy': 'exclude', 'submitLabel': 'Submit'},
            'nodes': [{'id': 'employee-name', 'kind': 'field', 'label': 'Name', 'key': 'name',
                       'type': 'text', 'config': {}, 'defaultValue': '', 'validation': {'required': True}}],
            'groupTemplates': {}, 'rules': []}


class SchemaValidationTests(TestCase):
    def test_valid(self):
        self.assertEqual(validate_schema(schema(), publishing=True), [])

    def test_invalid_shapes(self):
        for key, value in [('schemaVersion', True), ('nodes', {}), ('settings', []), ('rules', {}), ('groupTemplates', [])]:
            with self.subTest(key=key):
                doc = schema(); doc[key] = value
                self.assertTrue(validate_schema(doc))

    def test_duplicate_ids_and_keys(self):
        doc = schema(); doc['nodes'].append(deepcopy(doc['nodes'][0]))
        errors = validate_schema(doc)
        self.assertTrue(any('duplicate node ID' in e for e in errors))
        self.assertTrue(any('duplicate field/group key' in e for e in errors))

    def test_bad_validation_and_config(self):
        doc = schema(); doc['nodes'][0]['validation'] = {'minLength': 8, 'maxLength': 2, 'min': 3}
        doc['nodes'][0]['config'] = {'step': 1}
        errors = validate_schema(doc)
        for message in ['cannot exceed', 'Invalid min', 'Unsupported config']:
            self.assertTrue(any(message in e for e in errors), errors)

    def test_draft_and_publish_reference(self):
        doc = schema(); doc['nodes'].append({'id': 'calc', 'key': 'total', 'kind': 'field', 'label': 'Total', 'type': 'calculated', 'config': {'expression': None}})
        self.assertEqual(validate_schema(doc), [])
        self.assertTrue(validate_schema(doc, publishing=True))
        doc['nodes'][1]['config']['expression'] = {'kind': 'field', 'reference': {'scope': 'root', 'fieldId': 'missing'}}
        self.assertEqual(validate_schema(doc), [])
        self.assertTrue(any('Unresolved' in e for e in validate_schema(doc, publishing=True)))

    def test_static_options(self):
        doc = schema(); doc['nodes'][0].update(type='select', defaultValue=None, config={'source': {'kind': 'static', 'options': []}})
        self.assertEqual(validate_schema(doc), [])
        self.assertTrue(validate_schema(doc, publishing=True))
        doc['nodes'][0]['config']['source']['options'] = [{'label': 'HR', 'value': 'hr'}]
        self.assertEqual(validate_schema(doc, publishing=True), [])

    def test_group_cycles(self):
        group = {'kind': 'group', 'id': 'g', 'label': 'Group', 'key': 'g', 'templateId': 't', 'generation': {'kind': 'single'}}
        doc = schema(); doc['groupTemplates']['t'] = {'id': 't', 'name': 'T', 'nodes': [group], 'rules': []}
        self.assertTrue(any('Circular' in e for e in validate_schema(doc)))

    def test_parent_and_current_scope(self):
        doc = schema(); doc['nodes'].append({'kind': 'group', 'id': 'g', 'label': 'Group', 'key': 'g', 'templateId': 't', 'generation': {'kind': 'single'}})
        doc['groupTemplates']['t'] = {'id': 't', 'name': 'T', 'nodes': [], 'rules': [{'id': 'r', 'name': 'Rule', 'priority': 1, 'when': {'kind': 'empty', 'field': {'scope': 'parentGroup', 'fieldId': 'employee-name'}}, 'then': [{'kind': 'setRequired', 'target': {'scope': 'root', 'fieldId': 'employee-name'}, 'value': True}]}]}
        self.assertEqual(validate_schema(doc, publishing=True), [])
        doc['rules'] = deepcopy(doc['groupTemplates']['t']['rules']); doc['rules'][0]['when']['field']['scope'] = 'currentGroup'
        self.assertEqual(validate_schema(doc, publishing=True), [])

    def test_bad_rules(self):
        doc = schema(); doc['rules'] = [{'id': 'r', 'name': 'rule', 'priority': 1, 'when': {'kind': 'empty', 'field': {'scope': 'root', 'fieldId': 'employee-name'}}, 'then': [{'kind': 'setValidation', 'target': {'scope': 'root', 'fieldId': 'employee-name'}, 'validation': 'min', 'value': 3}]}]
        self.assertTrue(any('not supported' in e for e in validate_schema(doc, publishing=True)))

    def test_size_and_unsafe_keys(self):
        doc = schema(); doc['metadata']['description'] = 'x'*2_000_000
        self.assertTrue(validate_schema(doc))
        doc = schema(); doc['metadata']['__proto__'] = {}
        self.assertTrue(validate_schema(doc))


    def test_dependent_options_and_step_sections(self):
        doc = schema(); doc['settings']['stepSections'] = True
        doc['nodes'].append({'id':'dept','key':'dept','kind':'field','type':'select','label':'Department',
            'config':{'source':{'kind':'dependent','parent':{'scope':'root','fieldId':'employee-name'},'cases':{'A':[{'label':'Sales','value':'sales'}]}}}})
        self.assertEqual(validate_schema(doc, publishing=True), [])
        broken=deepcopy(doc); broken['nodes'][1]['config']['source']['parent']['fieldId']='missing'
        self.assertTrue(validate_schema(broken, publishing=True))
        broken=deepcopy(doc); broken['nodes'][1]['config']['source']['parent']['fieldId']='dept'
        self.assertTrue(validate_schema(broken, publishing=True))
        broken=deepcopy(doc); broken['nodes'][1]['config']['source']['cases']['A']*=2
        self.assertTrue(validate_schema(broken, publishing=True))
        broken=deepcopy(doc); broken['settings']['stepSections']='yes'
        self.assertTrue(validate_schema(broken, publishing=True))
