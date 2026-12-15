"""Opt-in live smoke test. Creates clearly labeled synthetic accounts, then deletes them."""
import os, sys, uuid, secrets, json
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from datetime import datetime, timedelta, timezone

if os.environ.get("SICKPICK_TEST_LIVE") != "1":
    sys.exit("Set SICKPICK_TEST_LIVE=1 to run against the production API.")
base = os.environ.get("SICKPICK_API_URL", "https://sickpick-api-production.up.railway.app").rstrip("/")
origin = "https://www.sickpick.org"
tag = uuid.uuid4().hex[:12]
sessions = []
def call(path, method="GET", data=None, token=None, expect=200, label=None):
    headers = {"Origin": origin}
    if token:
        headers["Authorization"] = "Bearer " + token
    if data is not None:
        headers["Content-Type"]="application/json"
    req=Request(base+path, data=json.dumps(data).encode() if data is not None else None, headers=headers, method=method)
    try:
        r=urlopen(req,timeout=95)
    except HTTPError as e:
        r=e
    if r.status != expect:
        raise RuntimeError(f"{label or path}: HTTP {r.status}, expected {expect}")
    body=r.read()
    if r.headers.get("Access-Control-Allow-Origin") != origin:
        raise RuntimeError(f"{label or path}: website origin not allowed")
    print("PASS", label or method+" "+path, flush=True)
    return json.loads(body) if body and "application/json" in r.headers.get("Content-Type","") else None

def make(role):
    email = f"sickpick-qa-{tag}-{role}@example.invalid"
    password = secrets.token_urlsafe(24)
    data = {"name":f"SickPick QA {role} {tag} (TEST ONLY)", "email":email,
            "password":password,"role":role,"country":"CA","language":"fr"}
    a = call("/api/register","POST",data,expect=201,label=role+" registration")
    sessions.append({"email":email,"password":password,"token":None})
    login = call("/api/login","POST",{"email":email,"password":password},label=role+" login")
    sessions[-1]["token"]=login["token"]
    return a["id"],login["token"]

def main():
    assert call("/health")["ok"]
    for c, u, cur in [("US","mi","USD"),("CA","km","CAD"),("FR","km","EUR"),("PL","km","PLN")]:
        r=call("/api/locale?country="+c,label="Regional settings "+c)
        assert r["unit"]==u and r["currency"]==cur
    call("/api/profile",expect=401,label="Unauthenticated profile denied")
    assert len(call("/api/ui-language/es",label="Spanish localization")["translations"])>=100
    for lang in os.environ.get("SICKPICK_TEST_LANGUAGES","fr").split(","):
        data=call("/api/ui-language/"+lang,label="Interface localization "+lang)
        assert len(data["translations"])>=100 and data["translations"]["Create account"]!="Create account"
    w,wt=make("worker"); e,et=make("employer")
    for t,r in [(wt,"worker"),(et,"employer")]:
        call("/api/profile","PUT",{"occupation":"QA "+r,"city":"SickPick QA — TEST ONLY","skills":"Synthetic test","available":r=="worker"},t,204,r+" profile saved")
        assert call("/api/profile",token=t,label=r+" profile persisted")["occupation"]=="QA "+r
    # Synthetic coordinates; no personal GPS is involved.
    g={"lat":45.42,"lon":-75.69}
    call("/api/location","PUT",g,wt,204,"Worker opt-in location saved")
    workers=call("/api/nearby?lat=45.42&lon=-75.69&km=10",token=et,label="Employer GPS worker search")
    assert any(str(x["id"])==str(w) for x in workers)
    call("/api/location","DELETE",token=wt,expect=204,label="Worker location removed")
    start=datetime.now(timezone.utc)+timedelta(days=2)
    job=call("/api/openings","POST",{"title":"TEST ONLY — SickPick QA "+tag,"city":"SickPick QA — not a real job","starts":start.isoformat(),"ends":(start+timedelta(hours=2)).isoformat(),"pay":22,"currency":"CAD"},et,201,"Employer creates shift")
    oid=job["id"]
    call(f"/api/openings/{oid}/location","PUT",g,et,204,"Opening GPS saved")
    jobs=call("/api/nearby?lat=45.42&lon=-75.69&km=10",token=wt,label="Worker nearby opening search")
    assert any(str(x["id"])==str(oid) for x in jobs)
    call(f"/api/openings/{oid}/apply","POST",token=wt,expect=201,label="Worker applies")
    applicants=call(f"/api/openings/{oid}/applicants",token=et,label="Employer reviews applicants")
    assert any(str(x["id"])==str(w) for x in applicants)
    call(f"/api/openings/{oid}/select","POST",{"worker_id":w},et,204,"Employer selects worker")
    assert any(str(x["id"])==str(oid) and x["status"]=="offered" for x in call("/api/offers",token=wt,label="Worker receives offer"))
    call(f"/api/openings/{oid}/respond","POST",{"accept":True},wt,204,"Worker accepts offer")
    assert any(str(x["id"])==str(oid) and x["status"]=="confirmed" for x in call("/api/offers",token=wt,label="Confirmed assignment persisted"))
    call("/api/forum",token=et,expect=403,label="Employer denied worker forum")
    post=call("/api/forum","POST",{"topic":"workplace","body":"TEST ONLY — automated SickPick QA; no action needed."},wt,201,"Moderated community post")
    call(f"/api/forum/{post['id']}/replies","POST",{"body":"TEST ONLY — QA reply."},wt,201,"Moderated reply")
    assert len(call(f"/api/forum/{post['id']}/replies",token=wt,label="Forum replies persisted"))>=1
    call(f"/api/forum/{post['id']}","DELETE",token=wt,expect=204,label="Test post removed")
    r=call("/api/ai","POST",{"message":"Good morning","mode":"translate","language":"fr"},wt,label="OpenAI translation")
    assert r["text"].strip()
    r=call("/api/ai","POST",{"message":"How do I apply for a shift?","mode":"help","language":"en"},wt,label="OpenAI support")
    assert r["text"].strip()

try:
    main()
finally:
    for s in reversed(sessions):
        try:
            if not s["token"]:
                s["token"]=call("/api/login","POST",{"email":s["email"],"password":s["password"]})["token"]
            call("/api/account","DELETE",{"password":s["password"],"confirm":"DELETE"},s["token"],204,"Synthetic account cleanup")
            call("/api/profile",token=s["token"],expect=401,label="Deleted session denied")
        except Exception as exc:
            print("CLEANUP FAILED:",s["email"],str(exc),file=sys.stderr,flush=True)
            raise
