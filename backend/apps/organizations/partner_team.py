"""Server-side partner hierarchy and delegation. Never trust UI grants or actor IDs."""
from rest_framework.exceptions import PermissionDenied
from .models import Partner, PartnerMember, PartnerOrganization, PartnerRole, Organization

MANAGEMENT = ("manage_users", "delegate_permissions", "manage_organizations")
DEFAULT_ROLES = (
    ("Implementation User", []),
    ("Team Manager", ["manage_users", "delegate_permissions"]),
)


def seed_roles(partner):
    for name, permissions in DEFAULT_ROLES:
        PartnerRole.objects.get_or_create(partner=partner, name=name, defaults={"permissions": permissions})


def valid_user(user):
    return bool(user and user.is_active and not user.is_del and not
                (user.is_platform_admin or user.is_superuser or user.is_staff))


def active_team_partner(user):
    if not valid_user(user):
        return None
    membership = PartnerMember.objects.filter(user=user, is_del=False,
        partner__is_del=False, partner__status=Partner.Status.ACTIVE,
        role__is_del=False).select_related("partner__user").first()
    if not membership or not valid_user(membership.partner.user):
        return None
    graph = TeamGraph(membership.partner)
    return membership.partner if graph.active(str(user.pk)) else None


def intersect_grants(requested, ceiling, can_delegate):
    result = []
    upper = {g["organizationId"]: g for g in ceiling if g["delegateClient"]}
    for grant in requested:
        allowed = upper.get(grant["organizationId"])
        if not allowed:
            continue
        engines = []
        delegate = bool(can_delegate and grant["delegateClient"])
        by_engine = {e["engine"]: e for e in allowed["engines"]}
        for item in grant["engines"]:
            parent = by_engine.get(item["engine"])
            if not parent:
                continue
            actions = sorted(set(item["actions"]) & set(parent["delegableActions"]))
            if "view" not in actions:
                continue
            delegable = sorted(set(item["delegableActions"]) & set(actions)) if delegate else []
            engines.append({"engine": item["engine"], "actions": actions,
                            "delegableActions": delegable if "view" in delegable else []})
        result.append({"organizationId": grant["organizationId"], "delegateClient": delegate, "engines": engines})
    return result


class TeamGraph:
    def __init__(self, partner):
        self.partner = partner
        self.root = str(partner.user_id)
        self.members = {str(m.user_id): m for m in PartnerMember.objects.filter(
            partner=partner, is_del=False).select_related("user", "role")}
        self._effective = {}
        self._root_grants = None

    def active(self, user_id):
        seen = set()
        while user_id != self.root:
            m = self.members.get(user_id)
            if (not m or user_id in seen or not valid_user(m.user) or
                    m.role.is_del or m.role.partner_id != self.partner.pk):
                return False
            seen.add(user_id)
            user_id = str(m.manager_id)
        return valid_user(self.partner.user)

    def descendants(self, user_id):
        found = {user_id}
        changed = True
        while changed:
            new = {uid for uid, m in self.members.items() if str(m.manager_id) in found}
            changed = not new.issubset(found)
            found.update(new)
        return found - {user_id}

    def root_grants(self):
        if self._root_grants is None:
            # Local import avoids a circular import with engine authorization.
            from apps.access_management.services import independent_engine_payload, PARTNER_ACTIONS
            engines = [{"engine": code, "actions": sorted(set(actions) & set(PARTNER_ACTIONS)),
                        "delegableActions": sorted(set(actions) & set(PARTNER_ACTIONS))}
                       for code, actions in independent_engine_payload(self.partner).items() if "view" in actions]
            self._root_grants = [{"organizationId": str(oid), "delegateClient": True, "engines": engines}
                for oid in PartnerOrganization.objects.filter(partner=self.partner, is_del=False,
                    organization__is_del=False, organization__status=Organization.Status.ACTIVE)
                .values_list("organization_id", flat=True)]
        return self._root_grants

    def effective(self, uid):
        if uid in self._effective:
            return self._effective[uid]
        if not self.active(uid):
            return [], []
        if uid == self.root:
            return list(MANAGEMENT), self.root_grants()
        # Build the ancestry iteratively so a deep hierarchy cannot exhaust the Python stack.
        chain = []
        while uid != self.root and uid not in self._effective:
            chain.append(uid)
            uid = str(self.members[uid].manager_id)
        caps, grants = self._effective.get(uid, (list(MANAGEMENT), self.root_grants()))
        for child in reversed(chain):
            m = self.members[child]
            if "delegate_permissions" not in caps:
                caps, grants = [], []
            else:
                caps = [p for p in MANAGEMENT if p in caps and p in m.role.permissions]
                grants = intersect_grants(m.grants, grants, "delegate_permissions" in caps)
            self._effective[child] = caps, grants
        return caps, grants

    def require(self, actor, *capabilities):
        if not set(capabilities).issubset(self.effective(actor)[0]):
            raise PermissionDenied("Partner management permission required.")

    def client_ids(self, actor):
        return [g["organizationId"] for g in self.effective(actor)[1]]

    def payload(self, actor):
        owner = actor == self.root
        caps, grants = self.effective(actor)
        visible = self.descendants(actor) if "manage_users" in caps else set()
        roles = PartnerRole.objects.filter(partner=self.partner, is_del=False).order_by("name")
        # Delegated managers may see role definitions to populate their assignable-role list.
        if not owner and "manage_users" not in caps:
            roles = roles.filter(pk=self.members[actor].role_id)
        return {
            "partnerId": str(self.partner.pk), "actorId": actor, "isOwner": owner,
            "actorDesignation": "Partner Owner" if owner else self.members[actor].designation,
            "capabilities": caps, "delegableCapabilities": caps if "delegate_permissions" in caps else [],
            "actorGrants": grants,
            "roles": [{"id": str(r.pk), "name": r.name, "permissions": r.permissions} for r in roles],
            "members": [
                {"id": uid, "fullName": m.user.full_name, "email": m.user.email,
                 "designation": m.designation, "roleId": str(m.role_id), "managerId": str(m.manager_id),
                 "status": "Active" if valid_user(m.user) else "Suspended", "grants": m.grants}
                for uid, m in self.members.items() if uid in visible
            ],
        }
