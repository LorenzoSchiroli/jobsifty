"""Try the extension on real pages: open each URL, press Autofill, record what
it read and wrote and what the page still shows as empty or invalid. Never
submits anything.

    uv run --project ../ingestion python try.py URL [URL ...]
    uv run --project ../ingestion python try.py --sites sites.json [--vendor greenhouse] [--limit 10]

Options: --out DIR (reports, screenshots, summary.jsonl), --headed,
--browser PATH (a Chrome for Testing binary when Playwright's own does not
match), --files (also attach the dummy CV; off by default, since an upload
reaches the company's servers).

Every page gets its cookie banner accepted. A page without an application
form is a job description: then, and only then, it clicks the page's Apply
control (twice at most, never inside a form with fields) and tries again, so
nothing it clicks can submit an application.
"""

import argparse
import json
import re
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent

BLOCKED = re.compile(r"access is temporarily restricted|verify you are human|just a moment|unusual activity|"
                     r"captcha|access denied|security check|request blocked|are you a robot", re.I)

# Cookie banners: the harness accepts them (a user would) so they cover nothing.
ACCEPT_COOKIES = r"""() => {
  const box = '[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[id*=onetrust i],' +
    '[id*=cybot i],[id*=usercentrics i],[id*=didomi i],[id*=cmp i],[class*=cmp i],[aria-label*=cookie i],[role=dialog]';
  const ok = /^(accept|allow|agree|i agree|ok|got it|alle akzeptieren|alles akzeptieren|akzeptieren|zustimmen|tout accepter|accepter|aceptar|accetta|accepteren|alles accepteren|akkoord)\b/i;
  for (const b of document.querySelectorAll('button, a, [role=button], input[type=button]')) {
    const t = (b.innerText || b.value || '').trim();
    if (ok.test(t) && b.closest(box) && b.getClientRects().length) { b.click(); return t; }
  }
  return null;
}"""

# The job page's Apply control, by text or href, in a few languages. Only used
# when the extension found no application form; never a submit button and never
# inside a form, so nothing it clicks can submit an application.
CLICK_APPLY = r"""() => {
  const stem = /apply|bewerb|sollicit|postul|candidat|aplic|solicit/i;
  const bad = /linkedin|indeed|later|spontan|open application|initiativ|alert|log ?in|sign ?in|anmelden|register|submit|send|absenden|senden|envoyer|enviar|verzenden|versturen|invia|filter|mailto/i;
  // never a submit button, never anything inside a form: a form's fields may be
  // invisible to this lookup (shadow DOM) and its button the final submit
  const found = [...document.querySelectorAll('a[href], button:not([type=submit]), [role=button], [role=tab], input[type=button]')]
    .filter((e) => e.getClientRects().length && !e.closest('header, nav, footer, form'))
    .map((e) => ({ e, href: e.getAttribute('href') || '',
      text: (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim() }))
    .filter((c) => c.text.length < 40 && (stem.test(c.text) || stem.test(c.href)) && !bad.test(c.text + ' ' + c.href));
  found.sort((a, b) => stem.test(b.text) - stem.test(a.text));
  if (!found.length) return null;
  found[0].e.click();
  return found[0].text || found[0].href;
}"""

CLOSED = re.compile(r"couldn.t find this job|job (is )?no longer available|no longer accepting|doesn.t exist or was removed|"
                    r"position has been filled|vacature is niet meer beschikbaar|nicht mehr verfügbar|page not found|\b404\b", re.I)

LOGIN = "() => [...document.querySelectorAll('input[type=password]')].some((e) => e.getClientRects().length)"

# What the page still shows as unfilled, per frame: fields the browser marks
# invalid (required and empty) and visible text fields left empty.
LEFTOVERS = """() => {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true }); };
  const name = (e) => (e.labels?.[0]?.textContent || e.getAttribute('aria-label') || e.placeholder
    || e.name || e.id || e.type).replace(/\\s+/g, ' ').trim().slice(0, 60);
  const skip = '[type=hidden],[type=submit],[type=button],[type=search],[type=password],[type=file]';
  const chrome = (e) => e.closest('header, nav, footer');
  const invalid = [...document.querySelectorAll('input:invalid, select:invalid, textarea:invalid')]
    .filter((e) => !e.matches(skip) && !chrome(e) && (vis(e) || vis(e.parentElement))).map(name);
  // a dropdown's typing box stays empty once an option is picked
  const combo = (e) => e.matches('[role=combobox], [aria-autocomplete]') || e.closest('[role=combobox]');
  const empty = [...document.querySelectorAll('input, textarea')]
    .filter((e) => !e.matches(skip + ',[type=radio],[type=checkbox]') && !chrome(e) && !combo(e) && vis(e) && !e.value)
    .map(name);
  return { invalid, empty };
}"""


def slug(url: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", url.split("//", 1)[-1].lower()).strip("-")[:80]


# Whether what the extension read is an application form rather than a job
# page's widgets (search, job alert, language): a file field, or two of email,
# phone and name. Only the harness decides this, to know when to click Apply;
# the extension fills whatever form is on screen (a later step of a form may
# hold none of these).
def is_application(fields: list[dict]) -> bool:
    found = set()
    for f in fields:
        label = f.get("label", "")
        if f["kind"] == "file":
            return True
        if f["kind"] == "email" or re.search(r"e-?mail", label, re.I):
            found.add("email")
        if f["kind"] == "tel" or re.search(r"phone|telefo|mobile|handy", label, re.I):
            found.add("phone")
        if re.search(r"name|vorname|nachname|voornaam|achternaam|prénom|\bnom\b|nombre|cognome", label, re.I):
            found.add("name")
    return len(found) >= 2


# Presses Autofill the way the toolbar popup does: the popup page, opened in a
# tab of its own, asks the service worker to fill the page's tab.
PRESS = """async ([url, noFiles]) => {
  const tab = (await chrome.tabs.query({})).findLast((t) => t.url === url);
  return chrome.runtime.sendMessage({ type: 'autofill', tabId: tab.id, noFiles });
}"""


def press_autofill(ctx, ext: str, page, files: bool) -> tuple[dict, float]:
    started = time.monotonic()
    popup = ctx.new_page()
    try:
        popup.goto(f"chrome-extension://{ext}/popup.html")
        report = popup.evaluate(PRESS, [page.url, not files])
    finally:
        popup.close()
    return report, time.monotonic() - started


def settle(page):
    # until the page is quiet (single-page apps render the form late), at most 12 s
    try:
        page.wait_for_load_state("networkidle", timeout=12000)
    except Exception:
        pass
    page.wait_for_timeout(1500)
    try:
        page.evaluate(ACCEPT_COOKIES)
        page.wait_for_timeout(500)
    except Exception:
        pass


def click_apply(ctx, page):
    """Clicks the page's Apply control, if any: returns the page the form is on."""
    before = len(ctx.pages)
    try:
        clicked = page.evaluate(CLICK_APPLY)
    except Exception:
        return None
    if not clicked:
        return None
    page.wait_for_timeout(1500)
    page = ctx.pages[-1] if len(ctx.pages) > before else page  # a new tab, or this one
    page.wait_for_load_state("domcontentloaded")
    settle(page)
    return page


def dead_end(page) -> str | None:
    for frame in page.frames:
        try:
            if frame.evaluate(LOGIN):
                return "login"
        except Exception:
            pass
    text = page.locator("body").first.inner_text(timeout=5000)[:3000]
    return "blocked" if BLOCKED.search(text) else "closed" if CLOSED.search(text) else None


# The job the extension found for the form (report["job"], posting/find.js): where
# and how, for the summary; the whole of it in <slug>.posting.txt.
def posting_row(posting: dict | None) -> dict | None:
    if not posting or "error" in posting:
        return posting
    row = {k: posting.get(k) for k in ("found", "source", "title", "company", "location")}
    return row | {"chars": len(posting.get("description") or ""), "url": posting.get("url")}


def posting_text(posting: dict) -> str:
    facts = [f"{k}: {v}" for k, v in posting.items() if k != "description"]
    return "\n".join(facts) + "\n\n" + (posting.get("description") or "") + "\n"


def try_site(ctx, ext: str, site: dict, out: Path, files: bool) -> dict:
    url = site["url"]
    row = {"url": url, "vendor": site.get("vendor"), "source": site.get("source")}
    page = ctx.new_page()
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=45000)
        settle(page)
        report, took = press_autofill(ctx, ext, page, files)
        # no application form: follow Apply, at most twice (a chooser page in between)
        for _ in range(2):
            if is_application(report.get("form", {}).get("fields", [])) or dead_end(page):
                break
            form_page = click_apply(ctx, page)
            if not form_page:
                break
            row["reached_via"] = "apply-click"
            row["form_url"] = form_page.url
            page = form_page
            report, took = press_autofill(ctx, ext, page, files)
        form = report.get("form", {})
        fields = form.get("fields", [])
        results = {(r["frameId"], r["id"]): r for r in form.get("results", [])}
        left = {"invalid": [], "empty": []}
        for frame in page.frames:
            try:
                got = frame.evaluate(LEFTOVERS)
                left["invalid"] += got["invalid"]
                left["empty"] += got["empty"]
            except Exception:
                pass  # a frame that went away
        row.update(
            status="ok" if is_application(fields) else (dead_end(page) or "no-form"),
            seconds=round(took, 1),
            fields=len(fields),
            filled=sum(1 for r in results.values() if r.get("ok")),
            failed=[f"{f['kind']}: {f['label'][:60]}" for f in fields
                    if not results.get((f["frameId"], f["id"]), {}).get("ok")
                    and form.get("values", {}).get(f"{f['frameId']}:{f['id']}") is not None],
            **left,
        )
        name = slug(url)
        row["posting"] = posting_row(report.get("job"))
        if row["posting"] and "error" not in row["posting"]:
            (out / f"{name}.posting.txt").write_text(posting_text(report["job"]))
        (out / f"{name}.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
        page.screenshot(path=str(out / f"{name}.png"), full_page=True)
        row["report"] = f"{name}.json"
    except Exception as e:  # keep going with the next site
        row["status"] = "error"
        row["error"] = str(e).splitlines()[0][:200]
    finally:
        for p in ctx.pages:
            p.close()
    return row


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("urls", nargs="*")
    ap.add_argument("--sites")
    ap.add_argument("--vendor")
    ap.add_argument("--source")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--out", default="try-out")
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--browser", help="Chromium/Chrome for Testing binary (default: Playwright's)")
    ap.add_argument("--files", action="store_true", help="also attach the dummy CV")
    args = ap.parse_args()

    sites = [{"url": u} for u in args.urls]
    if args.sites:
        listed = json.loads(Path(args.sites).read_text())
        sites += [s for s in listed
                  if (not args.vendor or s.get("vendor") == args.vendor)
                  and (not args.source or (s.get("source") or "").startswith(args.source))]
    sites = sites[: args.limit] if args.limit else sites
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
        ctx = p.chromium.launch_persistent_context(
            profile,
            channel="chromium",
            executable_path=args.browser,
            headless=not args.headed,
            viewport={"width": 1280, "height": 900},
            args=[f"--disable-extensions-except={HERE}", f"--load-extension={HERE}"],
        )
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
        ext = worker.url.split("/")[2]  # chrome-extension://<id>/background.js
        with (out / "summary.jsonl").open("a") as summary:
            for site in sites:
                row = try_site(ctx, ext, site, out, args.files)
                summary.write(json.dumps(row, ensure_ascii=False) + "\n")
                summary.flush()
                score = f"{row.get('filled', 0)}/{row.get('fields', 0)}"
                misses = len(row.get("failed", [])) + len(row.get("invalid", [])) + len(row.get("empty", []))
                p = row.get("posting") or {}
                job = f"{p.get('found')}/{p.get('source')} {p.get('chars')}" if p.get("found") else "no-posting"
                print(f"{row['status']:8} {score:>6} misses={misses:<3} {job:28} {row.get('vendor') or '':12} {row['url'][:80]}")
        ctx.close()


if __name__ == "__main__":
    main()
