# Mochi settings app: Networks
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.
#
# The Networks page: the user's handles and the accounts on them, hosted on
# this server or linked on another. Thin wrappers around mochi.handle.* and
# mochi.account.*; core keeps the rules and the credentials.

# The provider types an account on another network has, hosted or linked.
NETWORK_TYPES = ["fediverse", "bluesky", "matrix", "xmpp", "mastodon", "lemmy"]

def network_account(account):
    """Whether a connected account is one on another network"""
    return account.get("type") in NETWORK_TYPES

def networks_linkable():
    """The providers an existing account on another network is linked through"""
    return [p for p in (mochi.account.providers() or []) if p.get("type") in NETWORK_TYPES and p.get("link")]

def networks_offered(networks, linkable):
    """Whether the server offers networks: it hosts accounts on one, or an
    existing account may be linked through a provider"""
    return len(networks) > 0 or len(linkable) > 0

def action_networks_offered(a):
    """Whether the server offers networks, as the page's data answers it, for
    the sidebar every settings page shows, without building the page"""
    a.json({"offered": networks_offered(mochi.account.networks() or [], networks_linkable())})

def action_networks_data(a):
    """Everything the page shows: whether the server offers networks, the
    networks it hosts accounts on, the domains the user may reserve on, their
    handles, their accounts on the networks and the providers an existing
    account is linked through."""
    networks = mochi.account.networks() or []
    linkable = networks_linkable()
    a.json({
        "offered": networks_offered(networks, linkable),
        "networks": networks,
        "domains": mochi.handle.domains() if networks else [],
        "handles": mochi.handle.list() if networks else {"handles": [], "limit": 0, "counted": 0, "unlimited": False},
        "accounts": [account for account in (mochi.account.list() or []) if network_account(account)],
        "providers": linkable,
        "name": a.user.identity.name,
        # What the user has blocked and muted on other networks (phase 16).
        "blocks": moderation_people(mochi.account.block.list() or []) if networks else [],
        "mutes": moderation_people(mochi.account.mute.list() or []) if networks else [],
        # The feeds a hosted account's home feed is chosen from (decision 42).
        "feeds": networks_feeds() if networks else [],
    })

def networks_feeds():
    """The user's feeds, as the feeds app lists them: none when it is not
    installed."""
    return [{"id": f["id"], "name": f["name"], "privacy": f["privacy"]} for f in (mochi.service.call("feeds", "list") or [])]

def action_networks_handle_available(a):
    """Whether a name may be reserved, with the reason when not"""
    name = a.input("name")
    if not name:
        return a.error.label(400, "errors.handle_is_required")
    a.json(mochi.handle.available(name, domain=a.input("domain", "")))

def action_networks_handle_reserve(a):
    """Reserve a handle, or a name under one"""
    name = a.input("name")
    if not name:
        return a.error.label(400, "errors.handle_is_required")
    domain = a.input("domain", "")
    # Core refuses an unavailable name by aborting; answer the reason as a
    # clean 400 the page can show.
    check = mochi.handle.available(name, domain=domain)
    if not check.get("available"):
        return a.error.label(400, "errors.handle_unavailable", reason=check.get("reason", ""))
    a.json(mochi.handle.reserve(name, domain=domain))

def handle_held(name, domain):
    """Whether the user holds the handle, or the name under one, that a
    release names: core aborts on one it does not know. Compared as core
    stores names, on the domain named: there is no default one."""
    name = name.strip().lower().replace("-", "_")
    domain = domain.strip().lower()
    for handle in (mochi.handle.list() or {}).get("handles") or []:
        if handle.get("name") == name and handle.get("domain") == domain:
            return True
    return False

def action_networks_handle_release(a):
    """Release a handle with the names under it and the accounts on each.
    Step-up gated: the accounts go with everything they published and their
    followers, which signing in again does not bring back."""
    name = a.input("name")
    if not name:
        return a.error.label(400, "errors.handle_is_required")
    domain = a.input("domain", "").strip()
    if not domain:
        return a.error.label(400, "errors.missing_domain")
    # Checked before the step-up, which spends the proof.
    if not handle_held(name, domain):
        return a.error.label(404, "errors.not_found")
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        return a.error.label(400, "errors.reauthentication_required")
    a.json({"released": mochi.handle.release(name, domain=domain)})

def action_networks_account_create(a):
    """Switch a network on for a handle: create the hosted account"""
    network = a.input("network")
    handle = a.input("handle")
    if not network:
        return a.error.label(400, "errors.network_is_required")
    if not handle:
        return a.error.label(400, "errors.handle_is_required")
    if network not in (mochi.account.networks() or []):
        return a.error.label(400, "errors.invalid_type")
    fields = {"handle": handle}
    domain = a.input("domain")
    if domain:
        fields["domain"] = domain
    # A Bluesky account that waits for one moving here from another server.
    if network == "bluesky" and a.input("arriving") == "true":
        fields["arriving"] = "true"
    made = mochi.account.add(network, **fields)
    # The account as the list shows it, over what adding it answered: the
    # sign-in dialog opened straight after names its server from the domain,
    # which the add's own answer does not carry.
    answer = dict(made or {})
    answer.update(mochi.account.get(answer.get("id", "")) or {})
    a.json(answer)

def action_networks_account_link(a):
    """Link an existing account: a form provider signs in and answers the
    account; an OAuth provider answers the URL the browser visits"""
    type = a.input("type")
    if not type:
        return a.error.label(400, "errors.type_is_required")
    provider = None
    for p in mochi.account.providers() or []:
        if p.get("type") == type and p.get("link"):
            provider = p
            break
    if not provider:
        return a.error.label(400, "errors.invalid_type")
    fields = {}
    for field in provider["link"].get("fields") or []:
        name = field.get("name")
        value = a.input(name)
        if value:
            if len(value) > 4096:
                return a.error.label(400, "errors.value_too_long", maximum=4096)
            fields[name] = value
        elif field.get("required"):
            return a.error.label(400, "errors.field_required", field=field.get("label") or name)
    if provider["link"].get("flow") == "oauth":
        # The consent returns the browser to the page that began it, which
        # names itself: the app's path is a binding, not a constant.
        target = a.input("target", "")
        # A native app's consent returns to the app by its scheme, and the
        # link is landed at the exchange against its PKCE challenge, so its
        # target, which core still asks for, is never visited.
        scheme = a.input("scheme")
        challenge = a.input("challenge")
        if scheme or challenge:
            fields["scheme"] = scheme or ""
            fields["challenge"] = challenge or ""
            target = target or "/"
        if not target:
            return a.error.label(400, "errors.field_required", field="target")
        fields["target"] = target
    a.json(mochi.account.link(type, **fields))

def networks_account(a):
    """The account an action names, when it is one on a network"""
    id = a.input("id")
    if not id:
        a.error.label(400, "errors.id_is_required")
        return None
    account = mochi.account.get(id)
    if not account or not network_account(account):
        a.error.label(404, "errors.account_not_found")
        return None
    return account

def action_networks_account_remove(a):
    """Remove an account: a hosted one with everything it published, a linked
    one leaving what it published on its server. Removing a hosted account is
    step-up gated: what it published and its followers do not come back."""
    account = networks_account(a)
    if not account:
        return
    if account.get("hosted") and not mochi.user.session.reauthenticate(a.input("token", "")):
        return a.error.label(400, "errors.reauthentication_required")
    a.json({"removed": account_remove(account["id"])})

def action_networks_account_update(a):
    """Rename an account - the name its profile shows - switch whether it is
    shown on the user's profile page, mark a hosted account as automated:
    fed by sources rather than the person, which the fediverse shows as such,
    or move a restored Bluesky or fediverse account here onto a handle"""
    account = networks_account(a)
    if not account:
        return
    label = a.input("label")
    profile = a.input("profile")
    automated = a.input("automated")
    labelers = a.input("labelers")
    handle = a.input("handle")
    if label == None and profile == None and automated == None and labelers == None and handle == None:
        return a.error.label(400, "errors.nothing_to_update")
    fields = {}
    if handle != None:
        # Core takes a handle only for a restored Bluesky or fediverse
        # account not yet moved here: it moves the account onto that handle,
        # one of the user's own or a free one it reserves, and refuses it
        # otherwise.
        handle = handle.strip()
        if not handle:
            return a.error.label(400, "errors.handle_is_required")
        if len(handle) > 100:
            return a.error.label(400, "errors.value_too_long", maximum=100)
        # The domain the user was shown the move onto, or the one they chose
        # where core names none: core refuses the move if the account would
        # now go elsewhere.
        domain = (a.input("domain") or "").strip()
        if len(domain) > 253:
            return a.error.label(400, "errors.value_too_long", maximum=253)
        if domain:
            fields["domain"] = domain
        fields["handle"] = handle
    if label != None:
        label = label.strip()
        if len(label) > 100:
            return a.error.label(400, "errors.value_too_long", maximum=100)
        fields["label"] = label
    if profile != None:
        fields["profile"] = str(profile).lower() in ("true", "1", "on", "yes")
    if automated != None:
        if not account.get("hosted"):
            return a.error.label(400, "errors.account_not_hosted")
        fields["automated"] = str(automated).lower() in ("true", "1", "on", "yes")
    if labelers != None:
        # The labellers a hosted Bluesky account reads, by identifier, beside
        # the server's (phase 19); the list replaces the last.
        if not account.get("hosted") or account.get("type") != "bluesky":
            return a.error.label(400, "errors.account_not_hosted")
        raw = json.decode(labelers or "[]", None)
        if type(raw) != "list" or len(raw) > 20:
            return a.error.label(400, "errors.invalid_labelers")
        fields["labelers"] = [str(value).strip() for value in raw if str(value).strip()]
    mochi.account.update(account["id"], **fields)
    a.json(mochi.account.get(account["id"]))

def action_networks_account_aliases(a):
    """Set a hosted fediverse account's aliases: the person's accounts
    elsewhere, by handle, that may move to this one (phase 17). Each must
    be found on its network; the list replaces the last."""
    account = networks_account(a)
    if not account:
        return
    if not account.get("hosted") or account.get("type") != "fediverse":
        return a.error.label(400, "errors.account_not_hosted")
    raw = json.decode(a.input("aliases") or "[]", None)
    if type(raw) != "list" or len(raw) > 20:
        return a.error.label(400, "errors.invalid_aliases")
    aliases = []
    for value in raw:
        address = str(value).strip()
        if not address:
            continue
        if len(address) > 500 or not mochi.account.resolve(address):
            return a.error.label(400, "errors.alias_not_resolved", address=address)
        aliases.append(address)
    mochi.account.update(account["id"], aliases=aliases)
    a.json(mochi.account.get(account["id"]))

def action_networks_account_move(a):
    """Move a hosted fediverse account to an account elsewhere, which must
    already name this one among its own identities; the followers' servers
    are sent a Move and follow the new account instead (phase 17)."""
    account = networks_account(a)
    if not account:
        return
    if not account.get("hosted") or account.get("type") != "fediverse":
        return a.error.label(400, "errors.account_not_hosted")
    address = (a.input("address") or "").strip()
    if not address:
        return a.error.label(400, "errors.handle_is_required")
    found = mochi.account.resolve(address)
    if not found or found.get("network") != "fediverse" or not found.get("id"):
        return a.error.label(400, "errors.alias_not_resolved", address=address)
    if account.get("url") not in (found.get("aliases") or []):
        return a.error.label(400, "errors.move_not_named", address=found.get("address") or address)
    # Step-up gated, after the checks: the followers are moved for good.
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        return a.error.label(400, "errors.reauthentication_required")
    mochi.account.move(account["id"], found["id"])
    a.json(mochi.account.get(account["id"]))

def action_networks_account_test(a):
    """Check a linked account with its server"""
    account = networks_account(a)
    if not account:
        return
    a.json(mochi.account.test(account["id"]))

def action_networks_account_keys(a):
    """A hosted account's keys"""
    account = networks_account(a)
    if not account:
        return
    a.json(mochi.account.key.list(account["id"]))

def action_networks_account_keys_replace(a):
    """Replace a hosted account's signing key. Step-up gated, as making a
    recovery key is: it changes what the account is known by elsewhere."""
    account = networks_account(a)
    if not account:
        return
    # Only a hosted account has keys here; refused before the proof is spent.
    if not account.get("hosted"):
        return a.error.label(400, "errors.account_not_hosted")
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        return a.error.label(400, "errors.reauthentication_required")
    a.json({"replaced": mochi.account.key.replace(account["id"])})

def action_networks_account_keys_recovery(a):
    """Make a Bluesky account's recovery key, shown once. Step-up gated: the
    key can move the account away from this server."""
    account = networks_account(a)
    if not account:
        return
    # Only a Bluesky account has one; refused before the proof is spent.
    if account.get("type") != "bluesky":
        a.error.label(400, "errors.invalid_type")
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    a.json(mochi.account.key.recovery(account["id"]))

def action_networks_account_home(a):
    """Choose a hosted account's home feed, where posts made from other apps
    signed in to it land (decision 42): one of the user's public feeds, a new
    one named after the account and publishing to it alone, or none."""
    account = networks_account(a)
    if not account:
        return
    if not account.get("hosted") or account.get("type") not in ("fediverse", "bluesky") or account.get("kind") == "group":
        return a.error.label(400, "errors.account_not_hosted")
    feed = a.input("feed", "")
    if a.input("create", "") == "true":
        # A new feed replaces previous, the home the client last saw ("" when
        # it does not say). A home other than that, still one of the user's
        # feeds, has been set since - most likely by an earlier attempt whose
        # answer was lost - so it is kept rather than a second feed made.
        home = account.get("home") or ""
        if home and home != a.input("previous", "") and home in [f["id"] for f in networks_feeds()]:
            return a.json(account)
        made = mochi.service.call("feeds", "create", account.get("label") or account.get("name") or account.get("identifier"), "public", account["id"])
        if not made:
            return a.error.label(500, "errors.feed_not_created")
        feed = made["id"]
    elif feed and feed not in [f["id"] for f in networks_feeds() if f["privacy"] == "public"]:
        return a.error.label(400, "errors.feed_not_public")
    mochi.account.update(account["id"], home=feed)
    a.json(mochi.account.get(account["id"]))

def action_networks_account_password(a):
    """Mint a password for signing in to a hosted account from another app,
    named for the device it is typed on. Shown once; kept hashed. Step-up
    gated: the password signs in as the account and does not expire."""
    account = networks_account(a)
    if not account:
        return
    if not account.get("hosted"):
        a.error.label(400, "errors.account_not_hosted")
        return
    name = a.input("name", "").strip()
    if not name:
        a.error.label(400, "errors.name_is_required")
        return
    if len(name) > 100:
        a.error.label(400, "errors.value_too_long", field="name", maximum=100)
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    a.json({"password": mochi.account.password(account["id"], name)})

# === Moderation (the federation plan, phase 16) ===
#
# What the user has blocked or muted on other networks: domains and people
# blocked, people muted. A person is blocked, muted or reported from their
# comment in feeds; this page lists and lifts them, and takes a domain.

def moderation_people(rows):
    """Blocks or mutes as the page lists them: a person's name and address
    beside their id, from what core's lookup cache already holds, so the page
    seldom shows the id alone and never waits on a person's server - most
    likely a dead one, for someone blocked. A person the cache does not hold
    is looked up in the background, for the next load. A core without the
    cache read looks each person up as before. A domain block is left as it
    is."""
    known = mochi.account.known if hasattr(mochi.account, "known") else mochi.account.resolve
    out = []
    for row in rows:
        row = dict(row)
        actor = row.get("actor", "") or ""
        if actor:
            found = known(actor) or {}
            row["name"] = mochi.text.cut(str(found.get("name", "") or ""), 200)
            row["address"] = mochi.text.cut(str(found.get("address", "") or ""), 300)
        out.append(row)
    return out

def action_networks_block_add(a):
    """Block a domain, or a person by their id on their network."""
    target = a.input("target", "").strip()
    if not target:
        a.error.label(400, "errors.target_is_required")
        return
    if len(target) > 2000:
        a.error.label(400, "errors.value_too_long", field="target", maximum=2000)
        return
    mochi.account.block.add(target)
    a.json({"blocks": moderation_people(mochi.account.block.list() or [])})

def action_networks_block_remove(a):
    """Lift a block on a domain or a person."""
    target = a.input("target", "").strip()
    if not target:
        a.error.label(400, "errors.target_is_required")
        return
    mochi.account.block.remove(target)
    a.json({"blocks": moderation_people(mochi.account.block.list() or [])})

def action_networks_mute_remove(a):
    """Unmute a person."""
    actor = a.input("actor", "").strip()
    if not actor:
        a.error.label(400, "errors.target_is_required")
        return
    mochi.account.mute.remove(actor)
    a.json({"mutes": moderation_people(mochi.account.mute.list() or [])})
