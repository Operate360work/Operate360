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
    physical_table_name = models.CharField(max_length=63, null=True, blank=True, unique=True, editable=False)
    class Meta:
        db_table = 'ubos_data_models'
        constraints = [models.UniqueConstraint(fields=['organization','key'], name='ubos_dm_org_key')]

    @property
    def physical_table(self):
        if self.physical_table_name:
            return self.physical_table_name
        # Legacy compatibility for pre-migration references; unpublished models
        # do not have a physical table. Publication allocates the new name.
        if self.version:
            return 'dm_' + self.pk.hex
        from .database.naming import base_name, suffixed_name, MAX_IDENTIFIER_LENGTH
        name = base_name(self.organization.workspace, self.key)
        return name if len(name) <= MAX_IDENTIFIER_LENGTH else suffixed_name(name, self.pk)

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
