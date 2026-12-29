from django.db import migrations, models


def preserve_existing_names(apps, schema_editor):
    DataModel = apps.get_model('data_model_engine', 'DataModel')
    db = schema_editor.connection.alias
    for model in DataModel.objects.using(db).filter(version__gt=0).iterator():
        DataModel.objects.using(db).filter(pk=model.pk).update(
            physical_table_name='dm_' + model.pk.hex)


class Migration(migrations.Migration):
    dependencies = [('data_model_engine', '0001_initial')]
    operations = [
        migrations.AddField(
            model_name='datamodel', name='physical_table_name',
            field=models.CharField(max_length=63, null=True, blank=True,
                                   unique=True, editable=False),
        ),
        # Irreversible: reverting to UUID-derived names after new publications
        # would leave published models pointing at the wrong physical tables.
        migrations.RunPython(preserve_existing_names),
    ]
