# Mochi settings app: system/networks
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.
#
# The owner's view of the other networks: each network's state for the Status
# page, each Matrix domain's signing key, and the table of every handle with
# its holder.

def action_system_networks(a):
    """Each network's state: working, unavailable with the reason, or disabled."""
    if not require_admin(a):
        return
    a.json(mochi.server.networks())

def action_system_networks_key_replace(a):
    """Replace the Matrix signing key of one of the server's domains: other
    servers fetch the new one, and what the old one signed stays verifiable."""
    if not require_admin(a):
        return
    domain = a.input("domain", "")
    matrix = (mochi.server.networks().get("networks") or {}).get("matrix") or {}
    if not domain or domain not in [k.get("domain") for k in matrix.get("keys") or []]:
        a.error.label(404, "errors.domain_not_found")
        return
    # After the check, since the proof is spent either way.
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    a.json({"key": mochi.server.key.replace(domain)})

def action_system_handles_list(a):
    """A page of the handles on the server a search matches, with their
    holders, how many it matches, the server's domains and whether the core
    can give one to another user (mochi.handle.give is newer than the
    minimum core)."""
    if not require_admin(a):
        return
    limit = parse_int(a.input("limit"), 25)
    offset = parse_int(a.input("offset"), 0)
    # Bound to a sane window, as the users list is.
    if limit < 1 or limit > 100:
        limit = 25
    if offset < 0:
        offset = 0
    search = a.input("search") or ""
    a.json({
        "handles": mochi.handle.registry(search=search, limit=limit, offset=offset),
        "count": mochi.handle.count(search=search),
        "domains": mochi.handle.domains(),
        "give": hasattr(mochi.handle, "give"),
    })

def action_system_handles_release(a):
    """Release any handle: its accounts and the names under it go with it.
    Step-up gated, as the administrator's other destructive actions are."""
    if not require_admin(a):
        return
    name = a.input("name", "")
    if not name:
        a.error.label(400, "errors.handle_is_required")
        return
    domain = a.input("domain", "").strip()
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    # Checked before the step-up, which spends the proof: core aborts on a
    # name it does not hold, one released since the page was read too.
    if not handle_registered(name, domain):
        a.error.label(404, "errors.not_found")
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.handle.release(name, domain=domain)
    a.json({"released": True})

def handle_registered(name, domain):
    """Whether a handle, or a name under one, is reserved on a domain, for
    whoever holds it. Compared as core stores names."""
    name = name.strip().lower().replace("-", "_")
    domain = domain.strip().lower()
    for handle in mochi.handle.registry(search=name) or []:
        if handle.get("name") == name and handle.get("domain") == domain:
            return True
    return False

# The label each reason core gives for refusing a gift answers with.
HANDLE_GIVE_REFUSALS = {
    "unknown": "errors.user_not_found",
    "suspended": "errors.user_suspended",
    "inactive": "errors.user_inactive",
    "domain": "errors.domain_not_found",
    "invalid": "errors.handle_invalid",
    "blocked": "errors.handle_blocked",
    "protected": "errors.handle_protected",
    "taken": "errors.handle_taken",
    "parent": "errors.handle_parent",
}

def action_system_handles_give(a):
    """Give a handle on one of the server's domains to another user, named by
    username: they hold it as if they had reserved it."""
    if not require_admin(a):
        return
    if not hasattr(mochi.handle, "give"):
        return a.error.label(501, "errors.giving_unavailable")
    username = a.input("username", "").strip()
    name = a.input("name", "").strip()
    domain = a.input("domain", "").strip()
    if not username:
        return a.error.label(400, "errors.missing_username")
    if not name:
        return a.error.label(400, "errors.handle_is_required")
    if not domain:
        return a.error.label(400, "errors.missing_domain")
    given = mochi.handle.give(name, domain, username)
    if not given.get("given"):
        reason = given.get("reason", "")
        return a.error.label(404 if reason == "unknown" else 400, HANDLE_GIVE_REFUSALS.get(reason, "errors.handle_unavailable"))
    a.json(given)

def action_system_account_takedown(a):
    """Take a hosted Bluesky account down, or restore it: taken down, its
    repository is not served and the relays are told; the account and its
    records stay (phase 19)."""
    if not require_admin(a):
        return
    did = a.input("did", "")
    if not did:
        a.error.label(400, "errors.account_is_required")
        return
    down = str(a.input("down", "true")).lower() in ("true", "1", "on", "yes")
    mochi.server.account.takedown(did, down=down)
    a.json({"status": "takendown" if down else ""})
