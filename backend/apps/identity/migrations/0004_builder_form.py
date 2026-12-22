import uuid
from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies = [('identity', '0003_user_engine_access')]
    operations = [migrations.CreateModel(name='BuilderForm', fields=[
        ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('updated_at', models.DateTimeField(auto_now=True)),
        ('is_del', models.BooleanField(default=False, db_index=True)),
        ('schema', models.JSONField()), ('published_schema', models.JSONField(null=True, blank=True)),
        ('version', models.PositiveIntegerField(default=0)),
        ('membership', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='identity.organizationmembership'))], options={'db_table':'ubos_builder_forms'})]
