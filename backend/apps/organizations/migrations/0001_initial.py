import uuid
import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = [('identity', '0004_builder_form')]
    operations = [migrations.SeparateDatabaseAndState(
        database_operations=[],
        state_operations=[
            migrations.CreateModel(name='Organization', fields=[('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('name', models.CharField(max_length=255)), ('workspace', models.CharField(max_length=63, unique=True, validators=[django.core.validators.RegexValidator(message='Workspace may contain lowercase letters, numbers and hyphens.', regex='^[a-z0-9]+(?:-[a-z0-9]+)*$')])), ('status', models.CharField(choices=[('Active', 'Active'), ('Pending', 'Pending'), ('Suspended', 'Suspended')], db_index=True, default='Active', max_length=20)), ('is_del', models.BooleanField(default=False, db_index=True))], options={'db_table': 'ubos_organizations', 'ordering': ['-created_at'], 'constraints': [models.CheckConstraint(condition=models.Q(('status__in', ['Active', 'Pending', 'Suspended'])), name='ubos_valid_organization_status')]}),
            migrations.CreateModel(name='OrganizationMembership', fields=[('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)), ('created_at', models.DateTimeField(auto_now_add=True)), ('updated_at', models.DateTimeField(auto_now=True)), ('role', models.CharField(choices=[('Owner', 'Owner'), ('Admin', 'Admin'), ('Manager', 'Manager'), ('Employee', 'Employee')], default='Employee', max_length=20)), ('is_active', models.BooleanField(default=True)), ('organization', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='memberships', to='organizations.organization')), ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='memberships', to=settings.AUTH_USER_MODEL)), ('is_del', models.BooleanField(default=False, db_index=True))], options={'db_table': 'ubos_memberships'}),
            migrations.AddIndex(model_name='organizationmembership', index=models.Index(fields=['organization', 'role', 'is_active'], name='ubos_org_role_active_idx')),
            migrations.AddConstraint(model_name='organizationmembership', constraint=models.UniqueConstraint(fields=('organization', 'user'), name='ubos_unique_org_membership')),
            migrations.AddConstraint(model_name='organizationmembership', constraint=models.UniqueConstraint(condition=models.Q(('role', 'Owner')), fields=('organization',), name='ubos_single_org_owner')),
            migrations.AddConstraint(model_name='organizationmembership', constraint=models.CheckConstraint(condition=models.Q(('role__in', ['Owner', 'Admin', 'Manager', 'Employee'])), name='ubos_valid_membership_role')),
        ],
    )]
