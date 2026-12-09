"""Silent failures: a curator's decision overwritten by a new push, or AI values written outside the proposal."""

import json

from owner_api import build_proposal


def test_proposal_carries_fields_and_provenance_only():
    value = json.loads(build_proposal(None, {"uuid": "u", "webpage": "https://x.org", "description": "Text",
                                             "parent": "FAO", "country": "MW", "model": "m",
                                             "evidence_url": "https://x.org"}))
    assert value["status"] == "pending"
    assert value["fields"] == {"webpage": "https://x.org", "parent": "FAO", "country": "MW", "description": "Text"}
    assert value["model"] == "m" and "uuid" not in value


def test_decided_proposal_is_never_overwritten():
    for status in ("reviewed", "rejected"):
        assert build_proposal(json.dumps({"status": status, "fields": {}}), {"webpage": "https://x.org"}) is None


def test_pending_is_replaced_and_draft_description_proposed():
    value = json.loads(build_proposal(json.dumps({"status": "pending", "fields": {}}), {"draft_description": "Draft"}))
    assert value["fields"] == {"description": "Draft"}


def test_nothing_to_propose():
    assert build_proposal(None, {"uuid": "u", "rejected_websites": []}) is None


def test_owner_filter_is_an_or_of_state_and_incomplete_mark():
    from owner_api import owner_filter, INCOMPLETE
    f = owner_filter()
    assert f["filter[q][group][conjunction]"] == "OR"
    assert (f["filter[s][condition][value]"], f["filter[s][condition][memberOf]"]) == ("needs_update", "q")
    assert (f["filter[i][condition][path]"], f["filter[i][condition][value]"], f["filter[i][condition][memberOf]"]) == \
        ("field_record_status.name", INCOMPLETE, "q")


def test_a_country_round_adds_to_the_pending_proposal_and_keeps_it():
    pending = json.dumps({"status": "pending", "fields": {"webpage": "https://x.org", "description": "Text"},
                          "model": "first", "source_type": "search_only"})
    value = json.loads(build_proposal(pending, {"country_only": True, "country": "014", "model": "second"}))
    assert value["fields"] == {"webpage": "https://x.org", "description": "Text", "country": "014"}
    assert value["model"] == "first" and value["source_type"] == "search_only"   # the first round's provenance
    assert value["added"] == [{"fields": ["country"], "model": "second"}]
    # Nothing new: no write. A decided proposal: never touched.
    assert build_proposal(json.dumps(value), {"country_only": True, "country": "MW"}) is None
    assert build_proposal(json.dumps({"status": "reviewed", "fields": {}}), {"country_only": True, "country": "MW"}) is None
