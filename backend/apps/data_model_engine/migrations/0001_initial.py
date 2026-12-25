import uuid
from django.db import migrations, models
from django.conf import settings
import django.db.models.deletion as deletion

def base():
    return [('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('is_del', models.BooleanField(default=False, db_index=True))]

def fk(target, **kwargs):
    return models.ForeignKey(target, on_delete=deletion.PROTECT, **kwargs)

class Migration(migrations.Migration):
    initial = True
    dependencies = [('organizations','0001_initial'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(name='DataModel', fields=base()+[('organization',fk('organizations.organization')),('created_by',fk(settings.AUTH_USER_MODEL)),('key',models.CharField(max_length=63)),('schema',models.JSONField()),('published_schema',models.JSONField(null=True)),('version',models.PositiveIntegerField(default=0)),('archived',models.BooleanField(default=False))], options={'db_table':'ubos_data_models','constraints':[models.UniqueConstraint(fields=['organization','key'],name='ubos_dm_org_key')]}),
        migrations.CreateModel(name='DataModelVersion', fields=base()+[('model',fk('data_model_engine.datamodel',related_name='versions')),('version',models.PositiveIntegerField()),('schema',models.JSONField()),('published_by',fk(settings.AUTH_USER_MODEL))], options={'db_table':'ubos_data_model_versions','constraints':[models.UniqueConstraint(fields=['model','version'],name='ubos_dm_version')]}),
        migrations.CreateModel(name='SchemaChange', fields=base()+[('model',fk('data_model_engine.datamodel')),('version',models.PositiveIntegerField()),('operations',models.JSONField())], options={'db_table':'ubos_schema_changes'}),
        migrations.RunSQL('CREATE SCHEMA IF NOT EXISTS business_data', reverse_sql=migrations.RunSQL.noop),
    ]
