# Mochi settings app: system/users
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# Core validates these too, but a builtin that rejects its argument aborts the
# action, and the server reports that as a 500 carrying the raw Go text - an
# internal API name in an untranslated string. Checking here answers a clean,
# translated 400 instead.
user_sorts = ["id", "username", "status", "last"]
user_orders = ["asc", "desc"]
user_roles = ["user", "administrator"]

def user_identifier(a, uid):
    """Whether uid is shaped like a user id, answering 400 if not."""
    if not uid:
        a.error.label(400, "errors.missing_user_id")
        return False
    if not mochi.text.valid(uid, "id"):
        a.error.label(400, "errors.invalid_value_for_key", key="uid")
        return False
    return True

# Resolve a uid to a user, answering 404 if it names nobody. Core refuses this
# too, but a refused Starlark API call aborts the handler and reaches the
# administrator as a bare 500; core stays the invariant for every other caller.
def user_target(a, uid):
    """The user uid names, or None having already answered."""
    target = mochi.user.get(uid)
    if not target:
        a.error.label(404, "errors.user_not_found")
        return None
    return target


# The same, for the two actions core additionally refuses against the caller's
# own account. Activate and update are deliberately not among them - an
# administrator renaming themselves is legitimate.
def user_other(a, uid):
    """The user uid names, refusing the caller's own, or None having answered."""
    target = user_target(a, uid)
    if not target:
        return None
    if a.user and target["uid"] == a.user.uid:
        a.error.label(400, "errors.cannot_target_self")
        return None
    return target


def action_system_users_list(a):
    """List all users with pagination, search, and sort"""
    if not require_admin(a):
        return
    limit = parse_int(a.input("limit"), 25)
    offset = parse_int(a.input("offset"), 0)
    # Bound to a sane window so a malformed or hostile value can't request an
    # unbounded page.
    if limit < 1 or limit > 100:
        limit = 25
    if offset < 0:
        offset = 0
    search = a.input("search") or ""
    sort = a.input("sort") or "username"
    order = a.input("order") or "asc"
    if sort not in user_sorts:
        a.error.label(400, "errors.invalid_value_for_key", key="sort")
        return
    if order not in user_orders:
        a.error.label(400, "errors.invalid_value_for_key", key="order")
        return

    if search:
        # count is the number of matches, not the size of this page, so the
        # client can page through them and show an honest total. Search takes
        # the same sort and order as list, so the column headers keep working
        # while a search is active.
        users = mochi.user.search(search, limit, offset, sort, order)
        count = mochi.user.count(search)
    else:
        users = mochi.user.list(limit, offset, sort, order)
        count = mochi.user.count()

    a.json({"users": users, "count": count, "unlock": hasattr(mochi.user, "failures")})

def action_system_users_create(a):
    """Create a new user"""
    if not require_admin(a):
        return
    username = a.input("username")
    role = a.input("role") or "user"
    if not username:
        a.error.label(400, "errors.missing_username")
        return
    if not mochi.text.valid(username, "email"):
        a.error.label(400, "errors.invalid_value_for_key", key="username")
        return
    if role not in user_roles:
        a.error.label(400, "errors.invalid_value_for_key", key="role")
        return
    # Core refuses a duplicate too, but by aborting the action, which reaches
    # the administrator as a bare 500.
    if mochi.user.get.username(username):
        a.error.label(400, "errors.user_exists")
        return
    # Creating an administrator grants a privilege as promoting one does, so
    # it takes the same step-up: otherwise a stolen administrator session
    # could make itself a fresh administrator account and, with factors of its
    # own, pass every step-up after. Checked after the inputs, so a mistyped
    # address does not use up the proof.
    if role == "administrator" and not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    user = mochi.user.create(username, role)
    a.json(user)

def action_system_users_update(a):
    """Update user"""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    username = a.input("username")
    role = a.input("role")
    if username != None and not mochi.text.valid(username, "email"):
        a.error.label(400, "errors.invalid_value_for_key", key="username")
        return
    if role != None and role not in user_roles:
        a.error.label(400, "errors.invalid_value_for_key", key="role")
        return
    # Core refuses this too, but a Starlark API refusal aborts the handler and
    # reaches the administrator as a bare 500. Answer it here so they are told
    # what happened; core stays the invariant for every other caller.
    if not user_target(a, uid):
        return
    # Role changes, deletion and suspension are privilege changes, so a
    # stolen administrator session must re-verify a factor first, as the
    # user's own key-bearing actions do. After the checks, since the proof is
    # spent whether or not the change is made.
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    # Core answers why it refused rather than aborting: an address another
    # account holds, or a demotion that leaves no other active administrator.
    result = mochi.user.update(uid, username, role)
    if result == "taken":
        a.error.label(400, "errors.user_exists")
        return
    if result == "last":
        a.error.label(400, "errors.cannot_demote_last_administrator")
        return
    a.json({"ok": True})

def action_system_users_delete(a):
    """Delete a user. Step-up gated, after the checks."""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    if not user_other(a, uid):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.delete(uid)
    a.json({"ok": True})

def action_system_users_suspend(a):
    """Suspend a user. Step-up gated, after the checks."""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    if not user_other(a, uid):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.suspend(uid)
    a.json({"ok": True})

def action_system_users_activate(a):
    """Activate a suspended user. Step-up gated, after the checks."""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    if not user_target(a, uid):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.activate(uid)
    a.json({"ok": True})

def action_system_users_unlock(a):
    """Forget a user's run of wrong sign-in codes and lift their
    authenticator's lock, so someone others' guesses have locked out can sign
    in again. Step-up gated, after the checks."""
    if not require_admin(a):
        return
    if not hasattr(mochi.user, "failures"):
        return a.error.label(501, "errors.unlocking_unavailable")
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    if not user_target(a, uid):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.failures.clear(uid)
    a.json({"ok": True})

def action_system_users_sessions(a):
    """Get sessions for a user"""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    sessions = mochi.user.session.list(uid)
    a.json({"sessions": sessions})

def action_system_users_sessions_revoke(a):
    """Revoke session(s) for a user"""
    if not require_admin(a):
        return
    uid = a.input("uid")
    if not user_identifier(a, uid):
        return
    session = a.input("session")
    if session:
        # Core aborts (a 500) on an unknown session id, so check the list first.
        found = False
        for s in mochi.user.session.list(uid) or []:
            if s.get("id") == session:
                found = True
                break
        if not found:
            a.error.label(404, "errors.not_found")
            return
        count = mochi.user.session.revoke(uid, session)
    else:
        count = mochi.user.session.revoke(uid)
    a.json({"ok": True, "revoked": count})
