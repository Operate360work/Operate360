import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion as deletion


def base():
    return [('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('is_del', models.BooleanField(default=False, db_index=True))]


def fk(target, **kwargs):
    return models.ForeignKey(target, on_delete=deletion.PROTECT, **kwargs)


class Migration(migrations.Migration):
    initial = True
    dependencies = [('organizations', '0003_partner_team'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(name='AutomationDefinition', fields=base()+[
            ('kind', models.CharField(max_length=8, choices=[('rule','Rule'),('workflow','Workflow')])),
            ('membership', fk('organizations.organizationmembership', null=True)),
            ('partner_client', fk('organizations.partnerorganization', null=True)),
            ('created_by', fk(settings.AUTH_USER_MODEL)), ('draft', models.JSONField()),
            ('archived', models.BooleanField(default=False)), ('version', models.PositiveIntegerField(default=0))],
            options={'db_table':'ubos_automation_definitions', 'constraints':[models.CheckConstraint(condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)), name='ubos_automation_one_owner')], 'indexes':[models.Index(fields=['partner_client','kind','is_del'], name='ubos_auto_client_kind_idx'), models.Index(fields=['membership','kind','is_del'], name='ubos_auto_member_kind_idx')]}),
        migrations.CreateModel(name='AutomationVersion', fields=base()+[
            ('definition', fk('automation_engine.automationdefinition', related_name='versions')), ('version', models.PositiveIntegerField()),
            ('schema', models.JSONField()), ('published_by', fk(settings.AUTH_USER_MODEL))],
            options={'db_table':'ubos_automation_versions','ordering':['version'],'constraints':[models.UniqueConstraint(fields=['definition','version'], name='ubos_automation_version_unique')]}),
    ]
