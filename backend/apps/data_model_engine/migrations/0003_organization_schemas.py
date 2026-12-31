from django.db import migrations


def move_tables(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    DataModel = apps.get_model('data_model_engine', 'DataModel')
    q = schema_editor.quote_name
    with schema_editor.connection.cursor() as cursor:
        for model in DataModel.objects.all().order_by('organization_id', 'pk').iterator():
            schema = 'org_' + model.organization_id.hex
            cursor.execute(f'CREATE SCHEMA IF NOT EXISTS {q(schema)}')
            if not model.version:
                continue
            name = model.physical_table_name or 'dm_' + model.pk.hex
            cursor.execute("SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=%s AND c.relname=%s AND c.relkind IN ('r','p'))", ['business_data', name])
            if not cursor.fetchone()[0]:
                raise RuntimeError(f'Missing published table business_data.{name}; repair before migration.')
            cursor.execute(f'ALTER TABLE {q("business_data")}.{q(name)} SET SCHEMA {q(schema)}')


class Migration(migrations.Migration):
    dependencies = [('data_model_engine', '0002_physical_table_name')]
    operations = [migrations.RunPython(move_tables)]
