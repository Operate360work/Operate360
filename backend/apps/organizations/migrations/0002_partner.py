import uuid
import django.db.models.deletion
from django.db import migrations, models
from django.conf import settings


class Migration(migrations.Migration):
    dependencies = [("organizations", "0001_initial"), ("identity", "0005_move_domain_models")]
    operations = [
        migrations.CreateModel(
            name="Partner",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_del", models.BooleanField(default=False, db_index=True)),
                ("name", models.CharField(max_length=255)),
                ("code", models.CharField(max_length=63, unique=True)),
                ("type", models.CharField(max_length=10, choices=[("Internal", "Internal"), ("External", "External")])),
                ("contact_person", models.CharField(max_length=150)),
                ("email", models.EmailField(max_length=254, unique=True)),
                ("phone", models.CharField(max_length=20, blank=True)),
                ("status", models.CharField(max_length=20, choices=[("Pending", "Pending"), ("Active", "Active"), ("Suspended", "Suspended"), ("Archived", "Archived")], default="Pending")),
                ("user", models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="partner_profile", to=settings.AUTH_USER_MODEL)),
            ],
            options={"db_table": "ubos_partners", "ordering": ["-created_at"]},
        ),
        migrations.CreateModel(
            name="PartnerOrganization",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_del", models.BooleanField(default=False, db_index=True)),
                ("partner", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="clients", to="organizations.partner")),
                ("organization", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="implementation_assignment", to="organizations.organization")),
            ],
            options={"db_table": "ubos_partner_organizations"},
        ),
    ]
