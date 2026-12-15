#!/usr/bin/env python3
"""Add ONLY the site/cotw_kills block to the LIVE Realtime Database rules.
Reads the live rules text, saves it unchanged as a backup, splices the block in as text
(so every other byte of the live rules stays exactly as it is), checks that the result
differs from live only by that block, then PUTs it. Uses GCP_SA_KEY_WEBSITE."""
import base64, json, os, sys, urllib.request, urllib.error

DB = os.environ.get("RTDB_URL", "https://entertainment-71888-default-rtdb.firebaseio.com")
BLOCK = {
  ".read": True,
  ".indexOn": ["uid"],
  "$id": {
    ".write": "auth != null && ((!data.exists() && newData.child('uid').val() === auth.uid) || (data.exists() && !newData.exists() && data.child('uid').val() === auth.uid))",
    ".validate": "newData.hasChildren(['animal', 'map', 'tier', 'uid', 'hunter', 'at'])",
    "animal": {".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 60"},
    "map": {".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 80"},
    "tier": {".validate": "newData.isString() && newData.val().matches(/^(bronze|silver|gold|diamond|greatone)$/)"},
    "uid": {".validate": "newData.val() === auth.uid"},
    "hunter": {".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 40"},
    "at": {".validate": "newData.isNumber()"},
    "$other": {".validate": False}
  }
}

def token():
    raw = (os.environ.get("GCP_SA_KEY_WEBSITE") or "").strip()
    if not raw: sys.exit("GCP_SA_KEY_WEBSITE is missing.")
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    info = json.loads(raw if raw.startswith("{") else base64.b64decode(raw).decode())
    cred = service_account.Credentials.from_service_account_info(info, scopes=["https://www.googleapis.com/auth/firebase.database", "https://www.googleapis.com/auth/userinfo.email"])
    cred.refresh(Request()); return cred.token

def call(method, tok, data=None):
    req = urllib.request.Request(f"{DB}/.settings/rules.json", data=data, method=method, headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()

def skip_ws(s, i):
    while i < len(s) and s[i] in " \t\r\n": i += 1
    return i

def string_end(s, i):
    # s[i] == '"' ; return index just after the closing quote
    j = i + 1
    while True:
        if s[j] == "\\": j += 2; continue
        if s[j] == '"': return j + 1
        j += 1

def value_end(s, i):
    """i points at the start of a JSON value; return index just after it."""
    if s[i] == '"': return string_end(s, i)
    if s[i] in "{[":
        depth = 0; j = i
        while True:
            c = s[j]
            if c == '"': j = string_end(s, j); continue
            if c in "{[": depth += 1
            elif c in "}]":
                depth -= 1
                if depth == 0: return j + 1
            j += 1
    j = i
    while j < len(s) and s[j] not in ",}] \t\r\n": j += 1
    return j

def members(s, obj_start):
    """obj_start points at '{'. Return list of (key, key_start, value_start, value_end) and index of closing '}'."""
    out = []; i = skip_ws(s, obj_start + 1)
    if s[i] == "}": return out, i
    while True:
        ks = i; ke = string_end(s, i); key = json.loads(s[ks:ke])
        i = skip_ws(s, ke); assert s[i] == ":", "expected :"
        vs = skip_ws(s, i + 1); ve = value_end(s, vs)
        out.append((key, ks, vs, ve))
        i = skip_ws(s, ve)
        if s[i] == ",": i = skip_ws(s, i + 1); continue
        assert s[i] == "}", "expected }"
        return out, i

def find(ms, key):
    hits = [m for m in ms if m[0] == key]
    return hits[0] if len(hits) == 1 else None

def main():
    tok = token()
    code, raw = call("GET", tok)
    if code != 200: sys.exit(f"Could not read the live rules: HTTP {code} {raw[:300]!r}")
    os.makedirs("rules-backup", exist_ok=True)
    open("rules-backup/live_rules_backup.json", "wb").write(raw)
    s = raw.decode("utf-8")
    live = json.loads(s)
    print("live rules bytes:", len(raw))
    root_ms, _ = members(s, skip_ws(s, 0))
    rules_m = find(root_ms, "rules")
    if not rules_m or s[rules_m[2]] != "{": sys.exit("No rules object found.")
    top_ms, _ = members(s, rules_m[2])
    site_m = find(top_ms, "site")
    if not site_m or s[site_m[2]] != "{": sys.exit("No site object found.")
    site_ms, site_close = members(s, site_m[2])
    print("live site children:", [m[0] for m in site_ms])
    existing = find(site_ms, "cotw_kills")
    if existing:
        cur = json.loads(s[existing[2]:existing[3]])
        if cur == BLOCK: print("site/cotw_kills already present and identical. Nothing to publish."); return
        sys.exit("site/cotw_kills already exists live with different content; not changing it automatically: " + json.dumps(cur))
    if not site_ms: sys.exit("site is empty; unexpected.")
    last = site_ms[-1]
    line_start = s.rfind("\n", 0, last[1]) + 1
    indent = s[line_start:last[1]]
    if indent.strip(" \t"): indent = "      "
    pretty = "\n" in s[site_m[2]:site_close]
    if pretty:
        inner = json.dumps({"cotw_kills": BLOCK}, indent=2, ensure_ascii=False)[1:-1]
        # re-indent: json indent 2 puts key at 2 spaces; shift to site child indent
        lines = inner.strip("\n").split("\n")
        block_text = "\n".join((indent + l[2:]) if l.startswith("  ") else (indent + l) for l in lines)
        ins = ",\n" + block_text
    else:
        ins = "," + json.dumps("cotw_kills") + ":" + json.dumps(BLOCK, separators=(",", ":"))
    at = last[3]
    merged = s[:at] + ins + s[at:]
    # checks: text outside the insertion is identical, and parsed diff is only the new block
    assert merged[:at] == s[:at] and merged[at + len(ins):] == s[at:], "splice check failed"
    m = json.loads(merged)
    site_after = m["rules"]["site"]
    if site_after.get("cotw_kills") != BLOCK: sys.exit("merged block mismatch")
    stripped = json.loads(merged); del stripped["rules"]["site"]["cotw_kills"]
    if stripped != live: sys.exit("merged rules differ from live outside site/cotw_kills; aborting")
    if "cotw_kills" in live["rules"]["site"]: sys.exit("unexpected")
    open("rules-backup/live_rules_merged.json", "w", encoding="utf-8").write(merged)
    print("merged rules bytes:", len(merged.encode("utf-8")), " inserted bytes:", len(ins.encode("utf-8")))
    print("check: parsed merged minus site/cotw_kills == live : OK")
    if os.environ.get("MERGE_DRY_RUN") == "1":
        print("DRY RUN: not publishing."); return
    code, body = call("PUT", tok, merged.encode("utf-8"))
    print(f"PUBLISH -> HTTP {code} {body[:300]!r}")
    if code != 200: sys.exit(1)
    code, after = call("GET", tok)
    if code != 200: sys.exit(f"Could not re-read rules: HTTP {code}")
    open("rules-backup/live_rules_after.json", "wb").write(after)
    a = json.loads(after)
    ok_block = a["rules"]["site"].get("cotw_kills") == BLOCK
    a2 = json.loads(after); a2["rules"]["site"].pop("cotw_kills", None)
    print("after: cotw_kills block correct:", ok_block, "| everything else identical to backup:", a2 == live)
    print("after identical to merged text:", after.decode("utf-8") == merged)
    if not (ok_block and a2 == live): sys.exit(1)


def remove_main():
    """Remove ONLY site/cotw_kills from the live rules (cuts that member and its comma out of the text)."""
    tok = token()
    code, raw = call("GET", tok)
    if code != 200: sys.exit(f"Could not read the live rules: HTTP {code} {raw[:300]!r}")
    os.makedirs("rules-backup", exist_ok=True)
    open("rules-backup/live_rules_backup.json", "wb").write(raw)
    s = raw.decode("utf-8")
    print("live rules bytes:", len(raw))
    root_ms, _ = members(s, skip_ws(s, 0))
    rules_m = find(root_ms, "rules")
    top_ms, _ = members(s, rules_m[2])
    site_m = find(top_ms, "site")
    site_ms, site_close = members(s, site_m[2])
    print("live site children:", [m[0] for m in site_ms])
    idx = [i for i, m in enumerate(site_ms) if m[0] == "cotw_kills"]
    if not idx:
        print("site/cotw_kills is not in the live rules. Nothing to remove."); return
    i = idx[0]
    key, ks, vs, ve = site_ms[i]
    cur = json.loads(s[vs:ve])
    if cur != BLOCK: sys.exit("live site/cotw_kills differs from the block this script added; not removing automatically: " + json.dumps(cur))
    if i > 0:
        a, b = site_ms[i - 1][3], ve
    elif len(site_ms) > 1:
        j = skip_ws(s, ve); assert s[j] == ","
        a, b = ks, j + 1
    else:
        a, b = ks, ve
    merged = s[:a] + s[b:]
    m = json.loads(merged)
    if "cotw_kills" in m["rules"]["site"]: sys.exit("removal failed")
    expect = json.loads(s); del expect["rules"]["site"]["cotw_kills"]
    if m != expect: sys.exit("result differs from live outside site/cotw_kills; aborting")
    open("rules-backup/live_rules_merged.json", "w", encoding="utf-8").write(merged)
    print("removed chars:", b - a)
    print("kept bytes identical outside the cut: prefix", s[:a] == merged[:a], "suffix", s[b:] == merged[a:])
    print("check: parsed result == live minus site/cotw_kills : OK")
    if os.environ.get("MERGE_DRY_RUN") == "1":
        print("DRY RUN: not publishing."); return
    code, body = call("PUT", tok, merged.encode("utf-8"))
    print(f"PUBLISH -> HTTP {code} {body[:300]!r}")
    if code != 200: sys.exit(1)
    code, after = call("GET", tok)
    if code != 200: sys.exit(f"Could not re-read rules: HTTP {code}")
    open("rules-backup/live_rules_after.json", "wb").write(after)
    a2 = json.loads(after)
    gone = "cotw_kills" not in a2["rules"].get("site", {})
    print("after: cotw_kills gone:", gone, "| everything else identical to backup:", a2 == expect)
    aft = after.decode("utf-8")
    print("after identical to merged text:", aft == merged)
    print("after prefix/suffix byte-identical to backup:", aft[:a] == s[:a], aft[a:] == s[b:])
    if not (gone and a2 == expect): sys.exit(1)


if __name__ == "__main__":
    if os.environ.get("MERGE_ACTION") == "remove": remove_main()
    else: main()
