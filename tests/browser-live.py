"""Opt-in production browser E2E. All accounts, shifts, and posts are synthetic.
Requires playwright and Chromium (python -m playwright install chromium).
Run: SICKPICK_TEST_LIVE=1 python -u tests/browser-live.py
"""
import json
import os
import secrets
import sys
import time
import uuid
from datetime import datetime, timedelta
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright

if os.environ.get("SICKPICK_TEST_LIVE") != "1":
    sys.exit("Set SICKPICK_TEST_LIVE=1 to authorize synthetic production test data.")

SITE = os.environ.get("SICKPICK_SITE_URL", "https://www.sickpick.org").rstrip("/")
API = os.environ.get("SICKPICK_API_URL", "https://sickpick-api-production.up.railway.app").rstrip("/")
TAG = uuid.uuid4().hex[:12]
CITY = f"SickPick QA {TAG} (TEST ONLY)"
TITLE = f"TEST ONLY — Browser QA shift {TAG}; not a real job"
FORUM = f"TEST ONLY — SickPick browser QA {TAG}; no action required."
ACCOUNTS = {}
checks = []


def passed(message):
    checks.append(message)
    print("PASS", message, flush=True)


def request(path, method, payload=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = Request(API + path, method=method, headers=headers,
                  data=json.dumps(payload).encode() if payload is not None else None)
    for attempt in range(2):
        try:
            with urlopen(req, timeout=90) as response:
                return response.status, json.loads(response.read()) if response.status != 204 else None
        except HTTPError as exc:
            if exc.code != 429 or attempt:
                raise
            time.sleep(max(1, int(exc.headers.get("Retry-After", "60"))))


def cleanup():
    errors = []
    for role, a in reversed(list(ACCOUNTS.items())):
        try:
            try:
                _, login = request("/api/login", "POST", {"email": a["email"], "password": a["password"]})
            except HTTPError as exc:
                if exc.code == 401 and not a.get("registered"):
                    continue
                raise
            token = login["token"]
            request("/api/account", "DELETE", {"password": a["password"], "confirm": "DELETE"}, token)
            try:
                request("/api/profile", "GET", token=token)
                raise AssertionError("Deleted test session remained active")
            except HTTPError as exc:
                assert exc.code == 401
            passed(f"{role} synthetic account deleted and session revoked")
        except Exception as exc:
            errors.append(f"{role}: {type(exc).__name__}: {exc}")
    if errors:
        raise RuntimeError("Cleanup failure: " + "; ".join(errors))


def action(page, method, path, fn, expected=200):
    # Verify the actual browser-generated HTTP response. Cleanup alone uses API calls.
    with page.expect_response(lambda r: r.request.method == method and r.url == API + path, timeout=120000) as pending:
        fn()
    response = pending.value
    assert response.status == expected, f"{method} {path}: {response.status}, expected {expected}"
    return response.json() if "application/json" in response.headers.get("content-type", "") else None


def ready(page):
    expect(page.locator("#status")).to_have_text("Ready", timeout=120000)


def portal(context):
    page = context.new_page()
    page.set_default_timeout(30000)
    page.goto(SITE + "/portal.html", wait_until="domcontentloaded")
    page.locator("#sp-language").select_option("en")
    expect(page.locator("#status")).to_have_text("API connected", timeout=60000)
    return page


def sign_in(page, role):
    a = ACCOUNTS[role]
    page.locator('#login input[name="email"]').fill(a["email"])
    page.locator('#login input[name="password"]').fill(a["password"])
    action(page, "POST", "/api/login", lambda: page.locator("#login button").click())
    expect(page.locator("#welcome")).to_contain_text(a["name"])
    expect(page.locator("#dash")).to_be_visible()
    ready(page)


def register(page, role):
    a = {"email": f"sickpick-browser-qa-{TAG}-{role}@example.invalid",
         "password": secrets.token_urlsafe(30),
         "name": f"SickPick QA {role} {TAG} (TEST ONLY)"}
    ACCOUNTS[role] = a
    form = page.locator("#register")
    form.locator('[name="name"]').fill(a["name"])
    form.locator('[name="email"]').fill(a["email"])
    form.locator('[name="password"]').fill(a["password"])
    form.locator('[name="role"]').select_option(role)
    form.locator('[name="country"]').select_option("CA")
    page.once("dialog", lambda d: d.accept())
    action(page, "POST", "/api/register", lambda: form.locator("button").click(), 201)
    a["registered"] = True
    ready(page)
    passed(f"{role} registration using browser form")
    sign_in(page, role)
    passed(f"{role} sign-in and dashboard")


def save_profile(page, role):
    form = page.locator("#profile")
    form.locator('[name="occupation"]').fill("QA " + role)
    form.locator('[name="city"]').fill(CITY)
    form.locator('[name="skills"]').fill("Synthetic QA only")
    form.locator('[name="available"]').set_checked(role == "worker")
    action(page, "PUT", "/api/profile", lambda: form.locator("button").click(), 204)
    ready(page)
    action(page, "POST", "/api/logout", lambda: page.locator("#logout").click(), 204)
    expect(page.locator("#login")).to_be_visible(timeout=60000)
    sign_in(page, role)
    expect(form.locator('[name="occupation"]')).to_have_value("QA " + role)
    expect(form.locator('[name="city"]')).to_have_value(CITY)
    expect(form.locator('[name="skills"]')).to_have_value("Synthetic QA only")
    if role == "worker":
        expect(form.locator('[name="available"]')).to_be_checked()
    passed(f"{role} profile persists through browser logout and login")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        gps = {"latitude": 45.42, "longitude": -75.69, "accuracy": 25}
        wc = browser.new_context(locale="en-CA", geolocation=gps, permissions=["geolocation"], viewport={"width": 390, "height": 844})
        ec = browser.new_context(locale="en-CA", geolocation=gps, permissions=["geolocation"], viewport={"width": 1280, "height": 900})
        worker, employer = portal(wc), portal(ec)
        register(worker, "worker")
        register(employer, "employer")
        expect(worker.locator("#forum")).to_be_visible()
        expect(worker.locator("#opening")).to_be_hidden()
        expect(employer.locator("#forum")).to_be_hidden()
        expect(employer.locator("#opening")).to_be_visible()
        for page in (worker, employer):
            expect(page.locator("#unit")).to_have_value("km")
        expect(employer.locator('#opening [name="currency"]')).to_have_value("CAD")
        passed("role-specific dashboards; Canadian currency and distance units")
        save_profile(worker, "worker")
        save_profile(employer, "employer")
        worker.once("dialog", lambda d: d.accept())
        action(worker, "PUT", "/api/location", lambda: worker.locator("#saveGeo").click(), 204)
        ready(worker)
        employer.locator("#nearby").click()
        expect(employer.locator("#nearResults")).to_contain_text(ACCOUNTS["worker"]["name"], timeout=60000)
        employer.locator("#extra").click()
        expect(employer.locator("#extras")).to_contain_text(ACCOUNTS["worker"]["name"], timeout=60000)
        passed("worker location and employer GPS and available-worker discovery")
        form = employer.locator("#opening")
        form.locator('[name="title"]').fill(TITLE)
        form.locator('[name="city"]').fill(CITY)
        start = datetime.now() + timedelta(days=2)
        form.locator('[name="starts"]').fill(start.strftime("%Y-%m-%dT%H:%M"))
        form.locator('[name="ends"]').fill((start + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M"))
        form.locator('[name="pay"]').fill("22")
        employer.once("dialog", lambda d: d.accept())
        job = action(employer, "POST", "/api/openings", lambda: form.locator("button").click(), 201)
        oid = job["id"]
        expect(employer.locator("#jobs")).to_contain_text(TITLE, timeout=60000)
        ready(employer)
        passed("employer posts paid shift with synthetic GPS")
        worker.locator("#nearby").click()
        expect(worker.locator("#nearResults")).to_contain_text(TITLE, timeout=60000)
        worker.locator("#refresh").click()
        card = worker.locator("#jobs article").filter(has_text=TITLE)
        expect(card).to_be_visible(timeout=60000)
        action(worker, "POST", f"/api/openings/{oid}/apply", lambda: card.get_by_role("button", name="Apply").click(), 201)
        ready(worker)
        passed("worker finds nearby shift and applies through browser")
        job_card = employer.locator("#jobs article").filter(has_text=TITLE)
        job_card.get_by_role("button", name="Applicants").click()
        candidate = employer.locator("#extras article").filter(has_text=ACCOUNTS["worker"]["name"])
        expect(candidate).to_be_visible(timeout=60000)
        action(employer, "POST", f"/api/openings/{oid}/select", lambda: candidate.get_by_role("button", name="Select").click(), 204)
        expect(job_card).to_contain_text("offered", timeout=60000)
        passed("employer reviews applicant and offers shift")
        worker.locator("#extra").click()
        offer = worker.locator("#extras article").filter(has_text=TITLE)
        expect(offer).to_contain_text("offered", timeout=60000)
        action(worker, "POST", f"/api/openings/{oid}/respond", lambda: offer.get_by_role("button", name="Accept", exact=True).click(), 204)
        ready(worker)
        worker.locator("#extra").click()
        expect(offer).to_contain_text("confirmed", timeout=60000)
        employer.locator("#refresh").click()
        expect(job_card).to_contain_text("confirmed", timeout=60000)
        passed("worker accepts and both dashboards show confirmed assignment")
        action(worker, "DELETE", "/api/location", lambda: worker.locator("#clearGeo").click(), 204)
        ready(worker)
        passed("worker removes saved location")
        post = worker.locator("#post")
        post.locator('[name="topic"]').select_option("winter-wellness")
        post.locator('[name="body"]').fill(FORUM)
        forum_post = action(worker, "POST", "/api/forum", lambda: post.locator("button").click(), 201)
        thread = worker.locator("#posts article").filter(has_text=FORUM)
        expect(thread).to_be_visible(timeout=60000)
        ready(worker)
        reply = "TEST ONLY — QA reply " + TAG
        thread.locator("textarea").fill(reply)
        action(worker, "POST", f"/api/forum/{forum_post['id']}/replies",
               lambda: thread.get_by_role("button", name="Send reply").click(), 201)
        expect(thread.locator("textarea")).to_have_value("", timeout=60000)
        thread.get_by_role("button", name="Replies", exact=True).click()
        expect(thread).to_contain_text(reply, timeout=60000)
        expect(worker.locator("#resources a").first).to_be_visible(timeout=60000)
        passed("worker forum post, reply, and resource links")
        for page in (worker, employer):
            ai = page.locator("#ai")
            ai.locator('[name="message"]').fill("How do I use my SickPick dashboard?")
            ai.locator('[name="mode"]').select_option("help")
            action(page, "POST", "/api/ai", lambda: ai.get_by_role("button", name="Ask AI").click())
            expect(page.locator("#answer")).not_to_be_empty(timeout=120000)
        passed("OpenAI help from both dashboards")
        ai = worker.locator("#ai")
        ai.locator('[name="message"]').fill("Good morning")
        ai.locator('[name="language"]').fill("fr")
        ai.locator('[name="mode"]').select_option("translate")
        response = action(worker, "POST", "/api/ai", lambda: ai.get_by_role("button", name="Ask AI").click())
        expect(worker.locator("#answer")).to_have_text(response["text"], timeout=120000)
        assert response["text"].strip() and "bonjour" in response["text"].lower()
        passed("OpenAI translation rendered in browser")
        worker.locator("#sp-language").select_option("es")
        expect(worker.locator("#logout")).not_to_have_text("Sign out", timeout=60000)
        worker.locator("#sp-language").select_option("en")
        expect(worker.locator("#logout")).to_have_text("Sign out", timeout=60000)
        passed("signed-in language switch Spanish and English")
        for page in (worker, employer):
            action(page, "POST", "/api/logout", lambda: page.locator("#logout").click(), 204)
            expect(page.locator("#login")).to_be_visible(timeout=60000)
        passed("both accounts sign out")
        browser.close()


try:
    main()
finally:
    cleanup()
print(f"SUCCESS: {len(checks)} browser workflow checks and cleanup passed.", flush=True)
