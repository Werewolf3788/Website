"""Studios for the Movies page -> data/movie-studios.json  (read by Movies.html for the Paramount row)

Reads the same published sheet CSV as Movies.html, and looks up each title's production
companies on TMDb once (by IMDb, TMDb or TheTVDB id). Titles already in the file are skipped,
so a run only calls TMDb for new titles. REFRESH=1 looks everything up again.

Without a TMDb key it uses Wikidata instead (IMDb ids only, no key needed).
Key: TMDB_API_KEY repo secret, else tmdb_api_key from the Key Vault (/user_secrets/<owner>).
Either a v3 API key or a v4 read access token works. No key is stored in code.
"""
import base64, csv, importlib.util, io, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "movie-studios.json"
DB = "https://entertainment-71888-default-rtdb.firebaseio.com"
OWNER = os.environ.get("OWNER_EMAIL_KEY", "raykevin71888_at_gmail_com")
spec = importlib.util.spec_from_file_location("movies_seo", ROOT / "scripts" / "movies-seo.py")
seo = importlib.util.module_from_spec(spec); spec.loader.exec_module(seo)


def vault():
    raw = (os.environ.get("GCP_SA_KEY_WEBSITE") or "").strip()
    if not raw:
        return {}
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    info = json.loads(raw if raw.startswith("{") else base64.b64decode(raw).decode())
    cred = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/firebase.database", "https://www.googleapis.com/auth/userinfo.email"])
    cred.refresh(Request())
    req = urllib.request.Request(f"{DB}/user_secrets/{OWNER}.json", headers={"Authorization": "Bearer " + cred.token})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode()) or {}


KEY = ""


def tmdb(path, **params):
    headers = {"Accept": "application/json"}
    if KEY.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + KEY
    else:
        params["api_key"] = KEY
    url = f"https://api.themoviedb.org/3/{path}?{urllib.parse.urlencode(params)}"
    for a in range(1, 4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {}
            if e.code in (401, 403):
                sys.exit(f"TMDb refused the key (HTTP {e.code}). Check tmdb_api_key in the Key Vault.")
            if e.code == 429 or e.code >= 500:
                time.sleep(2 * a); continue
            raise
    return {}


def studios(tid):
    """Production companies for one sheet id, or None when the id can't be looked up."""
    m = re.fullmatch(r"tmdb-?(\d+)", tid)
    if m:
        kinds = [("movie", m[1]), ("tv", m[1])]
    else:
        if re.fullmatch(r"tt\d+", tid):
            src, ext = "imdb_id", tid
        elif re.fullmatch(r"tvdb-?(\d+)", tid):
            src, ext = "tvdb_id", re.sub(r"\D", "", tid)
        else:
            return None
        f = tmdb(f"find/{ext}", external_source=src)
        kinds = [("movie", x["id"]) for x in f.get("movie_results", [])[:1]] + [("tv", x["id"]) for x in f.get("tv_results", [])[:1]]
    for kind, i in kinds:
        d = tmdb(f"{kind}/{i}")
        if d.get("id"):
            return sorted({c["name"] for c in d.get("production_companies", []) if c.get("name")} | {n["name"] for n in d.get("networks", []) if n.get("name")})
    return []


def wikidata(ids):
    """Production companies + distributors for IMDb ids, from Wikidata (same query Movies.html uses)."""
    out = {i: set() for i in ids}
    vals = " ".join(f'"{i}"' for i in ids)
    q = f'SELECT ?imdb ?coLabel WHERE {{ VALUES ?imdb {{{vals}}} ?f wdt:P345 ?imdb. {{?f wdt:P272 ?co}} UNION {{?f wdt:P750 ?co}} SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }} }}'
    req = urllib.request.Request("https://query.wikidata.org/sparql", data=urllib.parse.urlencode({"query": q}).encode(),
                                 headers={"Accept": "application/sparql-results+json", "User-Agent": "werewolf-cinema-studios/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        for b in json.loads(r.read().decode())["results"]["bindings"]:
            out[b["imdb"]["value"]].add(b["coLabel"]["value"])
    return {i: sorted(v) for i, v in out.items()}


def main():
    global KEY
    page = (ROOT / "Movies.html").read_text(encoding="utf-8")
    url = re.search(r"csvUrl:\s*'([^']+)'", page)[1]
    with urllib.request.urlopen(url, timeout=60) as r:
        rows = list(csv.reader(io.StringIO(r.read().decode("utf-8"))))
    ids = sorted({seo.clean_id(row[seo.C_ID]) for row in rows[1:] if row and row[seo.C_ID].strip()} - {""})
    data = {} if os.environ.get("REFRESH") in ("1", "true") or not OUT.exists() else json.loads(OUT.read_text())
    todo = [i for i in ids if i not in data]
    print(f"{len(ids)} ids in the sheet, {len(todo)} to look up")
    if not todo:
        return
    KEY = (os.environ.get("TMDB_API_KEY") or "").strip() or str(vault().get("tmdb_api_key") or "").strip()
    if not KEY:
        print("No TMDb key: using Wikidata for IMDb ids")
        tt = [i for i in todo if re.fullmatch(r"tt\d+", i)]
        for n in range(0, len(tt), 250):
            data.update(wikidata(tt[n:n + 250]))
        todo = []
    for n, i in enumerate(todo, 1):
        s = studios(i)
        if s is not None:
            data[i] = s
        if n % 50 == 0:
            print(f"  {n}/{len(todo)}")
        time.sleep(0.05)
    OUT.write_text(json.dumps(dict(sorted(data.items())), indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"saved {len(data)} titles to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
