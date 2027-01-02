"""Recompute mapped grid totals from submitted detail rows, never trust totals from the browser."""
from decimal import Decimal, InvalidOperation, localcontext
from .bindings import form_fields, groups, fail


def number(value):
    if value is None or value == '' or isinstance(value, bool): return None
    try:
        n=Decimal(str(value))
        return n if n.is_finite() else None
    except (InvalidOperation, ValueError): return None


def apply_grid_totals(schema, binding, fields, values, details):
    if not details: return
    root_nodes={n['id']:n for n in form_fields(schema['nodes'])}
    def contains_sum(expr):
        return isinstance(expr,dict) and (expr.get('kind')=='sum' or any(contains_sum(expr.get(k)) for k in ('left','right')))
    if not any(contains_sum(n.get('config',{}).get('expression')) for n in root_nodes.values()): return
    root={nid:values.get(fields[fid]['key']) for nid,fid in binding['fields'].items() if fid in fields}
    grid_nodes={g['id']:g for g in groups(schema['nodes'])}
    child_nodes={gid:{n['id']:n for n in form_fields(schema['groupTemplates'][g['templateId']]['nodes'])} for gid,g in grid_nodes.items()}
    active=set()
    def calc(node, row, gid=None):
        nid=node['id']; token=(id(row),nid)
        if token in active: fail('Circular calculated fields.')
        expr=node.get('config',{}).get('expression')
        if not expr or node['type']!='calculated': return number(row.get(nid))
        active.add(token)
        try: return evaluate(expr,row,gid)
        finally: active.remove(token)
    def evaluate(expr,row,gid):
        kind=expr['kind']
        if kind=='constant': return number(expr['value'])
        if kind=='field':
            ref=expr['reference']; target=ref['fieldId']
            if ref['scope'] in ('root','parentGroup') or gid is None: return calc(root_nodes[target],root) if target in root_nodes else None
            return calc(child_nodes[gid][target],row,gid) if target in child_nodes[gid] else None
        if kind=='sum':
            group=expr['groupId']; target=expr['fieldId']
            if group not in details or target not in child_nodes.get(group,{}): fail('Invalid grid sum reference.')
            return sum((calc(child_nodes[group][target],r,group) or Decimal(0) for r in details[group]),Decimal(0))
        left=evaluate(expr['left'],row,gid); right=evaluate(expr['right'],row,gid)
        if left is None or right is None: return None
        op=expr['operator']
        if op=='add': return left+right
        if op=='subtract': return left-right
        if op=='multiply': return left*right
        if right==0: fail('Division by zero.')
        return left/right
    def stored(v):
        if v is None: return None
        return format(v.quantize(Decimal('0.0000000001')).normalize(),'f')
    try:
        with localcontext() as ctx:
            ctx.prec=50
            for gid,rows in details.items():
                for row in rows:
                    for nid,node in child_nodes[gid].items():
                        if node['type']=='calculated' and binding['details'][gid]['fields'].get(nid): row[nid]=stored(calc(node,row,gid))
            for nid,node in root_nodes.items():
                fid=binding['fields'].get(nid)
                if node['type']=='calculated' and fid in fields: values[fields[fid]['key']]=stored(calc(node,root))
    except (InvalidOperation, OverflowError, KeyError, RecursionError): fail('Invalid or excessive grid calculation.')
