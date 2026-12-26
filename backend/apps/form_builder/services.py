from copy import deepcopy
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.access_management.services import engine_context
from apps.organizations.models import PartnerOrganization
from .models import BuilderForm, FormVersion
from .validation import validate_schema


def form_membership(request, action, *, lock=False):
    return engine_context(request, "form_builder", action, lock=lock)


def owner_fields(context):
    if isinstance(context, PartnerOrganization):
        return {"partner_client": context, "membership": None}
    return {"membership": context, "partner_client": None}


def form_schema(data, *, publishing=False):
    schema = data.get('schema') if isinstance(data, dict) else None
    errors = validate_schema(schema, publishing=publishing)
    if errors:
        raise ValidationError({'schema': errors})
    return schema


def form_payload(form):
    return {
        'id': str(form.pk), 'schema': form.schema, 'updatedAt': form.updated_at.isoformat(),
        'version': form.version,
        # Preserve the existing Angular status contract. New clients use lifecycleStatus.
        'status': 'published' if form.lifecycle_status == 'published' else 'draft',
        'lifecycleStatus': form.lifecycle_status, 'isPublished': form.is_published,
        'isArchived': form.is_archived,
    }


def version_payload(version, *, include_schema=False):
    result = {'id': str(version.pk), 'version': version.version,
              'publishedAt': version.published_at.isoformat() if version.published_at else None,
              'publishedBy': str(version.published_by_id) if version.published_by_id else None}
    if include_schema:
        result['schema'] = version.schema
    return result


def owned_form(member, form_id, *, lock=False):
    qs = BuilderForm.objects.filter(**owner_fields(member), is_del=False)
    if lock:
        qs = qs.select_for_update()
    return get_object_or_404(qs, pk=form_id)


def editable(form):
    if form.is_archived:
        raise ValidationError({'detail': 'Restore the archived form before modifying it.'})


def publish(form, user):
    editable(form)
    schema = form_schema({'schema': form.schema}, publishing=True)
    if form.is_published and form.published_schema == schema:
        return form  # safe retries do not create duplicate versions
    code = schema['metadata']['code'].strip().casefold()
    # Membership row is locked by the caller. Draft duplicates are allowed; live codes are unique per owner.
    for snapshot in BuilderForm.objects.filter(membership_id=form.membership_id, partner_client_id=form.partner_client_id, is_published=True, is_del=False).exclude(pk=form.pk).values_list('published_schema', flat=True):
        if isinstance(snapshot, dict) and isinstance(snapshot.get('metadata'), dict):
            existing = snapshot['metadata'].get('code')
            if isinstance(existing, str) and existing.strip().casefold() == code:
                raise ValidationError({'schema': ['metadata.code: Another active published form uses this code.']})
    next_version = form.version + 1
    FormVersion.objects.create(form=form, version=next_version, schema=deepcopy(schema), published_by=user)
    form.published_schema = deepcopy(schema)
    form.version = next_version
    form.is_published = True
    form.save(update_fields=['published_schema', 'version', 'is_published', 'updated_at'])
    return form


def lifecycle_action(form, action):
    if action == 'unpublish':
        editable(form)
        if not form.is_published:
            return form
        form.is_published = False
    elif action == 'archive':
        if form.is_archived:
            return form
        form.is_published = False
        form.is_archived = True
    elif action == 'restore':
        if not form.is_archived:
            return form
        form.is_archived = False
    else:
        raise ValueError('Unknown lifecycle action.')
    form.save(update_fields=['is_published', 'is_archived', 'updated_at'])
    return form
