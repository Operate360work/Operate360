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
            migrations.CreateModel(name='UserEngineAccess', fields=[('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('is_del', models.BooleanField(default=False, db_index=True)), ('engine', models.CharField(max_length=64)), ('permissions', models.JSONField(default=list)), ('membership', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='organizations.organizationmembership'))], options={'db_table': 'ubos_user_engine_access', 'constraints': [models.UniqueConstraint(fields=('membership', 'engine'), name='ubos_unique_engine_access')]}),
        ],
    )]
