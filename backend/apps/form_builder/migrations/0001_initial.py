import uuid
import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = [('organizations', '0001_initial')]
    operations = [migrations.SeparateDatabaseAndState(
        database_operations=[],
        state_operations=[
            migrations.CreateModel(name='BuilderForm', fields=[('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('is_del', models.BooleanField(default=False, db_index=True)), ('schema', models.JSONField()), ('published_schema', models.JSONField(null=True, blank=True)), ('version', models.PositiveIntegerField(default=0)), ('membership', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='organizations.organizationmembership'))], options={'db_table': 'ubos_builder_forms'}),
        ],
    )]
