from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from .models import Organization, OrganizationMembership, User


class OrganizationManagementTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='admin@example.com', full_name='Admin', password='test-password', is_platform_admin=True)
        self.owner = User.objects.create_user(email='owner@example.com', full_name='Owner', password='test-password')
        self.org = Organization.objects.create(name='Example', workspace='example')
        self.membership = OrganizationMembership.objects.create(organization=self.org, user=self.owner, role='Owner')
        self.client = APIClient()
        self.client.force_login(self.admin)
        session = self.client.session
        session['auth_scope'] = 'platform'
        session.save()
        self.url = reverse('admin-organization-detail', kwargs={'organization_id': self.org.pk})

    def test_edit(self):
        response = self.client.patch(self.url, {'name': 'New', 'workspace': 'new-workspace', 'owner': 'New Owner', 'email': 'new@example.com', 'status': 'Pending'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.org.refresh_from_db()
        self.owner.refresh_from_db()
        self.assertEqual(self.org.workspace, 'new-workspace')
        self.assertEqual(self.owner.email, 'new@example.com')
        self.assertEqual(self.owner.full_name, 'New Owner')

    def test_soft_delete(self):
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.org.refresh_from_db()
        self.assertTrue(self.org.is_del)
        self.assertTrue(OrganizationMembership.objects.filter(pk=self.membership.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.owner.pk).exists())
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.patch(self.url, {'name': 'Hidden'}, format='json').status_code, 404)
        self.assertNotIn(str(self.org.pk), [row['id'] for row in self.client.get(reverse('admin-organizations')).data])
        self.client.force_login(self.owner)
        session = self.client.session
        session['auth_scope'] = 'organization'
        session['organization_id'] = str(self.org.pk)
        session.save()
        self.assertEqual(self.client.get(reverse('workspace-dashboard')).status_code, 403)

    def test_business_user_cannot_delete(self):
        self.client.force_login(self.owner)
        self.assertEqual(self.client.delete(self.url).status_code, 403)
        self.org.refresh_from_db()
        self.assertFalse(self.org.is_del)


class PortalLoginTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="Test", workspace="test")
        self.client = APIClient(enforce_csrf_checks=True)
        for role in ("Owner", "Admin", "Manager", "Employee"):
            user = User.objects.create_user(email=f"{role.lower()}@example.com", full_name=role, password="test-password")
            OrganizationMembership.objects.create(user=user, organization=self.org, role=role)
        User.objects.create_user(email="platform@example.com", full_name="Platform", password="test-password", is_platform_admin=True)

    def sign_in(self, portal, role, workspace="test"):
        self.client.get(reverse("csrf"))
        data = {"email": f"{role.lower()}@example.com", "password": "test-password"}
        if portal != "admin-login":
            data["workspace"] = workspace
        return self.client.post(reverse(portal), data, format="json", HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)

    def test_platform(self):
        self.assertEqual(self.sign_in("admin-login", "Platform").status_code, 200)
        self.assertEqual(self.client.get(reverse("admin-organizations")).status_code, 200)
        self.assertEqual(self.client.get(reverse("user-dashboard")).status_code, 403)

    def test_organization(self):
        self.assertEqual(self.sign_in("organization-login", "Owner").status_code, 200)
        self.assertEqual(self.client.get(reverse("workspace-dashboard")).status_code, 200)
        self.assertEqual(self.client.get(reverse("user-dashboard")).status_code, 403)

    def test_employee(self):
        self.assertEqual(self.sign_in("user-login", "Employee").status_code, 200)
        self.assertEqual(self.client.get(reverse("current-session")).data["organization"]["role"], "Employee")
        self.assertEqual(self.client.get(reverse("user-dashboard")).data["workspace"], "test")
        self.assertEqual(self.client.get(reverse("workspace-dashboard")).status_code, 403)
        self.assertEqual(self.client.get(reverse("admin-organizations")).status_code, 403)
        self.org.status = Organization.Status.SUSPENDED
        self.org.save()
        self.assertEqual(self.client.get(reverse("user-dashboard")).status_code, 403)

    def test_wrong_portals_and_workspace(self):
        self.assertEqual(self.sign_in("admin-login", "Employee").status_code, 401)
        self.assertEqual(self.sign_in("organization-login", "Manager").status_code, 403)
        self.assertEqual(self.sign_in("user-login", "Owner").status_code, 403)
        self.assertEqual(self.sign_in("user-login", "Employee", "other").status_code, 401)


class AdminUserManagementTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='crud-admin@example.com', full_name='Admin', password='StrongTest!456', is_platform_admin=True)
        self.org = Organization.objects.create(name='CRUD Org', workspace='crud-org', status=Organization.Status.ACTIVE)
        self.client = APIClient()
        self.client.force_login(self.admin)
        session = self.client.session
        session['auth_scope'] = 'platform'
        session.save()
        self.url = reverse('admin-users')
        self.data = {'full_name': 'Partner', 'email': 'partner@example.com', 'password': 'StrongTest!789', 'organization_id': str(self.org.pk), 'role': 'Employee', 'is_active': True}

    def test_create_update_delete(self):
        response = self.client.post(self.url, self.data, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get(email=self.data['email'])
        self.assertTrue(user.check_password(self.data['password']))
        detail = reverse('admin-user-detail', kwargs={'user_id': user.pk})
        self.assertEqual(self.client.patch(detail, {'full_name': 'Updated'}, format='json').status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.full_name, 'Updated')
        self.assertEqual(self.client.delete(detail).status_code, 204)
        user.refresh_from_db()
        self.assertTrue(user.is_del)
        self.assertFalse(user.is_active)
        self.assertTrue(user.memberships.exists())
        self.assertEqual(self.client.get(detail).status_code, 404)

    def test_non_admin_denied(self):
        user = User.objects.create_user(email='ordinary@example.com', full_name='Ordinary', password='StrongTest!789')
        self.client.force_login(user)
        self.assertEqual(self.client.get(self.url).status_code, 403)
