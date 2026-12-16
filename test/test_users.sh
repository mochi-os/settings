#!/bin/bash
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# System Users Test Suite
# Tests the administrator's user actions through the settings app endpoints
# Usage: ./test_users.sh

set -e

CURL_HELPER="$(cd "$(dirname "$0")/../../../claude/scripts" && pwd)/curl.sh"

PASSED=0
FAILED=0

pass() {
    echo "[PASS] $1"
    ((PASSED++)) || true
}

fail() {
    echo "[FAIL] $1: $2"
    ((FAILED++)) || true
}

settings_curl() {
    local method="$1"
    local path="$2"
    shift 2
    "$CURL_HELPER" -a admin -X "$method" "$@" "/settings$path"
}

echo "=============================================="
echo "System Users Test Suite"
echo "=============================================="

# ============================================================================
# STEP-UP ON CREATE
# ============================================================================

echo ""
echo "--- Step-up on create ---"

# Creating an administrator grants a privilege, so it takes a step-up proof
# like promoting one does; without one it is refused and nobody is created.
USERNAME="stepup-$(date +%s)-$$@example.com"
RESULT=$(settings_curl POST "/-/system/users/create" -d "username=$USERNAME&role=administrator")
if echo "$RESULT" | grep -q '"uid"'; then
    fail "Create an administrator without a step-up proof" "created: $RESULT"
elif echo "$RESULT" | grep -qi 're-\?authentication'; then
    pass "Create an administrator without a step-up proof is refused"
else
    fail "Create an administrator without a step-up proof" "unexpected answer: $RESULT"
fi

RESULT=$(settings_curl POST "/-/system/users/list" -d "search=$USERNAME")
if echo "$RESULT" | grep -q "$USERNAME"; then
    fail "Refused administrator was not created" "found: $RESULT"
else
    pass "Refused administrator was not created"
fi

# ============================================================================
# HANDLE RELEASE CHECKS BEFORE THE STEP-UP
# ============================================================================

echo ""
echo "--- Handle release checks before the step-up ---"

# A release with no domain, or of a name nobody holds there, is refused for
# what it is before any proof is asked for, since the step-up spends one.
HELD=$("$CURL_HELPER" -a admin "/settings/-/user/networks/data" | python3 -c "import json,sys; h=[x for x in (json.load(sys.stdin).get('handles') or {}).get('handles') or [] if x.get('domain')]; print(h[0]['name'] + ' ' + h[0]['domain'] if h else '')")
HELD_NAME="${HELD%% *}"
HELD_DOMAIN="${HELD#* }"

if [ -n "$HELD_NAME" ]; then
    RESULT=$(settings_curl POST "/-/system/handles/release" -d "name=$HELD_NAME")
    if echo "$RESULT" | grep -qi 'missing domain'; then
        pass "An administrator's release with no domain is refused before the step-up"
    else
        fail "An administrator's release with no domain is refused before the step-up" "$RESULT"
    fi

    RESULT=$(settings_curl POST "/-/user/networks/handle/release" -d "name=$HELD_NAME")
    if echo "$RESULT" | grep -qi 'missing domain'; then
        pass "A user's release with no domain is refused before the step-up"
    else
        fail "A user's release with no domain is refused before the step-up" "$RESULT"
    fi

    RESULT=$(settings_curl POST "/-/system/handles/release" -d "name=nobody$$x&domain=$HELD_DOMAIN")
    if echo "$RESULT" | grep -qi 'not found'; then
        pass "An administrator's release of a name nobody holds is refused before the step-up"
    else
        fail "An administrator's release of a name nobody holds is refused before the step-up" "$RESULT"
    fi

    # The name held, with no proof: the checks pass and the step-up is asked for.
    RESULT=$(settings_curl POST "/-/system/handles/release" -d "name=$HELD_NAME&domain=$HELD_DOMAIN")
    if echo "$RESULT" | grep -qi 're-\?authentication'; then
        pass "An administrator's release of a held name goes on to the step-up"
    else
        fail "An administrator's release of a held name goes on to the step-up" "$RESULT"
    fi
else
    echo "[SKIP] The administrator holds no handle to release"
fi

# ============================================================================
# SUMMARY
# ============================================================================

echo ""
echo "=============================================="
echo "Results: $PASSED passed, $FAILED failed"
echo "=============================================="

[ "$FAILED" -eq 0 ]
