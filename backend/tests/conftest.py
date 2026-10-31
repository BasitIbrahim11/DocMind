"""Shared test setup: a throwaway data folder, no model and no downloads. Runs before any `app` import."""
import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

DATA = tempfile.mkdtemp(prefix="docmind-test-")
atexit.register(shutil.rmtree, DATA, ignore_errors=True)
os.environ.update(DOCMIND_DATA=DATA, DOCMIND_LLM_DISABLE="1", DOCMIND_EMBED_MODEL="hashing", DOCMIND_TRUST_PROXY="1", DOCMIND_PARSE_WORKERS="1",
                  DOCMIND_SMTP_HOST="smtp.invalid", DOCMIND_SMTP_FROM="noreply@docmind.test")
sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))

import itertools  # noqa: E402

import pymupdf  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

_ips = itertools.count(1)
PW = "Tangerine Staircase 42"


def make_pdf(pages: list[list[str]]) -> bytes:
    """A PDF with one page per list of text lines."""
    d = pymupdf.open()
    for lines in pages:
        p = d.new_page()
        for i, line in enumerate(lines):
            p.insert_text((72, 80 + i * 22), line, fontsize=11)
    return d.tobytes()


REPORT = make_pdf([
    ["Acme Corp Annual Report", "Revenue Overview", "Revenue was $120 million in 2022 and $150 million in 2023, showing strong growth.",
     "The board approved a new sustainability programme focused on solar power."],
    ["Invoice", "Vendor: Globex Ltd", "Invoice No: INV-2041", "Invoice Date: 2024-03-05", "Subtotal: $100.00", "Tax: $10.00", "Total: $110.00"],
    ["Contact", "Email: jane.doe@example.com", "Phone: +1 415 555 0132", "SSN: 123-45-6789", "Card: 4111 1111 1111 1111"],
])


class _InlineExecutor:
    """Runs indexing jobs immediately, so a test can upload and then assert on the finished document."""

    def submit(self, fn, *a, **k):
        from concurrent.futures import Future
        f = Future()
        try:
            f.set_result(fn(*a, **k))
        except BaseException as e:  # noqa
            f.set_exception(e)
        return f


@pytest.fixture(scope="session", autouse=True)
def _inline_indexing():
    from app import store
    store._executor = _InlineExecutor()
    yield


@pytest.fixture(scope="session")
def app():
    from app.main import app as fastapi_app
    return fastapi_app


@pytest.fixture()
def client(app):
    """A signed-in client with its own account."""
    n = next(_ips)
    c = TestClient(app, headers={"X-Forwarded-For": f"10.9.{n // 250}.{n % 250 + 1}", "X-Requested-With": "docmind"})
    r = c.post("/api/auth/signup", json={"email": f"user{n}@example.com", "password": PW, "name": f"User {n}"})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c


@pytest.fixture()
def doc(client):
    """The sample report, uploaded and fully processed (TestClient runs background tasks before returning)."""
    r = client.post("/api/documents", content=REPORT, headers={"X-File-Name": "report.pdf"})
    assert r.status_code == 200, r.text
    meta = client.get(f"/api/documents/{r.json()['id']}").json()
    assert meta["status"] == "ready", meta
    return meta


def pytest_collection_modifyitems(items):
    """test_auth.py assumes it creates the very first account (the administrator), so it runs before everything else."""
    items.sort(key=lambda i: 0 if i.fspath.basename == "test_auth.py" else 1)


@pytest.fixture()
def other_client(app):
    """A second signed-in user, for ownership / isolation checks."""
    n = next(_ips)
    c = TestClient(app, headers={"X-Forwarded-For": f"10.9.{n // 250}.{n % 250 + 1}", "X-Requested-With": "docmind"})
    r = c.post("/api/auth/signup", json={"email": f"other{n}@example.com", "password": PW, "name": f"Other {n}"})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c
