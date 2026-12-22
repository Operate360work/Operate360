import uuid
import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


def backfill(apps, schema_editor):
    Form = apps.get_model('form_builder', 'BuilderForm')
    Version = apps.get_model('form_builder', 'FormVersion')
    alias = schema_editor.connection.alias
    for form in Form.objects.using(alias).exclude(published_schema__isnull=True).iterator():
        # Old code retained only its most recent published schema. Never invent older versions.
        version = max(form.version, 1)
        Version.objects.using(alias).create(form_id=form.pk, version=version,
            schema=form.published_schema, published_at=None, published_by=None)
        Form.objects.using(alias).filter(pk=form.pk).update(version=version, is_published=not form.is_del)


class Migration(migrations.Migration):
    dependencies = [('form_builder', '0001_initial'), ('identity', '0005_move_domain_models')]
    operations = [
        migrations.AddField(model_name='builderform', name='is_published', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='builderform', name='is_archived', field=models.BooleanField(default=False)),
        migrations.CreateModel(name='FormVersion', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('version', models.PositiveIntegerField()),
            ('schema', models.JSONField()),
            ('published_at', models.DateTimeField(default=django.utils.timezone.now, null=True, blank=True)),
            ('published_by', models.ForeignKey(to=settings.AUTH_USER_MODEL, on_delete=django.db.models.deletion.SET_NULL, null=True, blank=True, related_name='+')),
            ('form', models.ForeignKey(to='form_builder.builderform', on_delete=django.db.models.deletion.PROTECT, related_name='versions')),
        ], options={'db_table': 'ubos_form_versions', 'ordering': ['-version'], 'constraints': [
            models.UniqueConstraint(fields=['form','version'], name='ubos_form_version_unique'),
            models.CheckConstraint(condition=models.Q(version__gt=0), name='ubos_form_version_positive'),
        ]}),
        # Intentionally irreversible: reverting would discard version history.
        migrations.RunPython(backfill),
        migrations.AddConstraint(model_name='builderform', constraint=models.CheckConstraint(
            condition=models.Q(is_published=False) | models.Q(is_archived=False, published_schema__isnull=False, version__gt=0),
            name='ubos_form_active_publication')),
    ]
