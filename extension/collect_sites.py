"""Build the list of application forms to try the extension on (sites.json).

    uv run --project ../ingestion python collect_sites.py apply-links   # one LinkedIn + Indeed scrape
    uv run --project ../ingestion python collect_sites.py ats           # live postings from ATS APIs

apply-links: the boards' "apply on company site" link of each job (Indeed's
job_url_direct, LinkedIn's applyUrl): where users actually land. Jobs without
one are kept too (board url + company website), for the posting finder.

ats: companies whose jobs the DB links to on an ATS; one live posting each,
asked from the vendor's public API, turned into its application-form URL.
"""

import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
OUT = HERE / "sites.json"

VENDORS = [  # host pattern -> vendor
    (r"greenhouse\.io", "greenhouse"), (r"lever\.co", "lever"), (r"ashbyhq\.com", "ashby"),
    (r"workable\.com", "workable"), (r"personio\.(de|com)", "personio"), (r"recruitee\.com", "recruitee"),
    (r"teamtailor\.com", "teamtailor"), (r"smartrecruiters\.com", "smartrecruiters"),
    (r"myworkdayjobs\.com|workday", "workday"), (r"softgarden\.io", "softgarden"), (r"join\.com", "join"),
    (r"pinpointhq\.com", "pinpoint"), (r"successfactors|jobs\.sap\.com", "successfactors"),
    (r"taleo\.net|oraclecloud\.com", "oracle"), (r"icims\.com", "icims"), (r"bamboohr\.com", "bamboohr"),
    (r"jobvite\.com", "jobvite"), (r"eightfold\.ai", "eightfold"), (r"breezy\.hr", "breezy"),
    (r"onlyfy\.jobs|dvinci|rexx-systems|concludis|umantis", "de-ats"), (r"zohorecruit", "zoho"),
    (r"csod\.com", "cornerstone"), (r"jibeapply\.com", "jibe"), (r"linkedin\.com", "(linkedin)"),
    (r"indeed\.", "(indeed)"),
]


def vendor(url: str | None) -> str:
    host = re.sub(r"^https?://", "", url or "").split("/")[0].lower()
    return next((v for pat, v in VENDORS if re.search(pat, host)), f"other:{host}" if host else "none")


def load() -> list[dict]:
    return json.loads(OUT.read_text()) if OUT.exists() else []


def save(sites: list[dict]) -> None:
    seen, out = set(), []
    for s in sites:
        if s["url"] not in seen:
            seen.add(s["url"])
            out.append(s)
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"{len(out)} entries in {OUT.name}")
    print(Counter(s["vendor"] for s in out if s.get("url")).most_common())


# ---------------------------------------------------------------- layer 1


def apply_links() -> None:
    sys.path.insert(0, str(HERE.parent / "ingestion"))
    from ingestion.offer.scraping.scopes import get_scope
    from ingestion.offer.scraping.sources.jobspy_source import (
        _INDEED_COUNTRIES, _scrape_indeed, _scrape_linkedin,
    )
    from ingestion.offer.scraping.stored import StoredJobs

    scope, hours = get_scope("ai"), 72
    offers = _scrape_linkedin(scope, hours, StoredJobs())
    for country in _INDEED_COUNTRIES:
        offers += _scrape_indeed(scope, hours, country)

    today = date.today().isoformat()
    sites = load()
    for o in offers:
        sites.append({
            "url": o.apply_url or "",  # the form's page when the board gives one
            "vendor": vendor(o.apply_url),
            "source": f"apply-link:{o.source}",
            "board_url": o.url,
            "company": o.company,
            "company_website": o.company_info.get("website"),
            "title": o.title,
            "found": today,
        })
    with_link = sum(1 for o in offers if o.apply_url)
    print(f"{len(offers)} jobs scraped, {with_link} with an apply link")
    # Jobs without a link share url "": keep each of them under its board url instead.
    for s in sites:
        if not s["url"]:
            s["url"], s["vendor"], s["no_apply_link"] = s["board_url"], "none", True
    save(sites)


# ---------------------------------------------------------------- layer 2


def _db_urls() -> list[str]:
    """Job URLs in the local DB (the demo dump), via psql."""
    import subprocess  # noqa: PLC0415

    sql = "select url from jobs union select company_posting_url from jobs where company_posting_url is not null"
    out = subprocess.run(
        ["psql", "-h", "localhost", "-U", "postgres", "-d", "jobsifty", "-Atc", sql],
        env={"PGPASSWORD": "postgres", "PATH": "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin"},
        capture_output=True, text=True, check=True,
    )
    return out.stdout.split()


def _get(url: str):
    try:
        r = requests.get(url, timeout=15)
        return r.json() if r.ok else None
    except Exception:
        return None


# vendor -> (slug from a job URL, slug -> one live application-form URL)
def _greenhouse(slug):
    jobs = (_get(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs") or {}).get("jobs") or []
    return jobs and f"https://job-boards.greenhouse.io/{slug}/jobs/{jobs[0]['id']}"


def _lever(slug):
    jobs = _get(f"https://api.lever.co/v0/postings/{slug}?limit=1")
    return isinstance(jobs, list) and jobs and jobs[0].get("applyUrl")


def _ashby(slug):
    jobs = (_get(f"https://api.ashbyhq.com/posting-api/job-board/{slug}") or {}).get("jobs") or []
    return jobs and jobs[0].get("applyUrl")


def _workable(slug):
    jobs = (_get(f"https://apply.workable.com/api/v1/widget/accounts/{slug}") or {}).get("jobs") or []
    return jobs and f"https://apply.workable.com/{slug}/j/{jobs[0]['shortcode']}/apply/"


def _recruitee(slug):
    offers = (_get(f"https://{slug}.recruitee.com/api/offers/") or {}).get("offers") or []
    return offers and offers[0].get("careers_apply_url")


def _personio(host):
    try:
        xml = requests.get(f"https://{host}/xml?language=en", timeout=15).text
    except Exception:
        return None
    m = re.search(r"<id>(\d+)</id>", xml)
    return m and f"https://{host}/job/{m.group(1)}?display=en#apply"


ATS = {
    "greenhouse": (r"greenhouse\.io/(?:embed/job_app\?for=)?([\w-]+)", _greenhouse),
    "lever": (r"jobs\.lever\.co/([\w-]+)", _lever),
    "ashby": (r"jobs\.ashbyhq\.com/([\w.-]+)", _ashby),
    "workable": (r"apply\.workable\.com/([\w-]+)/", _workable),
    "recruitee": (r"([\w-]+)\.recruitee\.com", _recruitee),
    "personio": (r"([\w-]+\.jobs\.personio\.(?:de|com))", _personio),
}


def ats(per_vendor: int = 10) -> None:
    slugs: dict[str, list[str]] = {v: [] for v in ATS}
    for url in _db_urls():
        for v, (pat, _) in ATS.items():
            m = re.search(pat, url or "")
            if m and m.group(1) not in slugs[v] and m.group(1) not in ("j", "jobs", "embed"):
                slugs[v].append(m.group(1))
    today = date.today().isoformat()
    sites = load()
    for v, (_, resolve) in ATS.items():
        found = 0
        for slug in slugs[v]:
            if found >= per_vendor:
                break
            url = resolve(slug)
            if url:
                sites.append({"url": url, "vendor": v, "source": "ats-api", "company": slug, "found": today})
                found += 1
        print(f"{v}: {found} live of {len(slugs[v])} companies in the DB")
    save(sites)


if __name__ == "__main__":
    {"apply-links": apply_links, "ats": ats}[sys.argv[1]]()
