# Mochi settings app: user/interests
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# development(name, default) -> value: what a test sets for name on a
# development server (mochi.development.value); default everywhere else, and
# on a core from before it.
def development(name, default):
    return mochi.development.value(name, default) if hasattr(mochi, "development") else default

# qid_search(label, language) -> list or None: mochi.qid.search, or None, as
# Wikidata not answering, for a label a test names in "fail/wikidata" on a
# development server: "*" for every label, else those starting with one of
# its space-separated words, in any case.
def qid_search(label, language):
    failing = development("fail/wikidata", "")
    if failing and (failing == "*" or any([label.lower().startswith(word.lower()) for word in failing.split()])):
        return None
    return mochi.qid.search(label, language)

# Language for QID labels, matching the language core writes the summary in.
# "auto" and unset mean detect-from-browser, which this API cannot do, so
# English. A private-use part ("en-x-pseudo") is dropped: the label lookup
# refuses its one-letter subtag by aborting, and no label carries one anyway.
def interests_language(a):
    pref = a.user.preference.get("language") if a.user else None
    if not pref or pref == "auto":
        return "en"
    language = str(pref).strip().lower().split("-x-")[0]
    if not mochi.text.valid(language, "locale"):
        return "en"
    return language

# List user interests with resolved labels
def action_interests_list(a):
    interests = mochi.interests.list()
    # The language the labels are resolved in, so the client links each
    # interest to the same language's Wikipedia.
    language = interests_language(a)
    if len(interests) == 0:
        a.json({"interests": [], "summary": "", "language": language})
        return

    # Resolve QID labels
    qids = [i["qid"] for i in interests]
    labels = mochi.qid.lookup(qids, language)
    if type(labels) != "dict":
        labels = {}

    for i in interests:
        i["label"] = labels.get(i["qid"], i["qid"])

    summary = mochi.interests.summary()
    a.json({"interests": interests, "summary": summary, "language": language})

# Set an interest weight
def action_interests_set(a):
    qid = a.input("qid")
    weight = a.input("weight")

    if not qid:
        a.error.label(400, "errors.qid_required")
        return

    if weight == None:
        a.error.label(400, "errors.weight_required")
        return

    # int() aborts the action (a 500) on unparseable input, so check the shape
    # first. isdigit() accepts Unicode digit forms that int() rejects.
    if not mochi.text.valid(weight, "integer"):
        a.error.label(400, "errors.weight_must_be_100_to_100")
        return

    w = int(weight)
    if w < -100 or w > 100:
        a.error.label(400, "errors.weight_must_be_100_to_100")
        return

    mochi.interests.set(qid, w)
    a.json({"ok": True})

# Remove an interest
def action_interests_remove(a):
    qid = a.input("qid")
    if not qid:
        a.error.label(400, "errors.qid_required")
        return

    mochi.interests.remove(qid)
    a.json({"ok": True})

# Search for QIDs to add as interests
def action_interests_search(a):
    query = a.input("query")
    if not query or len(query) < 2:
        a.error.label(400, "errors.query_too_short")
        return

    results = qid_search(query, interests_language(a))
    if results == None:
        # Wikidata did not answer: the term may still have matches.
        a.error.label(503, "errors.search_unavailable")
        return
    a.json({"results": results})

# Force regenerate interest summary
def action_interests_summary(a):
    summary = mochi.interests.summary(force=True)
    a.json({"summary": summary})
