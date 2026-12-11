# Mochi settings app: system/settings
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

def action_system_settings_list(a):
    """List all system settings with metadata, plus the server's
    libp2p peer ID and fingerprint so the System Status page can
    surface them."""
    if not require_admin(a):
        return
    settings = mochi.setting.list()
    # The themes default_theme may name, so the page offers a picker by label
    # rather than a field for a raw entity:theme id.
    a.json({"settings": settings, "server": {"id": mochi.server.id(), "fingerprint": mochi.server.fingerprint()}, "themes": mochi.app.themes()})

def action_system_peers(a):
    """Known peers with connection and outbound-queue state, plus
    network health and account totals, for the System Status page."""
    if not require_admin(a):
        return
    a.json({
        "peers": mochi.server.peers(),
        "network": mochi.server.network(),
        "counts": mochi.server.counts(),
    })

def action_system_settings_set(a):
    """Set a system setting"""
    if not require_admin(a):
        return
    name = a.input("name")
    value = a.input("value")
    if not name:
        a.error.label(400, "errors.missing_setting_name")
        return
    if value == None:
        a.error.label(400, "errors.missing_setting_value")
        return
    # Core rejects an unknown name by aborting the action, which the server
    # reports as a 500 carrying the raw Go text. The catalogue is readable, so
    # check against it and answer a clean 400. Its read-only and pattern
    # refusals are mirrored too: they come after the step-up, which spends
    # the proof, and a core from before they were translated answers a 500.
    setting = None
    for s in mochi.setting.list() or []:
        if s.get("name") == name:
            setting = s
            break
    if not setting:
        a.error.label(400, "errors.invalid_value_for_key", key="name")
        return
    if setting.get("read_only"):
        a.error.label(403, "errors.setting_read_only")
        return
    # The default is always taken, so a clearable setting can be reset.
    if value != setting.get("default", "") and not mochi.text.valid(value, setting.get("pattern", "")):
        a.error.label(400, "errors.invalid_value_for_key", key=name)
        return
    if not mochi.user.session.reauthenticate(a.input("token", "")):
        a.error.label(400, "errors.reauthentication_required")
        return
    mochi.setting.set(name, value)
    a.json({"ok": True})
