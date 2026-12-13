from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("identity", "0001_initial")]
    operations = [
        migrations.AddField(model_name=name, name="is_del",
                            field=models.BooleanField(default=False, db_index=True))
        for name in ("user", "organization", "organizationmembership")
    ]
