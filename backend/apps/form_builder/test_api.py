from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership
from apps.access_management.models import UserEngineAccess
from .models import BuilderForm, FormVersion
from .test_schema import schema


class FormBuilderAPITests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org', workspace='org')
        self.other_org = Organization.objects.create(name='Other', workspace='other')
        self.user = User.objects.create_user(email='partner@example.com', full_name='Partner', password='StrongTest!789')
        self.member = OrganizationMembership.objects.create(organization=self.org, user=self.user)
        self.grant = UserEngineAccess.objects.create(membership=self.member, engine='form_builder', permissions=['view','create','edit','delete','export','publish'])
        self.client = APIClient(); self.login(self.client, self.user, self.org)
        self.list_url = reverse('builder-forms')
        self.form = BuilderForm.objects.create(membership=self.member, schema=schema())

    def login(self, client, user, org, scope='partner'):
        client.force_login(user)
        session = client.session; session['auth_scope'] = scope; session['organization_id'] = str(org.pk); session.save()

    def url(self, name='detail', form=None, **kwargs):
        return reverse('builder-form-'+name, kwargs={'form_id': (form or self.form).pk, **kwargs})

    def post(self, action, form=None):
        return self.client.post(self.url(action, form), {}, format='json')

    def permissions(self, *permissions):
        self.grant.permissions = list(permissions); self.grant.save(update_fields=['permissions'])

    def test_full_lifecycle_and_version_snapshots(self):
        first = self.post('publish'); self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['version'], 1); self.assertTrue(first.data['isPublished'])
        self.assertEqual(self.post('publish').data['version'], 1)
        changed = schema(); changed['metadata']['name'] = 'Edited'
        response = self.client.patch(self.url(), {'schema': changed}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['lifecycleStatus'], 'published_with_changes')
        self.assertTrue(response.data['isPublished'])
        self.assertEqual(self.post('publish').data['version'], 2)
        versions = self.client.get(self.url('versions')).data
        self.assertEqual([v['version'] for v in versions], [2,1])
        self.assertEqual(self.client.get(self.url('version-detail', version=1)).data['schema'], schema())
        self.assertEqual(self.client.get(self.url('version-detail', version=2)).data['schema'], changed)
        self.assertEqual(self.post('unpublish').data['lifecycleStatus'], 'unpublished')
        self.assertEqual(self.post('unpublish').data['version'], 2)
        self.assertEqual(self.post('archive').data['lifecycleStatus'], 'archived')
        self.assertEqual(self.client.patch(self.url(), {'schema': changed}, format='json').status_code, 400)
        self.assertEqual(self.post('publish').status_code, 400)
        self.assertEqual(self.post('restore').data['lifecycleStatus'], 'unpublished')
        self.assertEqual(self.post('publish').data['version'], 3)
        self.assertEqual(FormVersion.objects.filter(form=self.form).count(), 3)

    def test_stale_draft_does_not_overwrite_newer_editor(self):
        first = self.client.get(self.url()).data
        a = schema(); a['metadata']['name'] = 'Editor A'
        b = schema(); b['metadata']['name'] = 'Editor B'
        result = self.client.patch(self.url(), {'schema': a, 'expectedUpdatedAt': first['updatedAt']}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        stale = self.client.patch(self.url(), {'schema': b, 'expectedUpdatedAt': first['updatedAt']}, format='json')
        self.assertEqual(stale.status_code, 409, stale.data)
        self.form.refresh_from_db()
        self.assertEqual(self.form.schema['metadata']['name'], 'Editor A')
        retry = self.client.patch(self.url(), {'schema': b, 'expectedUpdatedAt': result.data['updatedAt']}, format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.form.refresh_from_db()
        self.assertEqual(self.form.schema['metadata']['name'], 'Editor B')

    def test_permission_matrix(self):
        self.permissions('view')
        self.assertEqual(self.client.get(self.list_url).status_code, 200)
        self.assertEqual(self.client.get(self.url('versions')).status_code, 200)
        self.assertEqual(self.client.post(self.list_url, {'schema': schema()}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(self.url(), {'schema': schema()}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(self.url()).status_code, 403)
        for action in ('publish','unpublish','archive','restore'):
            self.assertEqual(self.post(action).status_code, 403)
        self.permissions('create','edit','delete','publish')
        self.assertEqual(self.client.get(self.list_url).status_code, 403)
        self.assertEqual(self.post('publish').status_code, 403)
        self.assertEqual(FormVersion.objects.count(), 0)

    def test_isolation_same_org_and_other_org(self):
        for index, org in enumerate([self.org, self.other_org]):
            user = User.objects.create_user(email=f'other{index}@example.com', full_name='Other', password='StrongTest!789')
            member = OrganizationMembership.objects.create(organization=org, user=user)
            UserEngineAccess.objects.create(membership=member, engine='form_builder', permissions=self.grant.permissions)
            self.login(self.client, user, org)
            self.assertEqual(self.client.get(self.list_url).data, [])
            for name in ('detail','versions'):
                self.assertEqual(self.client.get(self.url(name)).status_code, 404)
            self.assertEqual(self.client.get(self.url('version-detail',version=1)).status_code, 404)
            self.assertEqual(self.client.patch(self.url(), {'schema': schema()}, format='json').status_code, 404)
            self.assertEqual(self.post('publish').status_code, 404)
            self.assertEqual(self.client.delete(self.url()).status_code, 404)

    def test_revocation_and_inactive_membership(self):
        self.grant.is_del = True; self.grant.save(update_fields=['is_del'])
        self.assertEqual(self.client.get(self.list_url).status_code, 403)
        self.grant.is_del = False; self.grant.save(update_fields=['is_del'])
        self.member.is_active = False; self.member.save(update_fields=['is_active'])
        self.assertEqual(self.client.get(self.list_url).status_code, 403)

    def test_suspended_org_wrong_scope_anonymous(self):
        self.org.status = Organization.Status.SUSPENDED; self.org.save()
        self.assertEqual(self.client.get(self.list_url).status_code, 403)
        self.org.status = Organization.Status.ACTIVE; self.org.save()
        self.login(self.client, self.user, self.org, 'organization')
        self.assertEqual(self.client.get(self.list_url).status_code, 403)
        self.assertEqual(APIClient().get(self.list_url).status_code, 403)

    def test_bad_schema_and_failed_publish_do_not_write(self):
        doc = schema(); doc['nodes'][0]['type'] = 'unsupported'
        self.assertEqual(self.client.post(self.list_url, {'schema':doc}, format='json').status_code, 400)
        self.assertEqual(BuilderForm.objects.count(), 1)
        doc = schema(); doc['nodes'][0].update(type='calculated', config={'expression':None}, defaultValue=None)
        self.assertEqual(self.client.patch(self.url(), {'schema':doc}, format='json').status_code, 200)
        response = self.post('publish'); self.assertEqual(response.status_code, 400, response.data)
        self.form.refresh_from_db(); self.assertEqual(self.form.version, 0); self.assertFalse(self.form.is_published)
        self.assertFalse(FormVersion.objects.exists())

    def test_duplicate_published_code_and_soft_delete(self):
        self.assertEqual(self.post('publish').status_code, 200)
        other = BuilderForm.objects.create(membership=self.member, schema=schema(' EMPLOYEE_FORM '))
        self.assertEqual(self.post('publish',other).status_code, 400)
        self.assertEqual(self.client.delete(self.url()).status_code, 204)
        self.form.refresh_from_db(); self.assertTrue(self.form.is_del); self.assertFalse(self.form.is_published)
        self.assertEqual(FormVersion.objects.filter(form=self.form).count(), 1)
        self.assertEqual(self.client.get(self.url('versions')).status_code, 404)
        self.assertEqual(self.post('publish',other).status_code, 200)

    def test_csrf_required(self):
        client=APIClient(enforce_csrf_checks=True); self.login(client,self.user,self.org)
        self.assertEqual(client.post(self.list_url, {'schema':schema()}, format='json').status_code,403)
        client.get(reverse('csrf'))
        token=client.cookies['csrftoken'].value
        self.assertEqual(client.post(self.list_url, {'schema':schema()}, format='json',HTTP_X_CSRFTOKEN=token).status_code,201)

    def test_admin_grants_and_revokes(self):
        admin = User.objects.create_user(email='admin@example.com', full_name='Admin', password='StrongTest!789', is_platform_admin=True)
        client=APIClient(); self.login(client,admin,self.org,'platform')
        url=reverse('admin-engine-access',kwargs={'user_id':self.user.pk,'organization_id':self.org.pk})
        self.assertEqual(client.put(url, {'form_builder':['view']},format='json').status_code,200)
        self.assertEqual(self.client.get(self.list_url).status_code,200)
        self.assertEqual(self.post('publish').status_code,403)
        self.assertEqual(client.put(url,{},format='json').status_code,200)
        self.assertEqual(self.client.get(self.list_url).status_code,403)
        self.assertEqual(self.client.put(url,{'form_builder':['view','publish']},format='json').status_code,403)
