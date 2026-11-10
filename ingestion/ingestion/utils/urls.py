"""Company website URLs reduced to the domain the company registered.

Subdomains belong to whoever owns the registered domain: careers.criteo.com is
Criteo's, but zendesk.wd1.myworkdayjobs.com is Workday's. Matching a company name
against the registered domain only (and storing that site's root) therefore drops
hiring platforms and turns careers/newsroom pages into the company's homepage.
"""
import re
from urllib.parse import urlparse

import tldextract

# the bundled public suffix list: no network call at runtime
_extract = tldextract.TLDExtract(suffix_list_urls=())


def registered_domain(url: str) -> str:
    """'https://careers.criteo.com/jobs' → 'criteo.com'; '' when there is none."""
    return _extract(url).top_domain_under_public_suffix.lower()


def site_root(url: str | None) -> str | None:
    """The company's homepage for any URL on its registered domain.

    'https://careers.criteo.com/jobs' → 'https://www.criteo.com';
    'https://huk.de/x' → 'https://huk.de'. None for anything that is not an http(s) URL.
    """
    if not url or not url.startswith(("http://", "https://")):
        return None
    parsed = urlparse(url)
    domain = registered_domain(url)
    if not domain:
        return None
    host = parsed.netloc.lower().split(":")[0]
    # keep the host when it already is the site (with or without www); other subdomains
    # are a section of it, whose public homepage is conventionally on www
    if host not in (domain, f"www.{domain}"):
        host = f"www.{domain}"
    return f"{parsed.scheme}://{host}"


_LEGAL_SUFFIXES = re.compile(
    r"\(.*?\)|,|\b(?:inc|ltd|llc|plc|gmbh|ag|sa|sas|sarl|srl|spa|bv|nv|oy|ab|as|aps|kg|co|corp|limited|group)\b\.?",
    re.IGNORECASE,
)


def name_keys(name: str) -> tuple[str, str | None]:
    """The company name squashed for URL matching ("Acme Robotics GmbH" → "acmerobotics"),
    plus its first word when distinctive enough (5+ letters: "acme" is not, "siemens" is)."""
    words = [w for w in re.findall(r"[a-z0-9]+", _LEGAL_SUFFIXES.sub(" ", name.lower())) if len(w) > 1]
    first = words[0] if words and len(words[0]) >= 5 else None
    return "".join(words), first
