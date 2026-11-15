# Autofill (skeleton)

A Chrome extension that fills the application form on the page in one click.
No LLM yet: it reads the form, picks a random option for every choice and
dummy text for every text field (fitting the label: a phone number, a date,
a name), and writes them. Nothing is ever submitted.

## Load it

`chrome://extensions` → Developer mode → **Load unpacked** → this folder.
Open an application form, click the extension's toolbar icon and press
**Autofill** in the popup.

## How it works

| file | role |
|------|------|
| `content.js` | runs in every frame. `scan()` reads the form, `fill(values)` writes it |
| `popup.html` / `popup.js` | the toolbar popup: title, one Autofill button for the active tab, and a line with the current step (Reading the job… / Reading the form… / Thinking… / Writing…, sent by `background.js`) then the result and the job's title; **Show job** opens the job it read in a panel on the page (`posting/overlay.js`; × or Esc closes it) |
| `background.js` | the job (`posting/find.js`), then the form: read → pick → write over all frames of the tab; `pick()` is where an LLM would go |
| `posting/` | the job being applied for (below): `read.js` and `text.js` in every frame, `find.js` in the service worker, `overlay.js` the Show job panel |

`scan()` returns one entry per question:

```json
{"id": "f3", "kind": "radio", "label": "What best describes your gender?",
 "required": false, "options": ["Woman", "Man", "Non-binary", "Prefer not to disclose"]}
```

Kinds: `text` / `email` / `tel` / `url` / `number` / `date` / `textarea`,
`select` / `multiselect`, `radio`, `checkbox` (one box, a boolean),
`checkboxes` (pick several), `combobox` (custom dropdowns such as
react-select; `options` empty means a typed search, e.g. a location), `file`.

What makes it work on real forms:

- **Labels**: `aria-labelledby` → `<label>` → `aria-label` → the fieldset /
  ARIA group around the field → the nearest wrapper text that holds no other
  field. Button text ("Attach", "Yes") never counts.
- **Not the form**: header, nav, footer, cookie banners and search areas
  (`role="search"`) are skipped. Everything else on the page is read, so a
  later step of a multi-step form is filled too; telling a job-alert box from
  a question is left to whatever picks the values. A page with nothing to
  fill says "No form here".
- **Hidden inputs**: radios, checkboxes and file inputs behind styled
  labels count when what is around them is visible; opacity-0 text inputs
  (react-select's validation input) do not.
- **React**: values go through the native `value` setter plus `input` /
  `change` events; custom radios (`role="radio"` wrappers) are pressed when a
  click on the hidden input does not stick.
- **One pass, then dropdowns**: every native field (text, select, radio,
  checkbox) is read in one pass and written in one pass, then checked once
  after the page re-renders. Custom dropdowns can't be: their options exist
  only while the menu is open and only one menu opens at a time, so each is
  opened (ArrowDown, then a click), read and closed, and opened again to click
  the option (or to type and take the first suggestion). Waits poll for the
  menu instead of sleeping, and a dropdown already read is never reopened.
- **Files**: a generated one-page PDF goes in through `DataTransfer`, after
  every other field, since an upload can start a resume parser that rewrites
  the rest.
- **Iframes**: every frame is scanned (Greenhouse embedded on a company site).
- **Shadow DOM**: forms built from web components keep each input in the
  component's shadow root (AFAS, SmartRecruiters). Reading looks into open
  shadow roots and walks out of them for labels; events are `composed`, so the
  component outside hears them. Closed shadow roots stay invisible.
- **Scrolling**: nothing needs a field on screen, and focus uses
  `preventScroll`. What still scrolls is the site itself: react-select moves an
  opened menu into view. `try.py` reports how much the page moved.
- **Dependent fields**: a write can reveal questions (a survey shown after a
  country is picked), so it reads again and fills only what is new, up to 3
  rounds.

## Two reads: the job and the form

Autofill reads two things, and the report has one part for each:

```json
{"job":  {"title": "…", "company": "…", "description": "…", "found": "remembered", "source": "json-ld"},
 "form": {"fields": […], "values": {…}, "results": […]}}
```

- **`job`** is the job being applied for (`posting/`). It belongs to the whole
  application, not to a page: on page 3 of a multi-page form it is the same
  job as on page 1, even though no page of the form shows the description.
- **`form`** is the fields on this page (`content.js`), read, picked and
  written page by page as before. `pick(field, job)` gets the job, which is
  what an LLM will answer with.

## The job posting

`job` holds `title`, `company`, `location`, `remote`, `employmentType`,
`datePosted`, `validThrough`, `salary`, `description` (clean text) and `url`,
whichever the page states, plus how it was read (`source`: `json-ld`,
`microdata`, `page`, or `json-ld+page` when the page's text replaced the
structured description) and where it was found (`found`). The description is
often not on the form's page, so `posting/find.js` looks in four places, best
first:

1. **here, structured** (`found: here`): a JSON-LD `JobPosting` (Google for
   Jobs asks for one, so most ATSs and many career sites ship it) or
   schema.org microdata (values in `content=""` too, SuccessFactors), in any
   frame. A listing page with several postings does not count, nor JSON-LD
   whose title shares no word with the page's heading (a template's stale
   posting of another job). JSON-LD with raw line breaks or a trailing comma
   is repaired.
2. **linked** (`found: linked`): the posting page the form's address points
   to, fetched and read: `…/apply`, `…/application`, `…/apply/…` (Lever,
   Workable, Ashby, Workday), `…/c/new` (Recruitee), `…/applications/new`
   (Teamtailor), Greenhouse's embed iframe.
3. **remembered** (`found: remembered`): every page that shows a posting
   reports it, and the service worker keeps the last one per tab
   (`chrome.storage.session`); a tab opened from another one (Apply opening a
   new tab) starts with its opener's. That covers the job page before Apply,
   and the first step of a wizard. Prose read off a page never replaces
   structured data remembered from the same site (a later step's privacy
   notice is not the job).
4. **here, prose** (`source: page`): the deepest element holding 60% of the
   page's prose (text runs of 25+ characters, links, header, nav, footer and
   cookie banners left out), kept only when it reads like a job description
   (500+ characters, two of the words descriptions are made of:
   responsibilities, requirements, Aufgaben, du bringst mit, wat je gaat
   doen…).

Structured descriptions are often teasers. On one page, the page's text
replaces the structured description when it holds its opening and is 1.5×
longer, or (when the page reads like a job) when the structured one is a
one-liner under 200 characters or one flat paragraph (Workday). On the
form's page, a structured description under 1,000 characters is compared
with the linked and remembered posting of the same title, and the longest
wins. The company, when no structured data names it, comes from the page
title ("… at Tensordyne") or `og:site_name`. Facts are decoded (`&amp;`,
`&#xA3;`) and placeholders dropped (a salary of 0, an employment type "1").

The text is cleaned the same way wherever it comes from (`posting/text.js`):
one line per block (on the page, what CSS lays out as a block counts too),
`- ` before list items, a blank line before headings and bold-only
paragraphs, markdown and written-out `\n` in JSON-LD turned into lines; form
labels, menus, Apply / Share / Back-to-jobs lines and repeated lines (mobile
and desktop copies) dropped; at most 20,000 characters.

## Try it on real pages

```bash
uv run --project ../ingestion python try.py URL [URL ...] [--headed] [--browser PATH]
```

Opens each URL with the extension loaded, presses Autofill (it opens the
popup page in a tab of its own and asks for the site's tab to be filled), prints every
field with its value and whether it stuck, and saves the report and a
full-page screenshot under `try-out/`, with the job posting it found in
`<page>.posting.txt`. It only presses Autofill: never
Submit. Playwright's bundled Chromium must match the installed Playwright
version; otherwise pass a Chrome for Testing binary with `--browser`.

## Tried (2026-11)

| ATS | page | filled |
|-----|------|--------|
| Greenhouse | Anthropic, GitLab | 26/26, 19/19 |
| Greenhouse in an iframe | databricks.com | 18/18 |
| Lever | Spotify | 16/17 |
| Ashby | Notion, OpenAI | 14/14, 17/17 |
| Workable | Hugging Face | 18/18 |
| Personio | bike-components | 15/15 |
| Teamtailor | Alfadocs | 16/16 |
| Recruitee | Aubay | 9/10 |
| Pinpoint | ADC Consulting | 17/18 |

Known gaps:

- Lever's location box: a homemade suggestion list (no ARIA roles) that
  ignores synthetic typing.
- Dropdowns whose options load lazily or only after typing a real term
  (Pinpoint's multi-select, Recruitee's phone-country list now and then).
- SmartRecruiters' one-click form blocks headless browsers, so its shadow-DOM
  reading is untested here.
- Workday and other login-first portals: the form comes after an account.
- Multi-step wizards: it fills the step on screen; press it again on the next.
