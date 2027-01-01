"""Shared rules for values omitted from create forms."""

def auto_uuid(field, schema):
    """Never invent foreign keys, system values or deprecated fields."""
    return (field['type'] == 'uuid' and not field['system'] and not field['deprecated']
            and not any(r['fieldId'] == field['id'] for r in schema.get('relationships', [])))
