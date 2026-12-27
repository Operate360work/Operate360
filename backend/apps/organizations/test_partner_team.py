"""Partner-team API regression tests (run with config.test_settings)."""
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient
from apps.identity.models import User
from apps.organizations.models import Partner, PartnerOrganization, Organization
from apps.access_management.models import PartnerEngineAccess

PREFIX = "/api/v1/"
TEAM = PREFIX + "partner/team/"
CLIENTS = PREFIX + "partner/organizations/"
ENGINES = PREFIX + "partner/engines/"
FORMS = PREFIX + "partner/forms/"
PASSWORD = "Lighthouse-Team!538"


class PartnerTeamTests(TestCase):
    def setUp(self):
        cache.clear()
        self.partner, self.owner = self.make_partner("one")
        self.other_partner, self.other = self.make_partner("two")
        self.a = self.make_client(self.partner, "alpha")
        self.b = self.make_client(self.partner, "beta")
        self.c = self.make_client(self.other_partner, "gamma")
        self.admin, response = self.login(self.owner.email)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["partnerRole"], "partner-admin")
        self.manager = self.role("Manager", ["manage_users", "delegate_permissions", "manage_organizations"])
        self.worker = self.role("Worker", [])

    def make_partner(self, code):
        owner = User.objects.create_user(email=code+"@example.com", full_name="Partner Owner", password=PASSWORD)
        partner = Partner.objects.create(name=code, code=code, type="External", contact_person="Partner Owner",
                                         email=owner.email, user=owner, status="Active")
        PartnerEngineAccess.objects.create(partner=partner, engine="form_builder",
                                           permissions=["view", "create", "edit"])
        return partner, owner

    def make_client(self, partner, slug):
        org = Organization.objects.create(name=slug, workspace=slug)
        PartnerOrganization.objects.create(partner=partner, organization=org)
        return org

    def login(self, email):
        client = APIClient()
        response = client.post(PREFIX+"auth/partner/login/", {"email": email, "password": PASSWORD}, format="json")
        return client, response

    def role(self, name, permissions):
        response = self.admin.post(TEAM+"roles/", {"name":name,"permissions":permissions}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return next(r["id"] for r in response.data["roles"] if r["name"] == name)

    def grant(self, org, actions=("view",), delegation=()):
        return {"organizationId": str(org.pk), "delegateClient": bool(delegation), "engines": [
            {"engine":"form_builder","actions":list(actions),"delegableActions":list(delegation)}]}

    def member(self, email, role, manager=None, grants=(), status="Active"):
        return {"email":email, "fullName":"Team member", "designation":"Consultant",
                "roleId":role, "managerId":str(manager or self.owner.pk), "status":status,
                "grants":list(grants), "password":PASSWORD, "confirmPassword":PASSWORD}

    def create_member(self, client, payload):
        response = client.post(TEAM+"members/", payload, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return next(m["id"] for m in response.data["members"] if m["email"] == payload["email"])

    def select(self, client, org):
        return client.post(CLIENTS+"select/", {"organizationId":str(org.pk)}, format="json")

    def test_role_login_selection_and_engine_scope(self):
        payload = self.member("worker@example.com", self.worker, grants=[self.grant(self.a)])
        uid = self.create_member(self.admin, payload)
        member, login = self.login(payload["email"])
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.data["partnerRole"], "partner-user")
        self.assertEqual(login.data["partnerId"], str(self.partner.pk))
        self.assertEqual(login.data["user"]["id"], uid)
        self.assertEqual(member.get(TEAM+"workspace/").data["isOwner"], False)
        self.assertEqual([str(x["id"]) for x in member.get(CLIENTS).data], [str(self.a.pk)])
        self.assertEqual(member.get(ENGINES).data, {})
        self.assertEqual(self.select(member, self.b).status_code, 404)
        self.assertEqual(self.select(member, self.c).status_code, 404)
        self.assertEqual(self.select(member, self.a).status_code, 200)
        self.assertEqual(member.get(ENGINES).data, {"form_builder":["view"]})
        header = {"HTTP_X_UBOS_CLIENT":str(self.a.pk)}
        self.assertEqual(member.get(FORMS, **header).status_code, 200)
        self.assertEqual(member.get(FORMS).status_code, 403)
        self.assertEqual(member.post(FORMS, {}, format="json", **header).status_code, 403)
        self.assertEqual(member.post(TEAM+"roles/", {"name":"Bad","permissions":[]}, format="json").status_code, 403)
        self.assertEqual(member.post(TEAM+"members/", payload, format="json").status_code, 403)
        self.assertEqual(member.post(CLIENTS, {}, format="json").status_code, 403)
        self.assertEqual(member.patch(CLIENTS+str(self.a.pk)+"/", {"name":"Bad"}, format="json").status_code, 403)

    def test_hierarchy_and_revocation(self):
        manager_data = self.member("manager@example.com", self.manager,
            grants=[self.grant(self.a, ("view","create"), ("view",))])
        mid = self.create_member(self.admin, manager_data)
        manager, login = self.login(manager_data["email"])
        self.assertEqual(login.status_code, 200)
        forbidden = self.member("bad@example.com", self.worker, mid, [self.grant(self.a, ("view","create"))])
        self.assertEqual(manager.post(TEAM+"members/", forbidden, format="json").status_code, 400)
        forbidden["grants"] = [self.grant(self.b)]
        self.assertEqual(manager.post(TEAM+"members/", forbidden, format="json").status_code, 400)
        child_data = self.member("child@example.com", self.worker, mid, [self.grant(self.a)])
        child_id = self.create_member(manager, child_data)
        child, login = self.login(child_data["email"])
        self.assertEqual(login.status_code, 200)
        self.assertEqual(self.select(child, self.a).status_code, 200)
        self.assertEqual(child.get(FORMS, HTTP_X_UBOS_CLIENT=str(self.a.pk)).status_code, 200)
        self.assertEqual(manager.patch(TEAM+"members/"+str(self.owner.pk)+"/", manager_data, format="json").status_code, 403)
        cycle = dict(manager_data, managerId=child_id)
        self.assertEqual(self.admin.patch(TEAM+"members/"+mid+"/", cycle, format="json").status_code, 400)
        self.assertEqual(manager.patch(CLIENTS+str(self.a.pk)+"/", {"name":"Updated"}, format="json").status_code, 200)
        # Remove the parent's delegation without touching the child's stored grant.
        manager_data["grants"] = [self.grant(self.a, ("view","create"))]
        manager_data["password"] = manager_data["confirmPassword"] = ""
        self.assertEqual(self.admin.patch(TEAM+"members/"+mid+"/", manager_data, format="json").status_code, 200)
        self.assertEqual(child.get(FORMS, HTTP_X_UBOS_CLIENT=str(self.a.pk)).status_code, 403)
        self.assertIsNone(child.get(PREFIX+"auth/session/").data["organization"])
        manager_data["status"] = "Suspended"
        self.assertEqual(self.admin.patch(TEAM+"members/"+mid+"/", manager_data, format="json").status_code, 200)
        self.assertEqual(self.login(child_data["email"])[1].status_code, 401)
        self.assertFalse(child.get(PREFIX+"auth/session/").data["authenticated"])

    def test_foreign_partner_role_and_platform_revocation(self):
        other, _ = self.login(self.other.email)
        foreign = other.post(TEAM+"roles/", {"name":"Foreign","permissions":[]}, format="json").data["roles"][0]["id"]
        data = self.member("foreign@example.com", foreign, grants=[self.grant(self.a)])
        self.assertEqual(self.admin.post(TEAM+"members/", data, format="json").status_code, 404)
        data = self.member("worker@example.com", self.worker, grants=[self.grant(self.a)])
        uid = self.create_member(self.admin, data)
        self.assertEqual(other.patch(TEAM+"members/"+uid+"/", data, format="json").status_code, 403)
        member, _ = self.login(data["email"])
        self.assertEqual(self.select(member, self.a).status_code, 200)
        PartnerEngineAccess.objects.filter(partner=self.partner).update(is_del=True)
        self.assertEqual(member.get(ENGINES).data, {})
        self.assertEqual(member.get(FORMS, HTTP_X_UBOS_CLIENT=str(self.a.pk)).status_code, 403)
