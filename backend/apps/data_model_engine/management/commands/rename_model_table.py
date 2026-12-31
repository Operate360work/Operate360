from uuid import UUID

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError, connection, transaction
from rest_framework.exceptions import ValidationError
from apps.organizations.models import Organization
from ...models import DataModel
from ...database.naming import allocate_name, organization_schema
from ...database.schema import q


class Command(BaseCommand):
    help = 'Preview or rename one legacy UUID-named published model table without dropping data.'

    def add_arguments(self, parser):
        parser.add_argument('model_id', type=UUID)
        parser.add_argument('--apply', action='store_true', help='Actually rename the table.')

    def handle(self, *args, **options):
        try:
            with transaction.atomic():
                self.rename(options['model_id'], options['apply'])
        except (DataModel.DoesNotExist, Organization.DoesNotExist):
            raise CommandError('Data model or organization not found.')
        except (DatabaseError, ValidationError) as exc:
            raise CommandError(f'Rename failed; no changes committed: {exc}') from exc

    def rename(self, model_id, apply):
        org_id = DataModel.objects.values_list('organization_id', flat=True).get(pk=model_id)
        # Match the engine's organization -> model lock order.
        Organization.objects.select_for_update().get(pk=org_id)
        model = DataModel.objects.select_for_update().get(pk=model_id, organization_id=org_id)
        if not model.version or not model.physical_table_name:
            raise CommandError('Run the migration first; an existing published model is required.')
        schema = organization_schema(org_id)
        old = model.physical_table_name
        if old != 'dm_' + model.pk.hex:
            self.stdout.write(f'Already uses a stored name: {schema}.{old}')
            return
        new = allocate_name(model)
        with connection.cursor() as cursor:
            cursor.execute('''SELECT EXISTS (
                SELECT 1 FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = %s AND c.relname = %s AND c.relkind IN ('r', 'p')
            )''', [schema, old])
            if not cursor.fetchone()[0]:
                raise CommandError(f'Physical table {schema}.{old} does not exist.')
            self.stdout.write(f'{schema}.{old} -> {schema}.{new}')
            if not apply:
                self.stdout.write('Preview only. Add --apply to perform the rename.')
                return
            cursor.execute("SET LOCAL lock_timeout = '5s'")
            cursor.execute("SET LOCAL statement_timeout = '30s'")
            cursor.execute(f'ALTER TABLE {q(schema)}.{q(old)} RENAME TO {q(new)}')
        model.physical_table_name = new
        model.save(update_fields=['physical_table_name', 'updated_at'])
        self.stdout.write(self.style.SUCCESS('Table and stored name updated.'))
