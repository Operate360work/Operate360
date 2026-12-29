"""Stable, human-readable physical table names (PostgreSQL identifiers)."""
import re

from django.db import connection
from ..services.validation import fail

MAX_IDENTIFIER_LENGTH = 63


def base_name(workspace, key):
    workspace = workspace.replace('-', '_').lower()
    if not re.fullmatch(r'[a-z0-9]+(?:_[a-z0-9]+)*', workspace):
        fail('Invalid organization workspace for a physical table name.')
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', key):
        fail('Invalid data model key for a physical table name.')
    return f'{workspace}_{key}'


def suffixed_name(name, model_id):
    suffix = '_' + model_id.hex[:16]
    return name[:MAX_IDENTIFIER_LENGTH - len(suffix)].rstrip('_') + suffix


def relation_exists(name):
    # Check all PostgreSQL relations, including indexes and sequences, in this schema.
    with connection.cursor() as cursor:
        cursor.execute('''SELECT EXISTS (
            SELECT 1 FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = %s AND c.relname = %s
        )''', ['business_data', name])
        return cursor.fetchone()[0]


def allocate_name(model):
    from ..models import DataModel

    def available(name):
        return not DataModel.objects.exclude(pk=model.pk).filter(
            physical_table_name=name).exists() and not relation_exists(name)

    name = base_name(model.organization.workspace, model.key)
    if len(name) <= MAX_IDENTIFIER_LENGTH and available(name):
        return name
    candidate = suffixed_name(name, model.pk)
    if available(candidate):
        return candidate
    fail('Physical table name is already in use. Choose a different model key.')
