import uuid
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models.functions import Lower


def seed_roles(apps, schema_editor):
    Partner = apps.get_model("organizations", "Partner")
    Role = apps.get_model("organizations", "PartnerRole")
    for partner in Partner.objects.using(schema_editor.connection.alias).filter(is_del=False):
        for name, permissions in (
            ("Implementation User", []),
            ("Team Manager", ["manage_users", "delegate_permissions"]),
        ):
            Role.objects.using(schema_editor.connection.alias).get_or_create(
                partner=partner, name=name, defaults={"permissions": permissions})


class Migration(migrations.Migration):
    dependencies = [("organizations", "0002_partner")]
    operations = [
        migrations.CreateModel(
            name="PartnerRole",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_del", models.BooleanField(default=False, db_index=True)),
                ("name", models.CharField(max_length=100)),
                ("permissions", models.JSONField(default=list)),
                ("partner", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="team_roles", to="organizations.partner")),
            ],
            options={"db_table": "ubos_partner_roles", "constraints": [
                models.UniqueConstraint(Lower("name"), "partner", name="ubos_partner_role_name_ci"),
            ]},
        ),
        migrations.CreateModel(
            name="PartnerMember",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_del", models.BooleanField(default=False, db_index=True)),
                ("designation", models.CharField(max_length=100)),
                ("grants", models.JSONField(default=list)),
                ("manager", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="partner_reports", to=settings.AUTH_USER_MODEL)),
                ("partner", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="team_members", to="organizations.partner")),
                ("role", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to="organizations.partnerrole")),
                ("user", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="partner_member", to=settings.AUTH_USER_MODEL)),
            ],
            options={"db_table": "ubos_partner_members", "indexes": [models.Index(fields=["partner", "manager"], name="ubos_partner_manager_idx")]},
        ),
        migrations.RunPython(seed_roles, migrations.RunPython.noop),
    ]
