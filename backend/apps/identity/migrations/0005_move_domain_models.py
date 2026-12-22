from django.db import migrations

MOVES = (("organization", "organizations"), ("organizationmembership", "organizations"),
         ("userengineaccess", "access_management"), ("builderform", "form_builder"))


def move_content_types(apps, schema_editor, reverse=False):
    ContentType = apps.get_model("contenttypes", "ContentType")
    rows = ContentType.objects.using(schema_editor.connection.alias)
    for model, app in MOVES:
        source, target = (app, "identity") if reverse else ("identity", app)
        existing = rows.filter(app_label=source, model=model)
        if existing.exists() and rows.filter(app_label=target, model=model).exists():
            raise RuntimeError(f"Conflicting content types for {model}; resolve before migrating.")
        existing.update(app_label=target)


def forwards(apps, schema_editor):
    move_content_types(apps, schema_editor)


def backwards(apps, schema_editor):
    move_content_types(apps, schema_editor, reverse=True)


class Migration(migrations.Migration):
    dependencies = [
        ("identity", "0004_builder_form"), ("organizations", "0001_initial"),
        ("access_management", "0001_initial"), ("form_builder", "0001_initial"),
        ("contenttypes", "0002_remove_content_type_name"),
    ]
    operations = [
        migrations.RunPython(forwards, backwards),
        migrations.SeparateDatabaseAndState(database_operations=[], state_operations=[
            migrations.DeleteModel(name="BuilderForm"),
            migrations.DeleteModel(name="UserEngineAccess"),
            migrations.DeleteModel(name="OrganizationMembership"),
            migrations.DeleteModel(name="Organization"),
        ]),
    ]
