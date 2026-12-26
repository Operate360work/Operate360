import uuid
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("access_management", "0001_initial"), ("organizations", "0002_partner")]
    operations = [
        migrations.CreateModel(
            name="PartnerEngineAccess",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_del", models.BooleanField(default=False, db_index=True)),
                ("engine", models.CharField(max_length=64)),
                ("permissions", models.JSONField(default=list)),
                ("partner", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to="organizations.partner")),
            ],
            options={"db_table": "ubos_partner_engine_access",
                     "constraints": [models.UniqueConstraint(fields=["partner", "engine"], name="ubos_unique_partner_engine_access")]},
        ),
    ]
