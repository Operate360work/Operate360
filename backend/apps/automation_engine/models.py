from django.conf import settings
from django.db import models
from apps.core.models import BaseModel


class AutomationDefinition(BaseModel):
    kind = models.CharField(max_length=8, choices=[('rule', 'Rule'), ('workflow', 'Workflow')])
    membership = models.ForeignKey('organizations.OrganizationMembership', on_delete=models.PROTECT, null=True)
    partner_client = models.ForeignKey('organizations.PartnerOrganization', on_delete=models.PROTECT, null=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    draft = models.JSONField()
    archived = models.BooleanField(default=False)
    version = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'ubos_automation_definitions'
        constraints = [models.CheckConstraint(condition=(models.Q(membership__isnull=False, partner_client__isnull=True) | models.Q(membership__isnull=True, partner_client__isnull=False)), name='ubos_automation_one_owner')]
        indexes = [models.Index(fields=['partner_client', 'kind', 'is_del'], name='ubos_auto_client_kind_idx'), models.Index(fields=['membership', 'kind', 'is_del'], name='ubos_auto_member_kind_idx')]


class AutomationVersion(BaseModel):
    definition = models.ForeignKey(AutomationDefinition, on_delete=models.PROTECT, related_name='versions')
    version = models.PositiveIntegerField()
    schema = models.JSONField()
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)

    class Meta:
        db_table = 'ubos_automation_versions'
        ordering = ['version']
        constraints = [models.UniqueConstraint(fields=['definition', 'version'], name='ubos_automation_version_unique')]


class WorkflowRun(BaseModel):
    version = models.ForeignKey(AutomationVersion,on_delete=models.PROTECT,related_name='runs')
    record_id = models.UUIDField()
    started_by = models.ForeignKey(settings.AUTH_USER_MODEL,on_delete=models.PROTECT)
    node_id = models.CharField(max_length=255)
    status = models.CharField(max_length=16,default='running')
    assignee = models.CharField(max_length=255,blank=True,default='')
    due_at = models.DateTimeField(null=True,blank=True)
    state = models.JSONField(default=dict)

    class Meta:
        db_table='ubos_workflow_runs'
        indexes=[models.Index(fields=['version','status'],name='ubos_workflow_run_status_idx')]
