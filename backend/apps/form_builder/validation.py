"""Validate schema definitions, never execute formulas, rules or user regexes.

Drafts may contain unfinished references/formulas; publishing requires resolution.
This is schema validation, not validation of submitted business records.
"""
import json
import math
import re
from datetime import date, time
from decimal import Decimal

TEXT = {'required', 'minLength', 'maxLength', 'pattern'}
NUMBER = {'required', 'min', 'max'}
DATE = {'required', 'minDate', 'maxDate'}
BOOLEAN = {'required', 'mustBeTrue'}
FILE = {'required', 'maxFileSizeBytes', 'allowedMimeTypes', 'minFiles', 'maxFiles'}
VALIDATIONS = {**{k: TEXT for k in ('text', 'textarea', 'phone', 'url')},
    'email': TEXT | {'email'}, **{k: NUMBER for k in ('number', 'percentage', 'rating', 'slider', 'calculated')},
    **{k: DATE for k in ('date', 'datetime', 'dateRange')}, 'currency': {'required', 'minAmount', 'maxAmount'},
    'time': {'required', 'minTime', 'maxTime'}, 'select': {'required'}, 'radio': {'required'},
    'multiSelect': {'required', 'minSelections', 'maxSelections'}, 'hidden': {'required'},
    'checkbox': BOOLEAN, 'toggle': BOOLEAN, 'file': FILE, 'image': FILE,
    'signature': {'required', 'maxFileSizeBytes', 'allowedMimeTypes'}}
CONFIG = {k: set() for k in VALIDATIONS}
for k in ('text', 'textarea', 'email', 'phone', 'url', 'number', 'currency', 'percentage', 'select', 'multiSelect'):
    CONFIG[k].add('placeholder')
for k in ('number', 'currency', 'percentage'):
    CONFIG[k].update(('step', 'precision'))
for k in ('rating', 'slider'):
    CONFIG[k].add('step')
for k in ('select', 'multiSelect', 'radio'):
    CONFIG[k].add('source')
CONFIG['textarea'].add('rows'); CONFIG['currency'].add('currencyCode')
CONFIG['file'].add('multiple'); CONFIG['image'].add('multiple'); CONFIG['calculated'].add('expression')
RESERVED = {'__proto__', 'prototype', 'constructor', 'instanceId'}
MAX_BYTES = 2_000_000
MAX_NODES = 5000
MAX_DEPTH = 16
MAX_GROUP_INSTANCES = 100


def text(value, required=False):
    return isinstance(value, str) and (not required or bool(value.strip()))


def integer(value, minimum=0, maximum=None):
    return type(value) is int and value >= minimum and (maximum is None or value <= maximum)


def number(value):
    return type(value) in (int, float) and (type(value) is int or math.isfinite(value))


def decimal(value):
    return isinstance(value, str) and len(value) <= 100 and re.fullmatch(r'-?\d+(?:\.\d+)?', value) is not None


def date_value(value):
    try:
        return isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value) is not None and bool(date.fromisoformat(value))
    except ValueError:
        return False


def time_value(value):
    try:
        return isinstance(value, str) and re.fullmatch(r'\d{2}:\d{2}(?::\d{2})?', value) is not None and bool(time.fromisoformat(value))
    except ValueError:
        return False


def datetime_value(value):
    if not isinstance(value, str):
        return False
    parts = value.split('T')
    return len(parts) == 2 and date_value(parts[0]) and time_value(parts[1])


def attachment(value):
    return isinstance(value, dict) and text(value.get('id'), True) and text(value.get('name'))


def field_value(kind, value):
    if kind in ('text', 'textarea', 'email', 'phone', 'url'):
        return isinstance(value, str)
    if kind in ('checkbox', 'toggle'):
        return type(value) is bool
    if kind == 'multiSelect':
        return isinstance(value, list) and all(isinstance(v, str) for v in value) and len(set(value)) == len(value)
    if kind in ('file', 'image'):
        return isinstance(value, list) and all(attachment(v) for v in value)
    if kind == 'hidden':
        return value is None or isinstance(value, (str, bool)) or number(value)
    if value is None:
        return True
    if kind in ('number', 'percentage', 'rating', 'slider', 'calculated'):
        return number(value)
    if kind == 'currency': return decimal(value)
    if kind == 'date': return date_value(value)
    if kind == 'time': return time_value(value)
    if kind == 'datetime': return datetime_value(value)
    if kind == 'dateRange':
        return isinstance(value, dict) and date_value(value.get('start')) and date_value(value.get('end')) and value['start'] <= value['end']
    if kind in ('select', 'radio'): return isinstance(value, str)
    if kind == 'signature': return attachment(value)
    return False


def validation_value(key, value):
    if key in ('required', 'mustBeTrue'): return type(value) is bool
    if key == 'email': return value is True
    if key in ('minLength', 'maxLength', 'minSelections', 'maxSelections', 'minFiles', 'maxFiles'): return integer(value)
    if key == 'maxFileSizeBytes': return integer(value, 1)
    if key in ('min', 'max'): return number(value)
    if key in ('minAmount', 'maxAmount'): return decimal(value)
    if key in ('minDate', 'maxDate'): return date_value(value)
    if key in ('minTime', 'maxTime'): return time_value(value)
    if key == 'allowedMimeTypes': return isinstance(value, list) and bool(value) and all(text(v) and '/' in v for v in value)
    # JS regex syntax is not identical to Python's. Check bounds, don't compile or execute here.
    if key == 'pattern': return text(value) and len(value) <= 256
    return False


class SchemaValidator:
    def __init__(self, publishing=False):
        self.publishing = publishing
        self.errors = []
        self.scopes = {None: {}}
        self.ids = set()
        self.edges = {None: set()}
        self.parents = {}
        self.references = []
        self.count = 0

    def error(self, path, message):
        if len(self.errors) < 100:
            self.errors.append(f'{path}: {message}')

    def object(self, value, path):
        if not isinstance(value, dict):
            self.error(path, 'Expected an object.')
            return False
        return True

    def ref(self, value, scope, path, node=False, validation=None, action_value=None, action_kind=None):
        if not self.object(value, path): return
        key = 'nodeId' if node else 'fieldId'
        if value.get('scope') not in ('root', 'currentGroup', 'parentGroup') or not text(value.get(key), True):
            self.error(path, 'Invalid reference scope or ID.')
            return
        self.references.append((value['scope'], value[key], scope, path, node, validation, action_value, action_kind))

    def expression(self, value, scope, path, depth=0):
        if depth > MAX_DEPTH:
            self.error(path, 'Formula nesting limit exceeded.'); return
        if not self.object(value, path): return
        kind = value.get('kind')
        if kind == 'constant':
            if not number(value.get('value')): self.error(path, 'Expected a finite numeric constant.')
        elif kind == 'field': self.ref(value.get('reference'), scope, path+'.reference')
        elif kind == 'binary':
            if value.get('operator') not in ('add', 'subtract', 'multiply', 'divide'): self.error(path, 'Invalid formula operator.')
            for k in ('left', 'right'): self.expression(value.get(k), scope, path+'.'+k, depth+1)
        else: self.error(path, 'Unsupported formula kind.')

    def condition(self, value, scope, path, depth=0):
        if depth > MAX_DEPTH:
            self.error(path, 'Condition nesting limit exceeded.'); return
        if not self.object(value, path): return
        kind = value.get('kind')
        if kind in ('comparison', 'empty'):
            self.ref(value.get('field'), scope, path+'.field')
            if kind == 'empty':
                if 'negate' in value and type(value['negate']) is not bool: self.error(path, 'negate must be boolean.')
            else:
                if value.get('operator') not in ('equals', 'notEquals', 'greaterThan', 'greaterOrEqual', 'lessThan', 'lessOrEqual', 'contains'): self.error(path, 'Invalid comparison operator.')
                operand = value.get('operand')
                if self.object(operand, path+'.operand'):
                    if operand.get('kind') == 'field': self.ref(operand.get('reference'), scope, path+'.operand.reference')
                    elif operand.get('kind') != 'literal' or 'value' not in operand: self.error(path, 'Invalid comparison operand.')
        elif kind in ('all', 'any'):
            items = value.get('conditions')
            if not isinstance(items, list) or (self.publishing and not items): self.error(path, 'Expected a condition array.')
            else:
                for n, item in enumerate(items): self.condition(item, scope, f'{path}.conditions[{n}]', depth+1)
        elif kind == 'not': self.condition(value.get('condition'), scope, path+'.condition', depth+1)
        else: self.error(path, 'Unsupported condition kind.')

    def rules(self, rules, scope, path):
        if not isinstance(rules, list): self.error(path, 'Expected a rules array.'); return
        ids = set()
        for n, rule in enumerate(rules):
            p = f'{path}[{n}]'
            if not self.object(rule, p): continue
            rid = rule.get('id')
            if not text(rid, True) or rid in ids: self.error(p, 'Invalid or duplicate rule ID.')
            else: ids.add(rid)
            if not text(rule.get('name')) or not number(rule.get('priority')): self.error(p, 'Rule name and numeric priority required.')
            self.condition(rule.get('when'), scope, p+'.when')
            for branch in ('then', 'otherwise'):
                if branch == 'otherwise' and branch not in rule: continue
                actions = rule.get(branch)
                if not isinstance(actions, list): self.error(p+'.'+branch, 'Expected action array.'); continue
                for j, action in enumerate(actions):
                    ap = f'{p}.{branch}[{j}]'
                    if not self.object(action, ap): continue
                    k = action.get('kind'); v = action.get('value')
                    if k == 'blockSubmission':
                        if not text(action.get('message'), True): self.error(ap, 'Submission-block message required.')
                        continue
                    if k not in ('setVisible', 'setRequired', 'setDisabled', 'setValue', 'clearValue', 'setValidation'):
                        self.error(ap, 'Unsupported action.'); continue
                    if k in ('setVisible', 'setRequired', 'setDisabled') and type(v) is not bool: self.error(ap, 'Boolean action value required.')
                    if k == 'setValue' and 'value' not in action: self.error(ap, 'Action value required.')
                    validation = action.get('validation') if k == 'setValidation' else None
                    if k == 'setValidation' and (not text(validation, True) or validation not in set().union(*VALIDATIONS.values()) or 'value' not in action or (v is not None and not validation_value(validation, v))): self.error(ap, 'Invalid validation action.')
                    self.ref(action.get('target'), scope, ap+'.target', node=k=='setVisible', validation=validation, action_value=v, action_kind=k)

    def field(self, node, scope, p):
        k = node.get('type')
        if not isinstance(k, str) or k not in VALIDATIONS: self.error(p, 'Unsupported field type.'); return
        config = node.get('config')
        if self.object(config, p+'.config'):
            for key, value in config.items():
                if key not in CONFIG[k]: self.error(p+'.config', f'Unsupported config key {key}.'); continue
                if key in ('placeholder', 'currencyCode') and not text(value): self.error(p+'.config', f'{key} must be text.')
                if key == 'step' and (not number(value) or value <= 0): self.error(p+'.config', 'step must be positive.')
                if key == 'precision' and not integer(value): self.error(p+'.config', 'precision must be nonnegative.')
                if key == 'rows' and not integer(value, 1): self.error(p+'.config', 'rows must be positive.')
                if key == 'multiple' and type(value) is not bool: self.error(p+'.config', 'multiple must be boolean.')
            if k in ('file','image') and type(config.get('multiple')) is not bool: self.error(p+'.config', 'multiple is required.')
            if k == 'calculated':
                expr = config.get('expression')
                if expr is not None: self.expression(expr, scope, p+'.config.expression')
                elif self.publishing: self.error(p+'.config.expression', 'Calculated field requires a formula.')
            if k in ('select','multiSelect','radio'):
                source = config.get('source')
                if self.object(source, p+'.config.source'):
                    if source.get('kind') == 'static':
                        options = source.get('options'); values = set()
                        if not isinstance(options, list): self.error(p, 'Options must be an array.')
                        else:
                            for opt in options:
                                if not isinstance(opt, dict) or not text(opt.get('label')) or not text(opt.get('value'), True): self.error(p, 'Invalid option.'); continue
                                if opt['value'] in values: self.error(p, 'Duplicate option value.')
                                values.add(opt['value'])
                            default = node.get('defaultValue')
                            if self.publishing:
                                if not values: self.error(p, 'Add static options before publishing.')
                                if isinstance(default, str) and default not in values: self.error(p, 'Default option is not available.')
                                if isinstance(default, list) and any(not isinstance(v,str) or v not in values for v in default): self.error(p, 'Default options are not available.')
                    elif source.get('kind') == 'dependent':
                        parent=source.get('parent'); self.ref(parent,scope,p+'.config.source.parent')
                        if isinstance(parent,dict) and parent.get('fieldId')==node.get('id'): self.error(p,'Dependent source cannot reference itself.')
                        cases=source.get('cases')
                        if not isinstance(cases,dict) or len(cases)>200 or (self.publishing and not cases): self.error(p,'Configure 1–200 dependent option cases.')
                        else:
                            for parent_value, options in cases.items():
                                if not text(parent_value,True) or parent_value in ('__proto__','constructor','prototype') or not isinstance(options,list) or len(options)>200: self.error(p,'Invalid dependent option case.'); continue
                                values=set()
                                for opt in options:
                                    if not isinstance(opt,dict) or not text(opt.get('label')) or not text(opt.get('value'),True): self.error(p,'Invalid dependent option.'); continue
                                    if opt['value'] in values: self.error(p,'Duplicate dependent option value.')
                                    values.add(opt['value'])
                    elif source.get('kind') == 'registered':
                        if not text(source.get('sourceId'), self.publishing): self.error(p, 'Registered source ID required.')
                        params = source.get('parameters', {})
                        if self.object(params, p+'.config.source.parameters'):
                            for key, ref in params.items(): self.ref(ref, scope, p+'.config.source.parameters.'+key)
                    else: self.error(p, 'Invalid option source.')
        validation = node.get('validation', {})
        if self.object(validation, p+'.validation'):
            valid = {}
            for key, value in validation.items():
                if key not in VALIDATIONS[k] or not validation_value(key, value): self.error(p+'.validation', f'Invalid {key} for {k}.')
                else: valid[key] = value
            for lo, hi in [('min','max'),('minLength','maxLength'),('minSelections','maxSelections'),('minFiles','maxFiles'),('minAmount','maxAmount'),('minDate','maxDate'),('minTime','maxTime')]:
                if lo in valid and hi in valid:
                    a,b = valid[lo],valid[hi]
                    if lo == 'minAmount': a,b = Decimal(a),Decimal(b)
                    if a > b: self.error(p+'.validation', f'{lo} cannot exceed {hi}.')
        if 'defaultValue' in node and not field_value(k, node['defaultValue']): self.error(p, 'Invalid default value type.')
        messages = node.get('errorMessages', {})
        if self.object(messages, p+'.errorMessages'):
            for key, value in messages.items():
                if key not in VALIDATIONS[k] or not text(value): self.error(p, 'Invalid validation error message.')

    def group(self, node, scope, p):
        target = node.get('templateId')
        if not text(target, True): self.error(p, 'Template ID required.')
        elif target not in self.scopes:
            if self.publishing: self.error(p, f'Unknown template {target}.')
        else:
            self.edges[scope].add(target)
            self.parents.setdefault(target, set()).add(scope)
        gen = node.get('generation')
        if not self.object(gen, p+'.generation'): return
        k = gen.get('kind')
        if k == 'conditional': self.condition(gen.get('when'), scope, p+'.generation.when')
        elif k in ('manual','count'):
            lo, hi = gen.get('minInstances'), gen.get('maxInstances')
            if not integer(lo,0,MAX_GROUP_INSTANCES) or not integer(hi,0,MAX_GROUP_INSTANCES) or lo > hi:
                self.error(p, 'Invalid group limits (0–100).')
            elif k == 'manual' and not integer(gen.get('initialInstances'),lo,hi): self.error(p, 'Initial count outside group limits.')
            if k == 'manual' and any(type(gen.get(key)) is not bool for key in ('allowAdd','allowRemove')): self.error(p, 'Manual group flags must be boolean.')
            if k == 'count': self.ref(gen.get('countField'), scope, p+'.generation.countField')
        elif k != 'single': self.error(p, 'Unknown group generation mode.')

    def nodes(self, nodes, scope, path, keys, depth=0):
        if depth > MAX_DEPTH: self.error(path, 'Node nesting limit exceeded.'); return
        if not isinstance(nodes,list): self.error(path,'Expected node array.'); return
        for n,node in enumerate(nodes):
            p=f'{path}[{n}]'; self.count += 1
            if self.count > MAX_NODES: self.error(p,'Node limit exceeded.'); return
            if not self.object(node,p): continue
            nid=node.get('id'); kind=node.get('kind')
            if not text(nid,True) or nid in self.ids: self.error(p,'Invalid or duplicate node ID.')
            else:
                self.ids.add(nid); self.scopes[scope][nid]=node
            if not text(node.get('label')): self.error(p,'Node label must be text.')
            for flag in ('hidden','disabled','readOnly'):
                if flag in node and type(node[flag]) is not bool: self.error(p,f'{flag} must be boolean.')
            if 'layout' in node:
                layout=node['layout']
                if self.object(layout,p+'.layout') and 'columnSpan' in layout and not integer(layout['columnSpan'],1,12): self.error(p,'Invalid column span.')
            if kind in ('field','group'):
                key=node.get('key')
                if not text(key,True) or not re.fullmatch(r'[a-zA-Z_][a-zA-Z0-9_]*',key) or key in RESERVED or key in keys: self.error(p,'Unsafe or duplicate field/group key.')
                else: keys.add(key)
                if kind=='field': self.field(node,scope,p)
                else: self.group(node,scope,p)
            elif kind=='layout':
                if node.get('type') not in ('heading','paragraph','divider','section','columns'): self.error(p,'Invalid layout type.')
                if 'content' in node and not text(node['content']): self.error(p,'Layout content must be text.')
                if 'columns' in node and not integer(node['columns'],1,12): self.error(p,'Invalid layout columns.')
                if 'children' in node: self.nodes(node['children'],scope,p+'.children',keys,depth+1)
            else: self.error(p,'Unsupported node kind.')

    def check_references(self):
        for mode, nid, scope, path, node, validation, action_value, action_kind in self.references:
            if mode == 'root': targets = {None}
            elif mode == 'currentGroup': targets = {scope}
            else: targets = self.parents.get(scope, set()) if scope is not None else set()
            # In Angular, the parent of a top-level group is the root scope.
            if not targets and scope is not None and mode=='parentGroup' and not self.parents.get(scope):
                continue  # an unused template has no parent context until placed
            for target in targets or [False]:
                found = self.scopes.get(target,{}).get(nid)
                if not found or (not node and found.get('kind')!='field'):
                    self.error(path,f'Unresolved {mode} reference {nid}.'); continue
                kind=found.get('type')
                if action_kind=='setValidation' and validation not in VALIDATIONS.get(kind,set()): self.error(path,'Validation not supported by target field.')
                if action_kind=='setValue' and not field_value(kind,action_value): self.error(path,'Action value does not match target field type.')

    def check_cycles(self):
        # Iterative graph traversal avoids recursion on malicious template chains.
        active=set(); completed=set()
        for root in self.edges:
            if root in completed: continue
            stack=[(root,iter(self.edges[root]))]; active.add(root)
            while stack:
                current, children=stack[-1]
                child=next(children, ...)
                if child is ...:
                    stack.pop(); active.remove(current); completed.add(current); continue
                if child in active: self.error('groupTemplates','Circular group template reference.'); return
                if child not in completed:
                    if len(stack)>MAX_DEPTH: self.error('groupTemplates','Group nesting limit exceeded.'); return
                    active.add(child); stack.append((child,iter(self.edges[child])))

    def validate(self, schema):
        if not self.object(schema,'schema'): return self.errors
        try:
            if len(json.dumps(schema,ensure_ascii=False,allow_nan=False).encode('utf-8')) > MAX_BYTES:
                return ['schema: Maximum size is 2 MB.']
        except (TypeError,ValueError,OverflowError,RecursionError,UnicodeError):
            return ['schema: Invalid JSON data or excessive nesting.']
        pending = [(schema, 0)]
        while pending:
            value, depth = pending.pop()
            if depth > 80:
                return ['schema: JSON nesting limit exceeded.']
            if isinstance(value, dict):
                if any(key in ('__proto__', 'prototype', 'constructor') for key in value):
                    return ['schema: Unsafe JSON object key.']
                pending.extend((item, depth + 1) for item in value.values())
            elif isinstance(value, list):
                pending.extend((item, depth + 1) for item in value)
        if type(schema.get('schemaVersion')) is not int or schema['schemaVersion']!=1: self.error('schemaVersion','Only schema version 1 is supported.')
        metadata=schema.get('metadata')
        if self.object(metadata,'metadata'):
            for key in ('name','code'):
                if not text(metadata.get(key),True) or len(metadata[key])>255: self.error('metadata.'+key,'Required (maximum 255 characters).')
            for key in ('description','moduleCode'):
                if key in metadata and not text(metadata[key]): self.error('metadata.'+key,'Expected text.')
        settings=schema.get('settings')
        if self.object(settings,'settings'):
            if not integer(settings.get('columns'),1,12): self.error('settings.columns','Expected 1–12 columns.')
            if settings.get('hiddenValuePolicy') not in ('exclude','retain'): self.error('settings.hiddenValuePolicy','Invalid policy.')
            if 'stepSections' in settings and type(settings['stepSections']) is not bool: self.error('settings.stepSections','Expected boolean.')
            if not text(settings.get('submitLabel')): self.error('settings.submitLabel','Expected text.')
            if 'successMessage' in settings and not text(settings['successMessage']): self.error('settings.successMessage','Expected text.')
        templates=schema.get('groupTemplates')
        if not self.object(templates,'groupTemplates'): return self.errors
        if len(templates)>MAX_NODES: return ['groupTemplates: Template limit exceeded.']
        for key,template in templates.items():
            if not text(key,True) or key in RESERVED or not isinstance(template,dict) or template.get('id')!=key or not text(template.get('name')): self.error('groupTemplates','Invalid template definition.'); continue
            self.scopes[key]={}; self.edges[key]=set()
        self.nodes(schema.get('nodes'),None,'nodes',set()); self.rules(schema.get('rules'),None,'rules')
        for key in templates:
            if key in self.scopes:
                template=templates[key]; self.nodes(template.get('nodes'),key,'groupTemplates.'+key+'.nodes',set()); self.rules(template.get('rules'),key,'groupTemplates.'+key+'.rules')
        self.check_cycles()
        if self.publishing and not self.errors: self.check_references()
        return self.errors


def validate_schema(schema, *, publishing=False):
    return SchemaValidator(publishing).validate(schema)
