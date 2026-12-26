from django.db import models
from apps.core.models import BaseModel
from apps.organizations.models import OrganizationMembership


class UserEngineAccess(BaseModel):
    membership = models.ForeignKey(OrganizationMembership, on_delete=models.CASCADE)
    engine = models.CharField(max_length=64)
    permissions = models.JSONField(default=list)
    class Meta:
        db_table = "ubos_user_engine_access"
        constraints = [models.UniqueConstraint(fields=["membership", "engine"], name="ubos_unique_engine_access")]


class PartnerEngineAccess(BaseModel):
    partner = models.ForeignKey("organizations.Partner", on_delete=models.PROTECT)
    engine = models.CharField(max_length=64)
    permissions = models.JSONField(default=list)

    class Meta:
        db_table = "ubos_partner_engine_access"
        constraints = [models.UniqueConstraint(fields=["partner", "engine"], name="ubos_unique_partner_engine_access")]
