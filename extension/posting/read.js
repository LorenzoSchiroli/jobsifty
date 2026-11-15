// The job posting on the page: title, company, location, description and the
// other facts it states. Runs in every frame next to content.js.
//   read()           -> { url, posting } for this frame (posting null if none)
//   parse(html, url) -> the posting in an HTML string (a page fetched by find.js)
// Where it looks, best first:
//   1. JSON-LD JobPosting: Google for Jobs asks for it, so most ATSs and many
//      career sites ship one, with the description as HTML
//   2. microdata (itemtype schema.org/JobPosting), older career sites
//      (SuccessFactors), values often in content="" attributes
//   3. the page itself: the deepest element holding most of the page's prose
//      (link text, header, nav, footer and cookie banners left out), kept only
//      when it reads like a job description
// Each page that shows a posting reports it to the service worker, which keeps
// the last one per tab: the form a few pages later (after Apply, step 3 of a
// wizard) no longer shows it.
(() => {
  if (globalThis.__posting) return;
  const T = globalThis.__postingText;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  // facts as plain text: JSON-LD strings carry entities ("AI &amp; Data", "&#xA3;31,537")
  const decode = (s) => clean(new DOMParser().parseFromString(String(s ?? ''), 'text/html').documentElement.textContent);
  // letters and digits only, to compare texts written out differently
  const norm = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  const CHROME = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"], [role="search"], ' +
    '[aria-modal="true"], [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [id*="onetrust" i], ' +
    '[id*="cybot" i], [id*="usercentrics" i], #jobsifty-autofill';
  // text that is not prose: links (menus, "similar jobs"), controls, labels
  const NOT_PROSE = `script, style, noscript, template, a, button, label, option, select, textarea, ${CHROME}`;
  const SENTENCE = 25; // shorter text runs are labels, buttons, menu items
  const MIN_TEXT = 500;
  // what job descriptions are made of (their headings mostly), in the
  // languages the boards bring; a text reads like one when it has two of them
  // (a privacy notice or a questionnaire page may have one)
  const JOB_WORDS = new RegExp([
    'responsibilit', 'requirement', 'qualification', 'what you.ll do', 'what you will do', 'about the role',
    'the role', 'about you', 'your profile', 'your role', 'your tasks', 'we offer', 'what we offer', 'benefits',
    'skills', 'nice to have', 'you bring', 'must have', 'looking for', 'what you.ll own',
    'aufgaben', 'ihr profil', 'dein profil', 'anforderungen', 'qualifikation', 'wir bieten', 'bieten wir',
    'bringst du mit', 'du bringst', 'bringen sie mit', 'deine rolle', 'wir suchen', 'hast du lust',
    'missions', 'profil recherché', 'compétences', 'votre profil', 'avantages', 'ce que nous offrons',
    'functieomschrijving', 'wat ga je doen', 'wat je gaat doen', 'ga je doen', 'wat je meebrengt', 'vragen wij',
    'wij bieden', 'we bieden', 'bieden wij', 'functie-eisen', 'jouw profiel', 'jouw taken', 'arbeidsvoorwaarden',
    'requisiti', 'responsabilità', 'mansioni', 'offriamo', 'requisitos', 'responsabilidades', 'funciones',
    'ofrecemos', 'wymagania', 'obowiązki', 'oferujemy',
  ].join('|'), 'gi');
  const readsLikeJob = (text) =>
    text.length >= MIN_TEXT && new Set((text.match(JOB_WORDS) || []).map((w) => w.toLowerCase())).size >= 2;

  // ------------------------------------------------------- structured data

  const isPosting = (x) => [].concat(x?.['@type'] || []).some((t) => /JobPosting$/i.test(String(t)));
  const name = (o) => decode(typeof o === 'string' ? o : o?.name);

  // JSON as sites write it: raw line breaks and tabs inside strings, a trailing comma
  function parseJson(s) {
    try {
      return JSON.parse(s);
    } catch {
      return JSON.parse(s.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1').replace(/[,;\s]+$/, ''));
    }
  }

  function jsonLd(doc) {
    const found = [];
    const visit = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) return x.forEach(visit);
      if (isPosting(x)) found.push(x);
      visit(x['@graph']);
      visit(x.itemListElement); // a listing page: several postings
      visit(x.item);
    };
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        visit(parseJson(s.textContent));
      } catch {
        // past repair
      }
    }
    // several different postings: a listing, not the job
    const titles = new Set(found.map((p) => clean(p.title).toLowerCase()));
    return titles.size === 1 ? found[0] : null;
  }

  function place(loc) {
    const places = [].concat(loc || []).map((l) => {
      const a = l?.address || l;
      if (typeof a === 'string') return decode(a);
      return [...new Set([a?.addressLocality, a?.addressRegion, name(a?.addressCountry)].map(decode).filter(Boolean))].join(', ');
    }).filter(Boolean);
    return [...new Set(places)].join('; ');
  }

  function salary(s) {
    if (!s || typeof s !== 'object') return decode(s);
    const v = s.value && typeof s.value === 'object' ? s.value : { value: s.value };
    const amount = v.minValue != null && v.maxValue != null ? `${v.minValue}–${v.maxValue}` : v.value ?? v.minValue ?? v.maxValue;
    if (!amount || !/[1-9]/.test(String(amount))) return ''; // "0 EUR per month": a placeholder
    return decode([amount, s.currency, v.unitText && `per ${String(v.unitText).toLowerCase()}`].filter(Boolean).join(' '));
  }

  function fromLd(p) {
    return {
      title: decode(p.title),
      company: name(p.hiringOrganization),
      location: place(p.jobLocation),
      remote: /TELECOMMUTE/i.test(JSON.stringify(p.jobLocationType || '')) || undefined,
      employmentType: [].concat(p.employmentType || []).map(decode).filter((t) => /\p{L}/u.test(t)).join(', '),
      datePosted: decode(p.datePosted),
      validThrough: decode(p.validThrough),
      salary: salary(p.baseSalary),
      description: T.fromHtml(p.description),
    };
  }

  function microdata(doc) {
    const box = doc.querySelector('[itemtype*="schema.org/JobPosting" i]');
    if (!box) return null;
    const all = (k) => [...box.querySelectorAll(`[itemprop~="${k}"]`)];
    // a value is in content="" (meta tags, SuccessFactors) or the text; a
    // nested item (hiringOrganization, jobLocation) has its own named parts
    const value = (el) => {
      if (!el) return '';
      if (el.hasAttribute('itemscope')) {
        const parts = [...el.querySelectorAll('[itemprop~="name"], [itemprop~="addressLocality"], ' +
          '[itemprop~="addressRegion"], [itemprop~="addressCountry"]')].map(value);
        if (parts.some(Boolean)) return [...new Set(parts.filter(Boolean))].join(', ');
      }
      return decode(el.getAttribute('content') ?? el.getAttribute('datetime') ?? el.textContent);
    };
    const prop = (k) => value(all(k)[0]);
    // a title that wraps half the header (or a Java object's name) is not one
    const title = prop('title');
    // several description parts (a banner, the text): the longest
    const description = all('description').map((el) => el.getAttribute('content') ? T.fromHtml(el.getAttribute('content')) : T.fromNode(el))
      .sort((a, b) => b.length - a.length)[0] || '';
    return {
      title: title.length <= 150 && !/@[0-9a-f]{6,}/.test(title) ? title : '',
      company: prop('hiringOrganization'),
      location: prop('jobLocation'),
      employmentType: /\p{L}/u.test(prop('employmentType')) ? prop('employmentType') : '',
      datePosted: prop('datePosted'),
      description,
    };
  }

  // ------------------------------------------------------- the page itself

  // The deepest element with most (60%) of the page's prose.
  function mainBlock(doc, live) {
    const score = new Map();
    let total = 0;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      const len = n.textContent.trim().length;
      const el = n.parentElement;
      if (len < SENTENCE || !el || el.closest(NOT_PROSE)) continue;
      if (live && !el.checkVisibility()) continue; // a template, a closed dialog
      total += len;
      for (let a = el; a && a !== doc.documentElement; a = a.parentElement) score.set(a, (score.get(a) || 0) + len);
    }
    if (!total) return null;
    let best = doc.body;
    for (;;) {
      const next = [...best.children].find((c) => (score.get(c) || 0) >= 0.6 * total);
      if (!next) return best;
      best = next;
    }
  }

  const meta = (doc, key) => decode(doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.content);
  const SEP = /\s+[|–—-]\s+/;

  function titleOf(doc, live) {
    const h1 = [...doc.querySelectorAll('h1')].find((h) => !h.closest(CHROME) && (!live || h.checkVisibility()) && clean(h.textContent));
    if (h1) return clean(h1.textContent).slice(0, 200);
    return clean((meta(doc, 'og:title') || doc.title || '').split(SEP)[0]);
  }

  // "Job Application for Data Engineer at Tensordyne", "Data Engineer | Jobs at Vesoma"
  function companyOf(doc) {
    const fromTitle = (doc.title || '').split(SEP).map((part) => part.match(/\bat\s+(.{2,60})$/i)?.[1]).find(Boolean);
    return clean(fromTitle) || meta(doc, 'og:site_name');
  }

  // The words of a title, to tell whether two titles name the same job.
  const words = (s) => new Set((s || '').toLowerCase().match(/\p{L}{3,}/gu) || []);
  const shareWord = (a, b) => [...words(a)].some((w) => words(b).has(w));

  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

  // The posting in `doc`, or null. `live`: the rendered page (visibility counts).
  function extract(doc, url, live) {
    if (!doc.body) return null;
    let posting = null;
    const ld = jsonLd(doc);
    // JSON-LD of another job (a template's stale one) is ignored: its title
    // shares no word with the page's heading or title
    const heading = `${titleOf(doc, live)} ${doc.title}`;
    if (ld && (shareWord(decode(ld.title), heading) || !words(heading).size)) posting = { ...fromLd(ld), source: 'json-ld' };
    if (!posting) {
      const md = microdata(doc);
      if (md) posting = { ...md, source: 'microdata' };
    }
    const block = mainBlock(doc, live);
    const text = block ? T.fromNode(block) : '';
    const reads = readsLikeJob(text);
    if (!posting && !reads) return null;
    posting = posting || { source: 'page' };
    // The page's text instead of a structured description that is a teaser
    // (the page holds it and more), missing, a one-liner ("Researcher in
    // Bilthoven, 32-36 hours"), or one flat paragraph (Workday).
    const desc = posting.description || '';
    const holds = desc && text.length > 1.5 * desc.length && norm(text).includes(norm(desc).slice(0, 80));
    const flat = desc.length / desc.split('\n').length > 600 && text.split('\n').length > 3;
    if (holds || (reads && (desc.length < 200 || flat))) {
      posting.description = text;
      if (posting.source !== 'page') posting.source += '+page';
    }
    posting.title = posting.title || titleOf(doc, live);
    posting.company = posting.company || companyOf(doc);
    posting.url = url;
    return drop(posting);
  }

  const read = () => ({ url: location.href, posting: extract(document, location.href, true) });

  function parse(html, url) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return extract(doc, url, false);
  }

  globalThis.__posting = { read, parse };

  // Report what this page shows, so a later page of the tab can use it. Single-
  // page apps render late and change pages without loading: read again a few
  // seconds in, and after the address changes. Frames other than the top one
  // report only structured data (their prose is the form's, or an ad's).
  const top = window === window.top;
  let last = '';
  const report = () => {
    let posting;
    try {
      posting = extract(document, location.href, true);
    } catch {
      return;
    }
    if (!posting || (!top && posting.source === 'page')) return;
    const key = `${posting.url}|${posting.title}|${(posting.description || '').length}`;
    if (key === last) return;
    last = key;
    chrome.runtime.sendMessage({ type: 'posting-seen', posting }).catch(() => {});
  };
  for (const ms of [0, 2000, 6000]) setTimeout(report, ms);
  let href = location.href;
  setInterval(() => {
    if (location.href === href) return;
    href = location.href;
    setTimeout(report, 1500);
  }, 1000);
})();
