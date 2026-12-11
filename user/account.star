# Mochi settings app: user/account
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# The export bundle carries the account's private keys, so the passphrase
# that encrypts them has a floor. Counted in code points, like the web and
# Android dialogs count it.
_PASSPHRASE_MINIMUM = 12

def user_identity(a):
    """Build the current user's identity payload, shared by the account
    overview and the identity endpoint."""
    entity_id = a.user.identity.id
    fp = mochi.entity.fingerprint(entity_id)
    return {
        "entity": entity_id,
        "fingerprint": fp[:3] + "-" + fp[3:6] + "-" + fp[6:],
        "username": a.user.username,
        "name": a.user.identity.name,
        "privacy": a.user.identity.privacy,
        "role": a.user.role,
    }

def action_user_account(a):
    """User account overview - returns identity and role"""
    a.json({
        "identity": user_identity(a),
        "role": a.user.role,
    })

def action_user_account_code(a):
    """Email the user a one-time step-up code (reuses the login code); the
    email also alerts the user that a key-bearing action was attempted."""
    reason = mochi.user.code.send()
    if reason == "too_many_codes":
        a.error.label(429, "errors.too_many_codes")
        return
    if reason:
        a.error.label(400, "errors.unable_to_send_code")
        return
    a.json({"ok": True})

def action_user_account_code_verify(a):
    """Verify an emailed step-up code. Returns {token} when every required
    factor is satisfied, {remaining} when more are needed."""
    result = mochi.user.code.verify(a.input("code", ""))
    if result == None:
        a.error.label(400, "errors.code_invalid")
        return
    a.json(result)

# How long the export action waits for the build before answering that it is
# still being built, so a small account's bundle comes back at once.
_EXPORT_WAIT = 20

# How long a built bundle can be downloaded, in seconds from when it was
# built: a day, as long as core keeps one (export_lifetime).
_EXPORT_LIFETIME = 24 * 3600

def export_answer(status):
    """The clients' form of an export status: state, the bundle's file once it
    is ready (also as filename, which released Android clients read), and a
    failure's reason in the user's language."""
    state = status.get("state", "none")
    answer = {"state": state, "file": status.get("file", "")}
    if state == "ready":
        answer["filename"] = answer["file"]
    if state == "failed":
        answer["error"] = mochi.app.label("errors.export_failed", reason=status.get("error", ""))
    return answer

def action_user_account_export(a):
    """Build a backup bundle (data plus passphrase-encrypted private keys).
    Step-up gated because it can extract identity keys. The build runs in the
    background: the answer is ready with the bundle's file when it finished
    within _EXPORT_WAIT seconds, else building, and schedule_export_finished
    tells the user when it ends. export/download streams the bundle so
    multi-GB files go straight to disk."""
    passphrase = a.input("passphrase", "")
    if not passphrase:
        a.error.label(400, "errors.passphrase_required")
        return
    if len([c for c in passphrase.codepoints()]) < _PASSPHRASE_MINIMUM:
        a.error.label(400, "errors.passphrase_too_short", minimum=_PASSPHRASE_MINIMUM)
        return
    # After the checks: the proof is spent whether or not the export goes on.
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return

    # A core without background exports builds inside this action.
    if not hasattr(mochi.user.export, "start"):
        file = mochi.user.export(passphrase).split("/")[-1]
        a.json({"state": "ready", "file": file, "filename": file})
        return

    status = mochi.user.export.start(passphrase, "schedule_export_finished", wait=_EXPORT_WAIT)
    if status.get("state") == "failed":
        a.error.label(500, "errors.export_failed", reason=status.get("error", ""))
        return
    a.json(export_answer(status))

def action_user_account_export_status(a):
    """How the user's export stands: building, ready (with the bundle's file),
    failed (with the reason) or none."""
    if not hasattr(mochi.user.export, "status"):
        a.json({"state": "none", "file": ""})
        return
    a.json(export_answer(mochi.user.export.status()))

def schedule_export_finished(e):
    """Tell the user a background export has ended: ready links to the account
    page, where the bundle is downloaded; failed says why."""
    state = e.content("state", "")
    if state == "ready":
        title = mochi.app.label("notifications.export.ready.title")
        body = mochi.app.label("notifications.export.ready.body")
        key = e.content("file", "")
    elif state == "failed":
        title = mochi.app.label("notifications.export.failed.title")
        body = e.content("error", "") or title
        key = "failed:" + str(e.created)
    else:
        return
    # Keyed by the bundle, or by when the failure was queued, so a retried send
    # is the same notification.
    mochi.service.call("notifications", "send", "export", "", title, body, "/settings/user/account",
        mochi.app.label("notifications.topic.export"), event="export:" + key)

def action_user_account_close(a):
    """Close the current user's account: step-up gated soft delete after a grace
    period, every session revoked. Returns the purge timestamp (unix seconds).
    Administrators are refused server-side."""
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return

    purge = mochi.user.close()
    a.json({"purge": purge})

def action_user_account_export_download(a):
    """Stream a built export bundle. Public so a top-window navigation (session
    cookie, no app token) can reach it; served only from the session user's
    own files. Serving leaves the bundle in place, so an interrupted download
    resumes and a HEAD or a ranged request costs nothing; it lasts
    _EXPORT_LIFETIME from when it was built, and one asked for after that is
    deleted and answered as gone. Core removes any left at the user's next
    export."""
    if a.user == None:
        a.error.label(401, "errors.authentication_required")
        return
    name = a.input("file", "")
    # Allowlist: export bundles are named mochi-export-<stamp>-<fingerprint>-<suffix>.zip,
    # so only letters, digits, dot, hyphen and underscore are ever valid. Validate
    # against that set (and reject any "..") rather than blocklisting known-bad chars.
    allowed = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-_"
    valid = name.endswith(".zip") and ".." not in name
    if valid:
        for c in name.elems():
            if c not in allowed:
                valid = False
                break
    if not valid:
        a.error.label(400, "errors.invalid_file")
        return
    path = "mochi-export/" + name
    # A bundle is never written to after it is built, so its age is the time
    # since it was built.
    age = mochi.file.age(path)
    if age == None:
        a.error.label(404, "errors.not_found")
        return
    if age >= _EXPORT_LIFETIME:
        mochi.file.delete(path)
        a.error.label(410, "errors.not_found")
        return
    # The browser supplies a friendly download name in the user's local
    # time (the on-disk name is UTC for stability). Fall back to the
    # on-disk name if it's missing or unsafe to place in a header.
    download = a.input("name", "")
    if (not download or not download.endswith(".zip") or len(download) > 128 or
            "/" in download or "\\" in download or '"' in download or
            "\n" in download or "\r" in download):
        download = name
    a.header("Content-Type", "application/zip")
    a.header("Content-Disposition", 'attachment; filename="' + download + '"')
    a.write.file(path)

def action_user_account_identity(a):
    """Get user identity information"""
    a.json(user_identity(a))

def action_user_account_identity_update(a):
    """Update the current user's identity (name, privacy)"""
    name = a.input("name")
    privacy = a.input("privacy")

    if name == None and privacy == None:
        a.error.label(400, "errors.nothing_to_update")
        return

    kwargs = {}
    if name != None:
        name = name.strip()
        if not name:
            a.error.label(400, "errors.name_cannot_be_empty")
            return
        # Core refuses a name its "name" rule rejects (too long, a line break,
        # angle brackets) by aborting the action, which reaches the user as a
        # 500 with untranslated text.
        if not mochi.text.valid(name, "name"):
            a.error.label(400, "errors.invalid_name")
            return
        kwargs["name"] = name
    if privacy != None:
        if privacy != "public" and privacy != "private":
            a.error.label(400, "errors.invalid_privacy")
            return
        kwargs["privacy"] = privacy

    mochi.user.identity.update(**kwargs)
    a.json({"ok": True})

def tokens_every():
    """The tokens every app minted for the user, each with its app, or None on
    a core that cannot list them: mochi.token.list's all keyword raises on
    such a core, which Starlark cannot catch, and ships in the same core
    release as mochi.domain.classes."""
    if not hasattr(mochi.domain, "classes"):
        return None
    return mochi.token.list(all=True) or []

def action_user_account_sessions(a):
    """List active sessions for current user, with the sign-ins by other
    networks' apps, the minted passwords and every app's tokens, which can
    still act as the user after the sessions go, and which the same page
    revokes."""
    answer = {
        "sessions": mochi.user.session.list(),
        "signins": mochi.token.list(kind="signin"),
        "passwords": mochi.token.list(kind="password"),
    }
    tokens = tokens_every()
    if tokens != None:
        answer["tokens"] = tokens
    a.json(answer)

def action_user_account_token_revoke(a):
    """Revoke a sign-in by another app, a minted password or another app's
    token."""
    hash = a.input("hash", "")
    if not hash:
        a.error.label(400, "errors.missing_token")
        return
    # Each kind on its own: core answers a list as a tuple, and an empty one
    # with `or []` as a list, which a tuple cannot be added to.
    known = False
    for kind in ["signin", "password"]:
        for token in mochi.token.list(kind=kind) or []:
            if token.get("hash") == hash:
                known = True
    for token in tokens_every() or []:
        if token.get("hash") == hash:
            known = True
    if not known:
        a.error.label(404, "errors.not_found")
        return
    mochi.token.delete(hash)
    a.json({"ok": True})

def action_user_account_session_revoke(a):
    """Revoke a session"""
    id = a.input("id")
    if not id:
        a.error.label(400, "errors.missing_session")
        return

    # Core aborts on a session id that matches nothing, which the server
    # reports as a 500. The ids it accepts are exactly the ones it lists.
    found = False
    for s in mochi.user.session.list() or []:
        if s.get("id") == id:
            found = True
            break
    if not found:
        a.error.label(404, "errors.not_found")
        return

    mochi.user.session.revoke(a.user.id, id)
    a.json({"ok": True})

# ============================================================================
# Login requirements (MFA methods)
# ============================================================================

def action_user_account_methods(a):
    """Get the user's per-method login state (disabled/allowed/required), and
    the factors a step-up must re-verify, which a run of wrong authenticator
    codes can raise above what the states say."""
    answer = {"methods": mochi.user.methods.states()}
    if hasattr(mochi.user.methods, "required"):
        answer["required"] = mochi.user.methods.required()
    a.json(answer)

def action_user_account_methods_set(a):
    """Set one login method's state (disabled/allowed/required). Step-up gated,
    after the checks that need no write, since the proof is spent either way."""
    method = a.input("method")
    state = a.input("state")
    if not method or not state:
        a.error.label(400, "errors.missing_methods")
        return
    # Core's own refusals that need nothing but the policy (user_method_refusal).
    states = mochi.user.methods.states()
    if method not in states or state not in ("disabled", "allowed", "required") or (method == "recovery" and state == "required"):
        a.error.label(400, "errors.method_invalid")
        return
    system = states[method].get("system")
    if (system == "disabled" and state != "disabled") or (system == "required" and state != "required"):
        a.error.label(400, "errors.method_blocked")
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return

    error = mochi.user.methods.configure(method, state)
    if error == "last":
        a.error.label(400, "errors.method_last_factor")
        return
    if error == "blocked":
        a.error.label(400, "errors.method_blocked")
        return
    if error == "credential":
        a.error.label(400, "errors.method_not_configured")
        return
    if error:
        a.error.label(400, "errors.method_invalid")
        return

    a.json({"ok": True})

# ============================================================================
# Passkeys
# ============================================================================

def action_user_account_passkeys(a):
    """List user's passkeys"""
    a.json({"passkeys": mochi.user.passkey.list()})

def method_disabled(a, method):
    """Refuse, and answer True, when the server administrator has turned the
    login method off. Core refuses the enrolment too, but in English as a
    server error, and only once the step-up proof is spent."""
    if mochi.user.methods.states().get(method, {}).get("system") == "disabled":
        a.error.label(400, "errors.method_disabled")
        return True
    return False

# The factors that can sign a user in (core's auth_factor_list).
_FACTORS = ["email", "passkey", "totp", "oauth"]

def factor_removal_refused(a, method):
    """Refuse, and answer True, when core would refuse removing the user's
    last credential for a login method (user_factor_removal_blocked): it is
    still required, or no other factor could sign in. Core refuses only once
    the step-up proof is spent, and a core from before its refusals were
    translated answers a server error."""
    states = mochi.user.methods.states()
    if states.get(method, {}).get("state") == "required":
        a.error.label(409, "errors.method_required")
        return True
    for other in _FACTORS:
        if other != method and states.get(other, {}).get("state") in ("allowed", "required"):
            return False
    a.error.label(409, "errors.method_last_factor")
    return True

def action_user_account_passkey_register_begin(a):
    """Begin passkey registration"""
    if method_disabled(a, "passkey"):
        return
    result = mochi.user.passkey.register.begin()
    a.json(result)

def action_user_account_passkey_register_finish(a):
    """Complete passkey registration. Step-up gated."""
    if method_disabled(a, "passkey"):
        return
    ceremony = a.input("ceremony")
    credential = a.input("credential")
    # A passkey given no name is named in the user's language.
    name = (a.input("name") or "").strip() or mochi.app.label("passkey.default")

    if not ceremony or not credential:
        a.error.label(400, "errors.missing_ceremony_or_credential")
        return
    if not passkey_name_valid(a, name):
        return
    # After the checks: the proof is spent whether or not the passkey is added.
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return

    result = mochi.user.passkey.register.finish(ceremony, credential, name)
    if result == None:
        a.error.label(400, "errors.passkey_refused")
        return
    a.json(result)

def action_user_account_passkey_verify_begin(a):
    """Begin a step-up passkey assertion (re-verify an existing passkey)."""
    a.json(mochi.user.passkey.verify.begin())

def action_user_account_passkey_verify_finish(a):
    """Complete a step-up passkey assertion; returns {token} or {remaining}."""
    ceremony = a.input("ceremony")
    assertion = a.input("assertion")
    if not ceremony or not assertion:
        a.error.label(400, "errors.missing_ceremony_or_credential")
        return
    result = mochi.user.passkey.verify.finish(ceremony, assertion)
    if result == None:
        a.error.label(400, "errors.reauthentication_required")
        return
    a.json(result)

# A passkey's name, bounded the same for a new passkey and a renamed one.
# Counted in code points, as the clients count it.
_PASSKEY_NAME_MAXIMUM = 255

def passkey_name_valid(a, name):
    if len([c for c in name.codepoints()]) > _PASSKEY_NAME_MAXIMUM:
        a.error.label(400, "errors.value_too_long", maximum=_PASSKEY_NAME_MAXIMUM)
        return False
    return True

# Whether the caller holds a passkey with this id. mochi.user.passkey.list is
# already scoped to the caller, so a hit is both existence and ownership.
def passkey_owned(id):
    for key in mochi.user.passkey.list() or []:
        if key["id"] == id:
            return True
    return False


def action_user_account_passkey_rename(a):
    """Rename a passkey"""
    id = a.input("id")
    name = (a.input("name") or "").strip()

    if not id or not name:
        a.error.label(400, "errors.missing_id_or_name")
        return
    if not passkey_name_valid(a, name):
        return
    # Core aborts on an unknown or malformed id, which reaches the user as a
    # bare 500.
    if not passkey_owned(id):
        a.error.label(404, "errors.not_found")
        return

    mochi.user.passkey.rename(id, name)
    a.json({"ok": True})

def action_user_account_passkey_delete(a):
    """Delete a passkey. Step-up gated, after the checks."""
    id = a.input("id")
    if not id:
        a.error.label(400, "errors.missing_passkey_id")
        return
    if not passkey_owned(id):
        a.error.label(404, "errors.not_found")
        return
    # Core weighs the factor only when this is the last passkey.
    if len(mochi.user.passkey.list() or []) <= 1 and factor_removal_refused(a, "passkey"):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return

    mochi.user.passkey.delete(id)
    a.json({"ok": True})

# ============================================================================
# TOTP (Authenticator app)
# ============================================================================

def action_user_account_totp(a):
    """Get TOTP status"""
    a.json({"enabled": mochi.user.totp.enabled()})

def action_user_account_totp_setup(a):
    """Setup TOTP - returns secret and QR URL. Step-up gated."""
    if method_disabled(a, "totp"):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    result = mochi.user.totp.setup()
    a.json(result)

def action_user_account_totp_verify(a):
    """Verify a TOTP code. During setup this confirms enrolment and returns
    {ok}; once enabled it is a step-up re-verify returning {token} or {remaining}."""
    code = a.input("code")
    if not code:
        a.error.label(400, "errors.missing_code")
        return

    result = mochi.user.totp.verify(code)
    if type(result) == "dict":
        a.json(result)
    elif result == None:
        a.error.label(400, "errors.reauthentication_required")
    else:
        a.json({"ok": result})

def action_user_account_totp_disable(a):
    """Disable TOTP. Step-up gated, after the check."""
    if factor_removal_refused(a, "totp"):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.totp.disable()
    a.json({"ok": True})

# ============================================================================
# Recovery codes
# ============================================================================

def action_user_account_recovery(a):
    """Get recovery code count"""
    a.json({"count": mochi.user.recovery.count()})

def action_user_account_recovery_generate(a):
    """Generate new recovery codes. Step-up gated."""
    if method_disabled(a, "recovery"):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    codes = mochi.user.recovery.generate()
    a.json({"codes": codes})

# ============================================================================
# OAuth (third-party sign-in linking)
# ============================================================================

def action_user_account_oauth(a):
    """List OAuth providers linked to the current user"""
    a.json({"identities": mochi.user.oauth.list()})

def action_user_account_oauth_unlink(a):
    """Unlink an OAuth provider from the current user. Step-up gated, after
    the checks."""
    provider = a.input("provider")
    if not provider:
        a.error.label(400, "errors.missing_provider")
        return
    linked = [identity.get("provider") for identity in mochi.user.oauth.list() or []]
    if provider not in linked:
        a.error.label(404, "errors.not_found")
        return
    # Core weighs the factor only when no other provider stays linked.
    if len([p for p in linked if p != provider]) == 0 and factor_removal_refused(a, "oauth"):
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.user.oauth.unlink(provider)
    a.json({"ok": True})

def action_user_account_oauth_link(a):
    """Begin linking an OAuth provider's sign-in to the current user. Step-up
    gated, as unlink is: linking adds a way to sign in. Answers {url}, which
    the browser visits; the provider's callback writes the link."""
    provider = a.input("provider")
    if not provider:
        a.error.label(400, "errors.missing_provider")
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    result = mochi.user.oauth.link(provider, a.input("target", ""))
    if not result:
        a.error.label(400, "errors.unknown_provider")
        return
    a.json(result)

def action_user_account_oauth_verify_begin(a):
    """Begin an OAuth step-up. challenge = base64url(sha256(verifier));
    the client keeps the verifier and presents it to the finish action. A
    native app sends its scheme and gets the nonce its deep-link return will
    carry; only a scheme it names is passed on, so a core that knows none
    still serves the web popup."""
    provider = a.input("provider")
    challenge = a.input("challenge")
    if not provider or not challenge:
        a.error.label(400, "errors.missing_provider")
        return
    scheme = a.input("scheme")
    if scheme:
        a.json(mochi.user.oauth.verify.begin(provider, challenge, scheme=scheme))
        return
    a.json(mochi.user.oauth.verify.begin(provider, challenge))

def action_user_account_oauth_verify_finish(a):
    """Poll for the proof the OAuth popup produced, or redeem the code a native
    app's deep-link return carried: {token} or {remaining} once proved, {}
    while not yet available or when the code is refused."""
    verifier = a.input("verifier")
    if not verifier:
        a.json({})
        return
    code = a.input("code")
    if code:
        result = mochi.user.oauth.verify.finish(verifier, code=code)
    else:
        result = mochi.user.oauth.verify.finish(verifier)
    if result == None:
        a.json({})
        return
    a.json(result)

