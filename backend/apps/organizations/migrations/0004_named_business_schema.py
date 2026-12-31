from django.db import migrations, models
from django.utils.text import slugify


def rename_schemas(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    Organization = apps.get_model('organizations', 'Organization')
    DataModel = apps.get_model('data_model_engine', 'DataModel')
    db = schema_editor.connection.alias
    q = schema_editor.quote_name
    with schema_editor.connection.cursor() as cursor:
        cursor.execute('SELECT pg_advisory_xact_lock(3602026)')
        for org in Organization.objects.using(db).order_by('pk').iterator():
            old = 'org_' + org.pk.hex
            cursor.execute('SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=%s)', [old])
            exists = cursor.fetchone()[0]
            if not exists and not DataModel.objects.using(db).filter(organization_id=org.pk).exists():
                continue
            if not exists and DataModel.objects.using(db).filter(organization_id=org.pk, version__gt=0).exists():
                raise RuntimeError(f'Missing existing schema {old}; investigate before migrating.')
            base = ('org_' + (slugify(org.name).replace('-', '_') or 'organization'))[:63].rstrip('_')
            candidate = base
            i = 1
            while True:
                cursor.execute('SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=%s)', [candidate])
                occupied = cursor.fetchone()[0]
                if (not occupied or (exists and candidate == old)) and not Organization.objects.using(db).filter(business_schema=candidate).exists():
                    break
                i += 1
                suffix = '_' + str(i)
                candidate = base[:63-len(suffix)] + suffix
            if exists and candidate != old:
                cursor.execute(f'ALTER SCHEMA {q(old)} RENAME TO {q(candidate)}')
            elif not exists:
                cursor.execute(f'CREATE SCHEMA {q(candidate)}')
            Organization.objects.using(db).filter(pk=org.pk).update(business_schema=candidate)


class Migration(migrations.Migration):
    dependencies = [('organizations', '0003_partner_team'), ('data_model_engine', '0003_organization_schemas')]
    operations = [
        migrations.AddField(model_name='organization', name='business_schema', field=models.CharField(max_length=63, null=True, blank=True, unique=True, editable=False)),
        migrations.RunPython(rename_schemas),
    ]
