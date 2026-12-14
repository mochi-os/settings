# Mochi settings app: domains
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

def is_admin(a):
    """Check if user is admin"""
    return a.user.role == "administrator"

def delegation_covers(delegated, path):
    """Whether a delegated path prefix covers a path. Matching is on whole
    path segments, mirroring core's delegation_covers: /blog covers /blog and
    /blog/post but not /blogger; "" or "/" covers the whole domain."""
    delegated = delegated.rstrip("/")
    if delegated == "":
        return True
    return path == delegated or path.startswith(delegated + "/")

# Core stores whatever string it is given as a domain name and refuses bad
# route and delegation input by aborting the action, which reaches the user as
# a 500 with untranslated text. These mirror its rules so the refusal is a
# translated 400 or 404 instead; core stays the invariant for other callers.

# A hostname: dot-separated labels of letters, digits and inner hyphens, at
# most 253 characters, optionally a wildcard ("*.") over the rest.
domain_pattern = "^(\\*\\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$"

# The methods core routes on (route_methods in core/server/domains.go).
route_methods = ["app", "entity", "redirect"]

def domain_known(a, domain):
    """The domain's row, answering 404 when there is none"""
    info = mochi.domain.get(domain)
    if not info:
        a.error.label(404, "errors.domain_not_found")
    return info

def route_context_valid(context):
    """Mirrors core's route_context_valid: letters, digits, _ and -, at most
    64 characters, or empty"""
    return context == "" or mochi.text.valid(context, "^[A-Za-z0-9_-]{1,64}$")

def route_existing(a, domain, path):
    """The route an update or delete names, answering 404 when the domain or
    the route is missing and 403 when a delegate names a route another account
    owns: a delegation covers a path, not the routes already standing on it,
    so core refuses those too."""
    if not domain_known(a, domain):
        return None
    route = mochi.domain.route.get(domain, path)
    if not route:
        a.error.label(404, "errors.route_not_found")
        return None
    if not is_admin(a) and route["owner"] != a.user.id:
        a.error.label(403, "errors.no_permission_to_manage_this_path")
        return None
    return route

def can_manage_path(a, domain, path):
    """Check if user can manage a path on a domain"""
    delegations = mochi.domain.delegation.list(domain, a.user.id)
    for d in delegations:
        if delegation_covers(d["path"], path):
            return True
    return False

def reauthenticated(a):
    """Spend the request's step-up proof, answering 400 when it has none: an
    administrator's change that decides which account a hostname serves, or
    whether it serves at all, is made only with a re-verified factor, so a
    stolen session alone cannot make it."""
    if mochi.user.session.reauthenticate(a.input("token", "")):
        return True
    a.error.label(400, "errors.reauthentication_required")
    return False

def route_reauthenticated(a, domain, path, owner, method="", target=""):
    """Whether a route change may go ahead. A delegate's change to their own
    routes under the paths delegated to them needs no proof, nor does an
    administrator's change any delegate could make there: to their own route,
    on a path delegated to them, serving no other account's entity (core lets
    an administrator, and no delegate, route to one). Any other
    administrator's change takes a proof, which it spends. owner is the
    route's owner, the caller's own id for a route being made; method and
    target are what the route serves once changed."""
    if not is_admin(a):
        return True
    if owner == a.user.id and can_manage_path(a, domain, path) and (method != "entity" or route_entity_own(target)):
        return True
    return reauthenticated(a)

def route_entity_own(target):
    """Whether the caller holds the entity a route's target names"""
    if not mochi.text.valid(target, "entity") and not mochi.text.valid(target, "fingerprint"):
        return False
    return mochi.entity.owns(target)

def enrich_delegations(delegations):
    """Add username to delegation records"""
    # One delegate usually holds several paths on a domain, so the same owner
    # repeats down the list. Resolve each owner once per request rather than
    # once per row; there is no bulk lookup to ask instead.
    usernames = {}
    result = []
    for d in delegations:
        owner = d["owner"]
        if owner not in usernames:
            user = mochi.user.get(owner)
            usernames[owner] = user["username"] if user else mochi.app.label("delegations.user_unknown")
        result.append({"domain": d["domain"], "path": d["path"], "owner": owner, "username": usernames[owner]})
    return result

def action_domains_create(a):
    """Create a new domain (admin only). Step-up gated: the server starts
    answering for the hostname."""
    if not require_admin(a):
        return
    domain = (a.input("domain") or "").strip().lower()
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    if len(domain) > 253 or not mochi.text.valid(domain, domain_pattern):
        a.error.label(400, "errors.invalid_value_for_key", key="domain")
        return
    if mochi.domain.get(domain):
        a.error.label(400, "errors.domain_exists")
        return
    # After the checks, so a mistyped name does not use up the proof.
    if not reauthenticated(a):
        return
    result = mochi.domain.register(domain)
    a.json(result)

# The domain row a non-admin may see. mochi.domain.get returns select *, which
# includes the DNS verification token; only the admin-only mochi.domain.verify
# consumes it, so a delegate has no use for it.
def domain_public(info):
    if not info:
        return None
    return {
        "domain": info["domain"],
        "verified": info["verified"],
        "tls": info["tls"],
        "certificate": info.get("certificate", False),
        "https": info.get("https", False),
        "created": info["created"],
        "updated": info["updated"],
    }


def action_domains(a):
    """Domains overview - returns domains based on role"""
    admin = is_admin(a)
    if admin:
        domains = mochi.domain.list()
        a.json({"domains": domains, "count": len(domains), "admin": True})
    else:
        delegations = mochi.domain.delegation.list("", a.user.id)
        # Look each domain up once, remembering misses too, since a delegate
        # usually holds several paths on the same domain.
        domain_map = {}
        for d in delegations:
            if d["domain"] not in domain_map:
                domain_map[d["domain"]] = mochi.domain.get(d["domain"])
        domains = [domain_public(info) for info in domain_map.values() if info]
        a.json({"domains": domains, "delegations": delegations, "count": len(domains), "admin": False})

def route_marked(route, manageable):
    """A route as the page lists it, saying whether the viewer may edit and
    delete it."""
    route = dict(route)
    route["manageable"] = manageable
    return route

def action_domains_get(a):
    """Get domain details with routes and delegations"""
    domain = a.input("domain")
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    admin = is_admin(a)
    if admin:
        info = mochi.domain.get(domain)
        if not info:
            a.error.label(404, "errors.domain_not_found")
            return
        routes = [route_marked(route, True) for route in enrich_routes_with_names(mochi.domain.route.list(domain))]
        delegations = mochi.domain.delegation.list(domain, "")
        a.json({"domain": info, "routes": routes, "delegations": enrich_delegations(delegations), "admin": True})
    else:
        delegations = mochi.domain.delegation.list(domain, a.user.id)
        if not delegations:
            a.error.label(403, "errors.no_access_to_domain")
            return
        info = mochi.domain.get(domain)
        if not info:
            a.error.label(404, "errors.domain_not_found")
            return
        info = domain_public(info)
        routes = mochi.domain.route.list(domain)
        accessible_routes = []
        for route in routes:
            for d in delegations:
                if delegation_covers(d["path"], route["path"]):
                    accessible_routes.append(route)
                    break
        # A delegate sees every route under their paths but changes only their
        # own (route_existing), so each says which, without the owner's uid.
        routes = []
        for route in enrich_routes_with_names(accessible_routes):
            marked = route_marked(route, route["owner"] == a.user.id)
            marked.pop("owner", None)
            routes.append(marked)
        a.json({"domain": info, "routes": routes, "delegations": delegations, "admin": False})

def action_domains_update(a):
    """Update domain settings (admin only). Step-up gated: verification
    decides whether the hostname routes at all, and opening an automatic
    domain hands its handles to everyone."""
    if not require_admin(a):
        return
    domain = a.input("domain")
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    # An absent field is left alone, but a present one must say exactly what it
    # means: treating every unrecognised value as false silently un-verifies the
    # domain, and with domains_verification on that stops it routing at all.
    verified = a.input("verified")
    tls = a.input("tls")
    automatic = a.input("automatic")
    verified_bool = None
    tls_bool = None
    if verified != None:
        if verified != "true" and verified != "false":
            a.error.label(400, "errors.invalid_value_for_key", key="verified")
            return
        verified_bool = verified == "true"
    if tls != None:
        if tls != "true" and tls != "false":
            a.error.label(400, "errors.invalid_value_for_key", key="tls")
            return
        tls_bool = tls == "true"
    # A domain the server set up because someone connected through it offers
    # no handles until it is opened to everyone. Passed only when asked for:
    # a core older than the field refuses it.
    changes = {}
    if automatic != None:
        if automatic != "true" and automatic != "false":
            a.error.label(400, "errors.invalid_value_for_key", key="automatic")
            return
        changes["automatic"] = automatic == "true"
    if not domain_known(a, domain):
        return
    if not reauthenticated(a):
        return
    mochi.domain.update(domain, verified=verified_bool, tls=tls_bool, **changes)
    a.json({"ok": True})

def action_domains_delete(a):
    """Delete a domain (admin only). Step-up gated, as the administrator's
    other destructive actions are: the hostname stops serving every route on
    it."""
    if not require_admin(a):
        return
    domain = a.input("domain")
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    # Checked before the step-up, which spends the proof.
    if not domain_known(a, domain):
        return
    if not reauthenticated(a):
        return
    mochi.domain.delete(domain)
    a.json({"ok": True})

def action_domains_verify(a):
    """Verify domain ownership via DNS TXT record (admin only)"""
    if not require_admin(a):
        return
    domain = a.input("domain")
    if not domain:
        a.error.label(400, "errors.missing_domain")
        return
    if not domain_known(a, domain):
        return
    result = mochi.domain.verify(domain)
    a.json({"verified": result})

# Route management

def action_domains_route_create(a):
    """Create a route. Step-up gated for an administrator outside the paths
    delegated to them: it decides what a hostname serves."""
    domain = a.input("domain")
    path = a.input("path")
    method = a.input("method")
    target = a.input("target")
    if not domain or path == None or not method or not target:
        a.error.label(400, "errors.missing_required_fields")
        return
    if not is_admin(a):
        if not can_manage_path(a, domain, path):
            a.error.label(403, "errors.no_permission_to_manage_this_path")
            return
    if method not in route_methods:
        a.error.label(400, "errors.invalid_value_for_key", key="method")
        return
    priority = parse_int(a.input("priority"), 0)
    context = a.input("context") or ""
    if not route_context_valid(context):
        a.error.label(400, "errors.invalid_value_for_key", key="context")
        return
    if not domain_known(a, domain):
        return
    if mochi.domain.route.get(domain, path):
        a.error.label(400, "errors.route_exists")
        return
    if not route_reauthenticated(a, domain, path, a.user.id, method, target):
        return
    result = mochi.domain.route.create(domain, path, method, target, priority, context=context)
    a.json(result)

def action_domains_route_update(a):
    """Update a route. Step-up gated as a route's creation is."""
    domain = a.input("domain")
    path = a.input("path")
    if not domain or path == None:
        a.error.label(400, "errors.missing_required_fields_domain_path")
        return
    if not is_admin(a):
        if not can_manage_path(a, domain, path):
            a.error.label(403, "errors.no_permission_to_manage_this_path")
            return
    route = route_existing(a, domain, path)
    if not route:
        return
    method = a.input("method")
    target = a.input("target")
    priority = a.input("priority")
    enabled = a.input("enabled")
    kwargs = {}
    if method:
        if method not in route_methods:
            a.error.label(400, "errors.invalid_value_for_key", key="method")
            return
        kwargs["method"] = method
    if target:
        kwargs["target"] = target
    if priority:
        parsed = parse_int(priority, None)
        if parsed != None:
            kwargs["priority"] = parsed
    if enabled:
        kwargs["enabled"] = enabled == "true"
    if not route_reauthenticated(a, domain, path, route["owner"], kwargs.get("method", route["method"]), kwargs.get("target", route["target"])):
        return
    mochi.domain.route.update(domain, path, **kwargs)
    a.json({"ok": True})

def action_domains_route_delete(a):
    """Delete a route. Step-up gated as a route's creation is."""
    domain = a.input("domain")
    path = a.input("path")
    if not domain or path == None:
        a.error.label(400, "errors.missing_required_fields_domain_path")
        return
    if not is_admin(a):
        if not can_manage_path(a, domain, path):
            a.error.label(403, "errors.no_permission_to_manage_this_path")
            return
    route = route_existing(a, domain, path)
    if not route:
        return
    if not route_reauthenticated(a, domain, path, route["owner"]):
        return
    mochi.domain.route.delete(domain, path)
    a.json({"ok": True})

# Delegation management (admin only)

def action_domains_delegation_create(a):
    """Create a delegation (admin only). Step-up gated: it hands a path of a
    hostname to another account, deciding which account it serves."""
    if not require_admin(a):
        return
    domain = a.input("domain")
    path = a.input("path")
    owner = a.input("owner")
    if not domain or path == None or not owner:
        a.error.label(400, "errors.missing_required_fields_domain_path_owner")
        return
    if not domain_known(a, domain):
        return
    if not mochi.user.get(owner):
        a.error.label(404, "errors.user_not_found")
        return
    # After the checks, so a mistyped owner does not use up the proof.
    if not reauthenticated(a):
        return
    mochi.domain.delegation.create(domain, path, owner)
    a.json({"ok": True})

def action_domains_delegation_delete(a):
    """Delete a delegation (admin only). Step-up gated: it takes a path of a
    hostname from the account that serves it."""
    if not require_admin(a):
        return
    domain = a.input("domain")
    path = a.input("path")
    owner = a.input("owner")
    if not domain or path == None or not owner:
        a.error.label(400, "errors.missing_required_fields_domain_path_owner")
        return
    if not reauthenticated(a):
        return
    mochi.domain.delegation.delete(domain, path, owner)
    a.json({"ok": True})

def action_domains_user_search(a):
    """Search users by username (admin only, for delegation autocomplete)"""
    if not require_admin(a):
        return
    query = a.input("query")
    if not query:
        a.json({"users": []})
        return
    users = mochi.user.search(query, 10)
    a.json({"users": users})

def action_domains_apps(a):
    """List available apps for route targets"""
    apps = mochi.app.list()
    a.json({"apps": apps})

def action_domains_entities(a):
    """List entities owned by the current user for route targets: those whose
    app serves a page on a domain, which it declares by class. A core from
    before the declaration cannot say, and none is declared until the apps
    that serve one ship it, so every entity is offered until then."""
    entities = mochi.entity.owned()
    classes = mochi.domain.classes() if hasattr(mochi.domain, "classes") else []
    if classes:
        entities = [entity for entity in entities if entity.get("class") in classes]
    a.json({"entities": entities})

def enrich_routes_with_names(routes):
    """Add app_name or entity_name to routes based on method"""
    # Resolve each distinct target once per request, caching misses too.
    names = {}
    result = []
    for route in routes:
        key = route["method"] + ":" + route["target"]
        if route["method"] == "app":
            if key not in names:
                app = mochi.app.get(route["target"])
                names[key] = app["name"] if app else None
        elif route["method"] == "entity":
            # Resolved by id rather than against the viewing admin's own
            # entities: a delegate's route points at an entity the admin does
            # not own, which otherwise left the raw id on screen. entity.name
            # aborts the action on a malformed id, so check the shape first.
            if key not in names:
                target = route["target"]
                names[key] = None
                if mochi.text.valid(target, "entity") or mochi.text.valid(target, "fingerprint"):
                    names[key] = mochi.entity.name(target)
        if names.get(key):
            route = dict(route)
            route["target_name"] = names[key]
        result.append(route)
    return result
