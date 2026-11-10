"""The employer's own page for a job: its careers site or the applicant tracking system
(ATS) it hires through, as opposed to the job board the job was found on.

Boards hand out an "apply elsewhere" link for some jobs (Indeed's `viewJobUrl`, LinkedIn's
hidden `applyUrl`), and some sources already link the employer's page (freehire's ATS
listings). Such a link is often a recruiting agency or another board, though, so it is kept
only when it plainly belongs to the company:

- its registered domain contains the company name (careers.siemens.com for Siemens), or
- it is on a known ATS and the company name is in the URL (jobs.lever.co/acme for Acme;
  the ATS's own domain never names the employer, the subdomain or the path does).

The name matching is the website check's (`utils/urls.py`): the whole name squashed, or its
first word when it is distinctive.
"""
import html
import re
from urllib.parse import parse_qs, parse_qsl, urlencode, urlsplit, urlunsplit

from ingestion.utils.urls import name_keys, registered_domain

# Registered domains of applicant tracking systems: the URL names the employer elsewhere.
ATS_DOMAINS = frozenset({
    "greenhouse.io", "lever.co", "ashbyhq.com", "myworkdayjobs.com", "myworkdaysite.com",
    "personio.de", "personio.com", "smartrecruiters.com", "recruitee.com", "teamtailor.com",
    "workable.com", "join.com", "bamboohr.com", "successfactors.com", "successfactors.eu",
    "icims.com", "jobvite.com", "taleo.net", "breezy.hr", "pinpointhq.com", "softgarden.io",
    "softgarden.de", "gem.com", "homerun.co", "factorialhr.com", "kenjo.io", "comeet.com",
    "applytojob.com", "avature.net", "csod.com", "dvinci-easy.com", "concludis.de",
    "rexx-systems.com", "onlyfy.jobs", "prescreenapp.io", "zohorecruit.com", "zohorecruit.eu",
    "freshteam.com", "hibob.com", "recruitcrm.io",
})


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _without_tracking(url: str) -> str:
    """The URL without utm_* parameters (boards add them to outgoing links)."""
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not k.lower().startswith("utm_")]
    return urlunsplit(parts._replace(query=urlencode(query)))


def is_company_page(url: str | None, company: str) -> bool:
    """True when `url` is the company's own site or its ATS listing (see the module doc)."""
    if not url or not url.lower().startswith(("http://", "https://")):
        return False
    domain = registered_domain(url)
    if not domain:
        return False
    full, first = name_keys(company)
    keys = [k for k in (full, first) if k and len(k) >= 3]
    if not keys:
        return False
    if domain in ATS_DOMAINS:
        parts = urlsplit(url)
        # the subdomain, path and query (Workday: acme.wd3.myworkdayjobs.com; SuccessFactors: ?company=acme)
        named = _squash(parts.netloc.lower().removesuffix(domain) + parts.path + "?" + parts.query)
        return any(k in named for k in keys)
    return any(k in _squash(domain) for k in keys)


def company_posting_url(company: str, *urls: str | None) -> str | None:
    """The first of `urls` that is the company's own page for the job, without tracking
    parameters; None when none is."""
    for url in urls:
        url = (url or "").strip()
        if is_company_page(url, company):
            return _without_tracking(url)
    return None


_APPLY_CODE = re.compile(r'<code[^>]*\bid="applyUrl"[^>]*>(.*?)</code>', re.S | re.I)
_HREF = re.compile(r'https?://[^"\'<>\s]+')


def linkedin_apply_url(page: str | None) -> str | None:
    """The external apply link in a LinkedIn job page, None for Easy Apply jobs.

    The guest job page hides it in `<code id="applyUrl"><!--"https://www.linkedin.com/jobs/view/
    externalApply/<id>?url=<the employer's link, encoded>&urlHash=…"--></code>`.
    """
    if not isinstance(page, str) or not (code := _APPLY_CODE.search(page)):
        return None
    if not (href := _HREF.search(html.unescape(code.group(1)))):
        return None
    target = parse_qs(urlsplit(href.group()).query).get("url")
    return target[0] if target else None
