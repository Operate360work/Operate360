import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone
from apps.core.models import BaseModel
from apps.organizations.models import OrganizationMembership


class BuilderForm(BaseModel):
    membership = models.ForeignKey(OrganizationMembership, on_delete=models.PROTECT, null=True, blank=True)
    partner_client = models.ForeignKey("organizations.PartnerOrganization", on_delete=models.PROTECT, null=True, blank=True)
    schema = models.JSONField()
    published_schema = models.JSONField(null=True, blank=True)
    version = models.PositiveIntegerField(default=0)
    is_published = models.BooleanField(default=False)
    is_archived = models.BooleanField(default=False)

    class Meta:
        db_table = 'ubos_builder_forms'
        constraints = [models.CheckConstraint(
            condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)),
            name='ubos_form_one_owner',
        ), models.CheckConstraint(
            condition=models.Q(is_published=False) | models.Q(is_archived=False, published_schema__isnull=False, version__gt=0),
            name='ubos_form_active_publication',
        )]

    @property
    def lifecycle_status(self):
        if self.is_archived:
            return 'archived'
        if self.is_published:
            return 'published' if self.schema == self.published_schema else 'published_with_changes'
        return 'unpublished' if self.version else 'draft'


class FormVersion(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    form = models.ForeignKey(BuilderForm, on_delete=models.PROTECT, related_name='versions')
    version = models.PositiveIntegerField()
    schema = models.JSONField()
    # Legacy snapshots have no reliable publisher or publishing timestamp.
    published_at = models.DateTimeField(default=timezone.now, null=True, blank=True)
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        db_table = 'ubos_form_versions'
        ordering = ['-version']
        constraints = [
            models.UniqueConstraint(fields=['form', 'version'], name='ubos_form_version_unique'),
            models.CheckConstraint(condition=models.Q(version__gt=0), name='ubos_form_version_positive'),
        ]
