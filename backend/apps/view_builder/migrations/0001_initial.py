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
        migrations.CreateModel(name='BuilderView', fields=base()+[
            ('membership', fk('organizations.organizationmembership', null=True)),
            ('partner_client', fk('organizations.partnerorganization', null=True)),
            ('created_by', fk(settings.AUTH_USER_MODEL)), ('draft', models.JSONField()),
            ('published', models.JSONField(null=True)), ('version', models.PositiveIntegerField(default=0)),
            ('archived', models.BooleanField(default=False))], options={'db_table':'ubos_builder_views', 'constraints':[
                models.CheckConstraint(condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)), name='ubos_view_one_owner')]}),
        migrations.CreateModel(name='ViewVersion', fields=base()+[
            ('view', fk('view_builder.builderview', related_name='versions')), ('version', models.PositiveIntegerField()),
            ('schema', models.JSONField()), ('published_by', fk(settings.AUTH_USER_MODEL))], options={'db_table':'ubos_view_versions', 'ordering':['-version'], 'constraints':[models.UniqueConstraint(fields=['view','version'], name='ubos_view_version_unique')]}),
    ]
