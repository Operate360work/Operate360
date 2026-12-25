from django.db import models
from django.conf import settings
from apps.core.models import BaseModel

class DataModel(BaseModel):
    organization = models.ForeignKey('organizations.Organization', on_delete=models.PROTECT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    key = models.CharField(max_length=63)
    schema = models.JSONField()
    published_schema = models.JSONField(null=True)
    version = models.PositiveIntegerField(default=0)
    archived = models.BooleanField(default=False)
    class Meta:
        db_table = 'ubos_data_models'
        constraints = [models.UniqueConstraint(fields=['organization','key'], name='ubos_dm_org_key')]

    @property
    def physical_table(self):
        return 'dm_' + self.pk.hex

class DataModelVersion(BaseModel):
    model = models.ForeignKey(DataModel, on_delete=models.PROTECT, related_name='versions')
    version = models.PositiveIntegerField()
    schema = models.JSONField()
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    class Meta:
        db_table = 'ubos_data_model_versions'
        constraints = [models.UniqueConstraint(fields=['model','version'], name='ubos_dm_version')]

class SchemaChange(BaseModel):
    model = models.ForeignKey(DataModel, on_delete=models.PROTECT)
    version = models.PositiveIntegerField()
    operations = models.JSONField()
    class Meta:
        db_table = 'ubos_schema_changes'
