"""Claim verification and timelines: deterministic fallbacks, and the model paths with a fake model."""
import json

import pytest

from test_evidence import _text_in
from app import llm, timeline, verify
from conftest import make_pdf

HISTORY = make_pdf([
    ["Company History", "The company was founded on March 3, 2021 in Lisbon.", "In 2022 annual revenue passed $100 million.",
     "The supply contract was signed on 15/06/2023 and runs for five years."],
    ["Outlook", "A new factory opens in September 2025.", "The board meets again on 2025-11-20 to approve the budget.",
     "Page 12 of the 2019 handbook is obsolete."],
])


@pytest.fixture()
def hist(client):
    r = client.post("/api/documents", content=HISTORY, headers={"X-File-Name": "history.pdf"})
    return client.get(f"/api/documents/{r.json()['id']}").json()


def test_dates_are_found_in_many_formats_in_order(hist):
    cands = timeline.candidates(hist["id"])
    got = {(c["date"], c["precision"]) for c in cands}
    assert {("2021-03-03", "day"), ("2022-01-01", "year"), ("2023-06-15", "day"), ("2025-09-01", "month"), ("2025-11-20", "day")} <= got
    assert all(c["page"] in (1, 2) and c["sentence"] for c in cands)


def test_timeline_endpoint_sorts_events_and_is_owner_only(client, other_client, hist):
    res = client.post("/api/timeline", json={"doc_ids": [hist["id"]]}).json()
    dates = [e["date"] for e in res["events"]]
    assert res["method"] == "regex" and dates == sorted(dates) and dates[0] == "2021-03-03" and dates[-1] == "2025-11-20"
    assert all(e["doc_name"] == "history.pdf" for e in res["events"])
    founded = next(e for e in res["events"] if e["date"] == "2021-03-03")
    assert founded["boxes"] and "march" in _text_in(hist["id"], founded["page"], founded["boxes"][0]).lower()  # the event's sentence is highlighted
    assert other_client.post("/api/timeline", json={"doc_ids": [hist["id"]]}).status_code == 404
    assert client.post("/api/timeline", json={"doc_ids": []}).status_code == 422


def test_claims_are_split_one_per_line_and_bullets_are_stripped():
    assert verify.split_claims("- Revenue passed $100 million in 2022.\n2) The factory opens in 2025.\n\nok") == ["Revenue passed $100 million in 2022.", "The factory opens in 2025."]


def test_verification_without_a_model_uses_numbers_and_keywords(client, hist):
    r = client.post("/api/verify", json={"doc_ids": [hist["id"]], "text": "The company was founded on March 3, 2021.\nRevenue passed $900 million in 2022.\nThe CEO lives on the moon."}).json()
    by = {x["claim"]: x for x in r["results"]}
    assert r["checked"] == 3 and all(x["method"] == "heuristic" for x in r["results"])
    assert by["The company was founded on March 3, 2021."]["verdict"] in ("supported", "partially_supported")
    assert by["Revenue passed $900 million in 2022."]["verdict"] in ("contradicted", "not_found")
    assert by["The CEO lives on the moon."]["verdict"] == "not_found"
    assert r["summary"]["not_found"] >= 1
    ok = by["The company was founded on March 3, 2021."]["evidence"]
    assert ok and ok[0]["page"] == 1 and ok[0]["boxes"] and ok[0]["role"] == "supporting"
    assert by["The CEO lives on the moon."]["evidence"] == [] and by["The CEO lives on the moon."]["quotes"] == []  # nothing supports it: no evidence button


def test_verify_validates_input_and_ownership(client, other_client, hist):
    assert client.post("/api/verify", json={"doc_ids": [hist["id"]], "text": "x"}).status_code == 422
    assert other_client.post("/api/verify", json={"doc_ids": [hist["id"]], "text": "Something to verify here"}).status_code == 404


@pytest.fixture()
def fake_model(monkeypatch):
    def chat(prompt, system="", images=None, json_mode=False, max_tokens=1024):
        if "CLAIM:" in prompt:
            if "founded in 2020" in prompt:
                return json.dumps({"verdict": "contradicted", "explanation": "Founded 2021.", "quotes": ["founded on March 3, 2021"], "pages": [1]})
            if "moon" in prompt:
                return json.dumps({"verdict": "supported", "explanation": "Sure.", "quotes": ["the CEO lives on the moon"], "pages": [1]})  # invented quote
            return json.dumps({"verdict": "supported", "explanation": "Stated.", "quotes": ["annual revenue passed $100 million"], "pages": [1]})
        if "clean timeline" in prompt:
            return json.dumps({"events": [{"index": 0, "title": "Company founded in Lisbon", "detail": "Founded March 2021.", "category": "milestone"},
                                          {"index": 999, "title": "ghost", "detail": "x", "category": "other"}]})
        return "{}"
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "chat", chat)


def test_model_verdicts_need_quotes_that_really_exist(client, hist, fake_model):
    r = client.post("/api/verify", json={"doc_ids": [hist["id"]], "text": "Annual revenue passed $100 million.\nThe company was founded in 2020.\nThe CEO lives on the moon."}).json()
    by = {x["claim"]: x for x in r["results"]}
    assert all(x["method"] == "ai" for x in r["results"])
    assert by["Annual revenue passed $100 million."]["verdict"] == "supported" and by["Annual revenue passed $100 million."]["quotes"]
    sup = by["Annual revenue passed $100 million."]["evidence"][0]
    assert sup["role"] == "supporting" and sup["boxes"] and "revenue" in _text_in(hist["id"], sup["page"], sup["boxes"][0])
    assert by["The company was founded in 2020."]["verdict"] == "contradicted"
    con = by["The company was founded in 2020."]["evidence"][0]
    assert con["role"] == "contradicting" and con["boxes"] and "2021" in " ".join(_text_in(hist["id"], con["page"], b) for b in con["boxes"])
    moon = by["The CEO lives on the moon."]
    assert moon["quotes"] == [] and moon["evidence"] == [] and moon["verdict"] == "not_found"  # the invented quote is dropped: insufficient evidence


def test_model_timeline_ignores_invented_line_numbers(client, hist, fake_model):
    res = client.post("/api/timeline", json={"doc_ids": [hist["id"]], "refresh": True}).json()
    assert res["method"] == "ai" and [e["title"] for e in res["events"]] == ["Company founded in Lisbon"]
