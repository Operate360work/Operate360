import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("form_builder", "0002_form_lifecycle"), ("organizations", "0002_partner")]
    operations = [
        migrations.AlterField(model_name="builderform", name="membership", field=models.ForeignKey(
            blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to="organizations.organizationmembership")),
        migrations.AddField(model_name="builderform", name="partner_client", field=models.ForeignKey(
            blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to="organizations.partnerorganization")),
        migrations.AddConstraint(model_name="builderform", constraint=models.CheckConstraint(
            condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)),
            name="ubos_form_one_owner")),
    ]
