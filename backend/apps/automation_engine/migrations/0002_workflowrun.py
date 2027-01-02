import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies=[('automation_engine','0001_initial'),migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations=[migrations.CreateModel(name='WorkflowRun',fields=[
        ('id',models.UUIDField(primary_key=True,default=uuid.uuid4,editable=False,serialize=False)),
        ('created_at',models.DateTimeField(auto_now_add=True)),('updated_at',models.DateTimeField(auto_now=True)),
        ('is_del',models.BooleanField(default=False,db_index=True)),('record_id',models.UUIDField()),
        ('node_id',models.CharField(max_length=255)),('status',models.CharField(max_length=16,default='running')),
        ('assignee',models.CharField(max_length=255,blank=True,default='')),('due_at',models.DateTimeField(null=True,blank=True)),
        ('state',models.JSONField(default=dict)),
        ('started_by',models.ForeignKey(to=settings.AUTH_USER_MODEL,on_delete=django.db.models.deletion.PROTECT)),
        ('version',models.ForeignKey(to='automation_engine.automationversion',on_delete=django.db.models.deletion.PROTECT,related_name='runs'))],
        options={'db_table':'ubos_workflow_runs','indexes':[models.Index(fields=['version','status'],name='ubos_workflow_run_status_idx')]})]
