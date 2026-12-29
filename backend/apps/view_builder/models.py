from django.conf import settings
from django.db import models
from apps.core.models import BaseModel


class BuilderView(BaseModel):
    membership = models.ForeignKey('organizations.OrganizationMembership', on_delete=models.PROTECT, null=True)
    partner_client = models.ForeignKey('organizations.PartnerOrganization', on_delete=models.PROTECT, null=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    draft = models.JSONField()
    published = models.JSONField(null=True)
    version = models.PositiveIntegerField(default=0)
    archived = models.BooleanField(default=False)

    class Meta:
        db_table = 'ubos_builder_views'
        constraints = [models.CheckConstraint(condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)), name='ubos_view_one_owner')]


class ViewVersion(BaseModel):
    view = models.ForeignKey(BuilderView, on_delete=models.PROTECT, related_name='versions')
    version = models.PositiveIntegerField()
    schema = models.JSONField()
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)

    class Meta:
        db_table = 'ubos_view_versions'
        ordering = ['-version']
        constraints = [models.UniqueConstraint(fields=['view', 'version'], name='ubos_view_version_unique')]
