#!/usr/bin/env python3
"""
Make the Movies library readable by search and AI answer engines (run by deploy.yml).

Movies.html builds the library in the browser from the published "Discord" tab CSV,
so a crawler that does not run JavaScript (most AI crawlers) sees no titles at all.
Before each deploy this script reads the same CSV and:
  1. writes sitemap.xml with the Movies page and one ?t=<id> URL per title, and
  2. fills the <noscript> block of Movies.html (between the movies-seo markers) with a
     plain list of titles, each linked to its page and to its IMDb / TMDb / TheTVDB entry.
Visitors with JavaScript never see the list: the app replaces <main> as before.
If the sheet can't be read, the files are left as committed and the deploy goes on.
"""
import csv
import html
import io
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "Movies.html"
SITEMAP = ROOT / "sitemap.xml"
SITE = "https://entertainment-71888.web.app/Movies"
START, END = "<!-- movies-seo:start -->", "<!-- movies-seo:end -->"
# Same columns as COL / STORES in Movies.html
C_ID, C_NAME, C_TYPE, STORE_COLS, C_GOOGLE, C_YOUTUBE = 0, 2, 17, range(3, 9), 6, 8
# isUrl() / checked() in Movies.html
IS_URL = re.compile(r"^(https?:)?//|(apple|amazon|amzn|google|fandango|vudu|youtu|justwatch|moviesanywhere)\.", re.I)


def checked(v):
    v = v.strip().lower()
    return "✅" in v or v in ("true", "yes", "1")


def clean_id(raw):
    """Port of cleanId() in Movies.html, so URLs match what the page looks up."""
    s = str(raw or "").strip()
    if not s:
        return ""
    m = re.search(r"thetvdb\.com/series/[^/]+/episodes/(\d+)", s, re.I)
    if m:
        return "tvdb-ep-" + m[1]
    m = re.search(r"thetvdb\.com/series/([^/]+)/seasons/(?:official/)?(\d+)", s, re.I)
    if m:
        return "tvdb-slug-" + m[1] + "-s" + m[2]
    m = re.search(r"thetvdb\.com/series/([^/]+)", s, re.I)
    if m:
        return "tvdb-" + m[1]
    m = re.search(r"\{([^}]+)\}", s)
    if m:
        x = m[1].strip()
        return (x[5:] if x.lower().startswith("imdb-") else x).lower()
    for pat, grp in ((r"tmdb[-_]?\d+", 0), (r"(imdb-)?(tt\d+)", 2), (r"tvdb[-_]?season[-_]?\d+", 0), (r"tvdb[-_]?(ep-|season-)?\d+", 0)):
        m = re.search(pat, s, re.I)
        if m:
            return m[grp].lower()
    m = re.search(r"Series ID\s*(\d+)", s, re.I)
    if m:
        return "tvdb-" + m[1]
    return s.lower()


def source_link(id_, is_tv):
    """Port of sourceLink() in Movies.html."""
    if id_.startswith("tt"):
        return "IMDb", f"https://www.imdb.com/title/{id_}/"
    if id_.startswith("tmdb-"):
        return "TMDb", f"https://www.themoviedb.org/{'tv' if is_tv else 'movie'}/{id_[5:]}"
    if id_.startswith("tvdb-ep-"):
        return "TheTVDB", f"https://thetvdb.com/dereferrer/episode/{id_[8:]}"
    if id_.startswith("tvdb-"):
        return "TheTVDB", f"https://thetvdb.com/dereferrer/series/{id_[5:].split('-')[0]}"
    return None


def titles(csv_text):
    """One entry per id, only rows the page shows."""
    rows = list(csv.reader(io.StringIO(csv_text)))
    out, seen = [], set()
    for row in rows[1:]:
        cell = lambda i: row[i].strip() if i < len(row) else ""
        name = cell(C_NAME)
        if not name or name == "Not Found" or name.startswith("#") or name.lower().startswith("loading"):
            continue
        # Same library gate as buildCatalog(): a store URL, or Google Family Share / free YouTube checked
        owned = any(IS_URL.search(cell(i)) for i in STORE_COLS) or checked(cell(C_GOOGLE)) \
            or checked(cell(C_YOUTUBE)) or "free" in cell(C_YOUTUBE).lower()
        if not owned:
            continue
        id_ = clean_id(cell(C_ID))
        if not id_ or id_ in seen:
            continue
        seen.add(id_)
        out.append((id_, name, bool(re.search("tv", cell(C_TYPE), re.I) or id_.startswith("tvdb"))))
    return out


def sitemap(items):
    today = date.today().isoformat()
    urls = [SITE] + [f"{SITE}?t={urllib.request.quote(i)}" for i, _, _ in items]
    body = "".join(f"  <url><loc>{html.escape(u)}</loc><lastmod>{today}</lastmod></url>\n" for u in urls)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}</urlset>\n'


def noscript_list(items):
    lis = []
    for id_, name, is_tv in sorted(items, key=lambda x: x[1].lower()):
        src = source_link(id_, is_tv)
        extra = f' · <a href="{src[1]}" rel="noopener">{src[0]}</a>' if src else ""
        lis.append(f'<li><a href="?t={html.escape(urllib.request.quote(id_))}">{html.escape(name)}</a> ({"TV" if is_tv else "Movie"}){extra}</li>')
    return f"{START}<h2>All {len(items)} titles</h2><ul>{''.join(lis)}</ul>{END}"


def main():
    page = PAGE.read_text(encoding="utf-8")
    if START not in page or END not in page:
        sys.exit("movies-seo markers not found in Movies.html")
    m = re.search(r"csvUrl:\s*'([^']+)'", page)
    try:
        with urllib.request.urlopen(m[1], timeout=60) as r:
            items = titles(r.read().decode("utf-8"))
    except Exception as e:  # never block a deploy on the sheet
        print(f"::warning::movies-seo: could not read the sheet ({e}); keeping committed files")
        return
    if not items:
        print("::warning::movies-seo: sheet returned no titles; keeping committed files")
        return
    page = re.sub(re.escape(START) + ".*?" + re.escape(END), lambda _: noscript_list(items), page, flags=re.S)
    PAGE.write_text(page, encoding="utf-8")
    SITEMAP.write_text(sitemap(items), encoding="utf-8")
    print(f"movies-seo: {len(items)} titles in sitemap.xml and Movies.html")


if __name__ == "__main__":
    main()
