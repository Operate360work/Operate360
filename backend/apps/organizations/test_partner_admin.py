from django.test import TestCase
from django.core.cache import cache
from rest_framework.test import APIClient
from apps.identity.models import User
from apps.organizations.models import Organization, OrganizationMembership, Partner, PartnerOrganization
from apps.access_management.models import PartnerEngineAccess
from apps.form_builder.models import BuilderForm
from apps.form_builder.test_schema import schema
from apps.data_model_engine.models import DataModel


class PartnerAdminTests(TestCase):
    password = "Test-Lighthouse!583"
    base = "/api/v1/admin/partners/"
    clients_url = "/api/v1/partner/organizations/"
    forms_url = "/api/v1/partner/forms/"

    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_superuser(email="root@example.com", full_name="Root", password=self.password)
        self.admin_client = APIClient()
        self.admin_client.force_login(self.admin)
        session = self.admin_client.session
        session["auth_scope"] = "platform"
        session.save()

    def register(self, email="person@example.com", code="partner-one"):
        before = Organization.objects.count()
        response = self.admin_client.post(self.base, {
            "name": "Partner One", "code": code, "type": "External", "contactPerson": "Contact",
            "email": email, "phone": "",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(Organization.objects.count(), before)
        return self.base + response.data["id"] + "/"

    def account(self, url):
        response = self.admin_client.post(url + "account/", {
            "password": self.password, "confirmPassword": self.password,
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        p = Partner.objects.get(pk=response.data["id"])
        self.assertFalse(OrganizationMembership.objects.filter(user=p.user).exists())
        return p

    def login_partner(self, email="person@example.com"):
        client = APIClient()
        response = client.post("/api/v1/auth/partner/login/", {
            "email": email, "password": self.password,
        }, format="json")
        return client, response

    def create_client(self, client, suffix):
        r = client.post(self.clients_url, {
            "organizationName": "Client "+suffix, "workspace": "customer-"+suffix, "fullName": "Client Owner",
            "email": "owner-"+suffix+"@example.com", "password": self.password, "confirmPassword": self.password,
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def select(self, client, org_id):
        r = client.post(self.clients_url+"select/", {"organizationId": org_id}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return {"HTTP_X_UBOS_CLIENT": str(org_id)}

    def test_independent_registration_login_lifecycle(self):
        url = self.register()
        self.assertEqual(Organization.objects.count(), 0)
        self.assertEqual(self.admin_client.post(url+"account/", {
            "password": self.password, "confirmPassword": "mismatch",
        }, format="json").status_code, 400)
        p = self.account(url)
        self.assertEqual(Organization.objects.count(), 0)
        self.assertTrue(p.user.check_password(self.password))
        self.assertFalse(p.user.is_platform_admin)
        client, login = self.login_partner()
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(login.data["partnerId"], str(p.pk))
        self.assertIsNone(login.data["organization"])
        self.assertEqual(client.get(self.clients_url).data, [])
        self.assertEqual(client.get(self.base).status_code, 403)
        self.assertEqual(client.get(self.forms_url).status_code, 403)
        self.assertEqual(self.admin_client.post(url+"archive/").status_code, 200)
        self.assertEqual(self.login_partner()[1].status_code, 401)
        self.assertFalse(client.get("/api/v1/auth/session/").data["authenticated"])
        self.assertEqual(self.admin_client.post(url+"restore/").data["status"], "Pending")
        self.assertTrue(self.admin_client.patch(url,{"status":"Active"},format="json").data["accountActive"])
        self.assertEqual(self.login_partner()[1].status_code,200)

    def test_client_isolation_and_engine_permissions(self):
        url = self.register()
        p = self.account(url)
        access_url = url+"engine-access/"
        r = self.admin_client.put(access_url, {
            "form_builder":["create","archive"], "data_model_designer":["archive"]
        }, format="json")
        self.assertEqual(r.status_code,200,r.data)
        self.assertEqual(set(r.data["form_builder"]),{"view","create","archive"})
        self.assertEqual(PartnerEngineAccess.objects.filter(partner=p,is_del=False).count(),2)
        self.assertEqual(self.admin_client.put(access_url,{"application_builder":["create"]},format="json").status_code,400)
        client, login = self.login_partner()
        self.assertEqual(login.status_code,200,login.data)
        self.assertEqual(set(client.get("/api/v1/partner/engines/").data),{"form_builder","data_model_designer"})
        first = self.create_client(client,"first")
        second = self.create_client(client,"second")
        self.assertEqual(PartnerOrganization.objects.filter(partner=p).count(),2)
        self.assertFalse(OrganizationMembership.objects.filter(user=p.user).exists())
        self.assertEqual(len(client.get(self.clients_url).data),2)
        header = self.select(client,first)
        self.assertEqual(client.get(self.forms_url).status_code,403)
        r=client.post(self.forms_url,{"schema":schema()},format="json",**header)
        self.assertEqual(r.status_code,201,r.data)
        f=BuilderForm.objects.get(pk=r.data["id"])
        self.assertIsNone(f.membership_id)
        self.assertEqual(str(f.partner_client.organization_id),str(first))
        form_url=self.forms_url+str(f.pk)+"/"
        self.assertEqual(client.post(form_url+"archive/",**header).status_code,200)
        self.assertEqual(client.post(form_url+"restore/",**header).status_code,200)
        self.assertEqual(client.post(form_url+"publish/",**header).status_code,403)
        self.assertEqual(client.delete(form_url,**header).status_code,403)
        self.assertEqual(client.patch(form_url,{"schema":schema()},format="json",**header).status_code,403)
        model=DataModel.objects.create(organization_id=first,created_by=p.user,key="test",schema={"key":"test","relationships":[]})
        model_url=f"/api/v1/partner/data-models/{model.pk}/"
        self.assertEqual(client.post(model_url+"archive/",**header).status_code,200)
        self.assertEqual(client.post(model_url+"restore/",**header).status_code,200)
        self.assertEqual(client.delete(model_url,**header).status_code,403)
        other_header=self.select(client,second)
        self.assertEqual(client.get(self.forms_url,**header).status_code,403) # stale tab fails closed
        self.assertEqual(client.get(self.forms_url,**other_header).data,[])
        self.assertEqual(client.get(form_url,**other_header).status_code,404)
        self.assertEqual(client.get(model_url,**other_header).status_code,404)
        self.assertEqual(self.admin_client.put(access_url,{"form_builder":["delete","publish"]},format="json").status_code,200)
        self.assertEqual(client.get("/api/v1/partner/data-models/",**other_header).status_code,403)

    def test_other_partner_cannot_manage_or_select_customer(self):
        self.account(self.register())
        client,_ = self.login_partner()
        first = self.create_client(client,"first")
        self.account(self.register("another@example.com","partner-two"))
        other,_ = self.login_partner("another@example.com")
        self.assertEqual(other.get(self.clients_url).data,[])
        self.assertEqual(other.get(self.clients_url+str(first)+"/").status_code,404)
        self.assertEqual(other.patch(self.clients_url+str(first)+"/",{"name":"Wrong"},format="json").status_code,404)
        self.assertEqual(other.post(self.clients_url+"select/",{"organizationId":first},format="json").status_code,404)
        self.assertEqual(client.patch(self.clients_url+str(first)+"/",{"email":"wrong@example.com"},format="json").status_code,400)
        # Owner signs in separately as client; partner status does not alter owner credentials.
        owner=APIClient()
        r=owner.post("/api/v1/auth/organization/login/",{
            "workspace":"customer-first","email":"owner-first@example.com","password":self.password
        },format="json")
        self.assertEqual(r.status_code,200,r.data)
        self.assertEqual(r.data["scope"],"organization")
        self.assertEqual(owner.get(self.clients_url).status_code,403)

    def test_platform_users(self):
        endpoint="/api/v1/admin/platform-users/"
        r=self.admin_client.post(endpoint,{"name":"New Admin","email":"admin2@example.com","active":True,
            "password":self.password,"confirmPassword":self.password},format="json")
        self.assertEqual(r.status_code,201,r.data)
        user=User.objects.get(email="admin2@example.com")
        self.assertTrue(user.is_platform_admin)
        self.assertFalse(user.is_superuser)
        other=APIClient()
        other.force_login(user)
        session=other.session;session["auth_scope"]="platform";session.save()
        self.assertEqual(other.post(endpoint,{},format="json").status_code,403)
        self.assertEqual(self.admin_client.patch(endpoint+str(self.admin.pk)+"/",{"active":False},format="json").status_code,403)
        self.assertEqual(self.admin_client.patch(endpoint+str(user.pk)+"/",{"active":False},format="json").status_code,200)
