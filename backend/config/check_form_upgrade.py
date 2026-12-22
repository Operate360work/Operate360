"""Exercise the old-to-new migration on a disposable, in-memory database.

Run from backend: python -m config.check_form_upgrade
Never imports or modifies the production database.
"""
import os


def main():
    os.environ['DJANGO_SETTINGS_MODULE'] = 'config.test_settings'
    import django
    django.setup()
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor
    from apps.form_builder.test_schema import schema
    if connection.vendor != 'sqlite' or connection.settings_dict['NAME'] != ':memory:':
        raise RuntimeError('This check requires a disposable in-memory SQLite database.')

    previous = [('identity', '0004_builder_form')]
    executor = MigrationExecutor(connection)
    executor.migrate(previous)
    old = executor.loader.project_state(previous).apps
    user = old.get_model('identity', 'User').objects.create(email='legacy@example.com', full_name='Legacy', password='not-a-real-password')
    org = old.get_model('identity', 'Organization').objects.create(name='Legacy', workspace='legacy')
    member = old.get_model('identity', 'OrganizationMembership').objects.create(organization=org, user=user)
    grant = old.get_model('identity', 'UserEngineAccess').objects.create(membership=member, engine='form_builder', permissions=['view','publish'])
    published = schema(); draft = schema(); draft['metadata']['name'] = 'Unpublished edit'
    form = old.get_model('identity', 'BuilderForm').objects.create(membership=member, schema=draft, published_schema=published, version=3)
    ct = old.get_model('contenttypes', 'ContentType').objects.create(app_label='identity', model='builderform')
    executor = MigrationExecutor(connection)
    executor.migrate(executor.loader.graph.leaf_nodes())

    from apps.identity.models import User
    from apps.organizations.models import Organization, OrganizationMembership
    from apps.access_management.models import UserEngineAccess
    from apps.form_builder.models import BuilderForm, FormVersion
    from django.contrib.contenttypes.models import ContentType
    assert User.objects.filter(pk=user.pk).exists()
    assert Organization.objects.filter(pk=org.pk).exists()
    assert OrganizationMembership.objects.filter(pk=member.pk, user_id=user.pk).exists()
    assert UserEngineAccess.objects.get(pk=grant.pk).permissions == ['view','publish']
    migrated = BuilderForm.objects.get(pk=form.pk)
    assert migrated.schema == draft and migrated.published_schema == published
    assert migrated.lifecycle_status == 'published_with_changes' and migrated.version == 3
    history = FormVersion.objects.get(form=migrated)
    assert history.version == 3 and history.schema == published and history.published_at is None
    assert ContentType.objects.get(pk=ct.pk).app_label == 'form_builder'
    print('Legacy upgrade check passed: user, organization, membership, grant, form, version and content type preserved.')


if __name__ == '__main__':
    main()
