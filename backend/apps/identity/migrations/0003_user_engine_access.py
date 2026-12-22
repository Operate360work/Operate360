import uuid
from django.db import migrations, models
import django.db.models.deletion
class Migration(migrations.Migration):
    dependencies = [('identity','0002_soft_delete')]
    operations = [migrations.CreateModel(name='UserEngineAccess', fields=[('id',models.UUIDField(primary_key=True,default=uuid.uuid4,editable=False,serialize=False)),('created_at',models.DateTimeField(auto_now_add=True)),('updated_at',models.DateTimeField(auto_now=True)),('is_del',models.BooleanField(default=False,db_index=True)),('engine',models.CharField(max_length=64)),('permissions',models.JSONField(default=list)),('membership',models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,to='identity.organizationmembership'))], options={'db_table':'ubos_user_engine_access','constraints':[models.UniqueConstraint(fields=('membership','engine'),name='ubos_unique_engine_access')]})]
