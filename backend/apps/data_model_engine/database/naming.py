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


def schema_base(name):
    from django.utils.text import slugify
    slug = slugify(name).replace('-', '_') or 'organization'
    return ('org_' + slug)[:63].rstrip('_')


def organization_schema(organization_id):
    from apps.organizations.models import Organization
    org = Organization.objects.get(pk=organization_id)
    if not org.business_schema:
        fail('Organization schema has not been initialized.')
    return org.business_schema


def ensure_organization_schema(organization_id):
    from django.db import transaction
    from apps.organizations.models import Organization
    from .schema import q
    with transaction.atomic():
        org = Organization.objects.select_for_update().get(pk=organization_id)
        if org.business_schema:
            return org.business_schema
        base = schema_base(org.name)
        if connection.vendor != 'postgresql':
            fail('Organization schemas require PostgreSQL.')
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_xact_lock(3602026)')
            candidate = base
            i = 1
            while True:
                cursor.execute('SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=%s)', [candidate])
                if not cursor.fetchone()[0] and not Organization.objects.filter(business_schema=candidate).exists():
                    break
                i += 1
                suffix = '_' + str(i)
                candidate = base[:63-len(suffix)] + suffix
            cursor.execute(f'CREATE SCHEMA {q(candidate)}')
        org.business_schema = candidate
        org.save(update_fields=['business_schema'])
        return candidate


def relation_exists(name, schema):
    # Check all PostgreSQL relations, including indexes and sequences, in this schema.
    with connection.cursor() as cursor:
        cursor.execute('''SELECT EXISTS (
            SELECT 1 FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = %s AND c.relname = %s
        )''', [schema, name])
        return cursor.fetchone()[0]


def allocate_name(model):
    from ..models import DataModel

    def available(name):
        return not DataModel.objects.exclude(pk=model.pk).filter(
            physical_table_name=name).exists() and not relation_exists(name, organization_schema(model.organization_id))

    name = base_name(model.organization.workspace, model.key)
    if len(name) <= MAX_IDENTIFIER_LENGTH and available(name):
        return name
    candidate = suffixed_name(name, model.pk)
    if available(candidate):
        return candidate
    fail('Physical table name is already in use. Choose a different model key.')
