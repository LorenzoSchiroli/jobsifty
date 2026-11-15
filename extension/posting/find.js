// The job posting for the tab being filled, best first:
//   1. here, structured: JSON-LD or microdata on the page, any frame
//      (Greenhouse embedded in an iframe of the company's page)
//   2. linked: the posting page the form's address points to (Lever, Workable
//      ".../apply", Ashby ".../application", Recruitee ".../c/new", Workday
//      ".../apply/...", Greenhouse's embed iframe), fetched and read
//   3. remembered: the last posting a page of this tab showed (the job page
//      before Apply, the first step of a wizard); a tab opened from another
//      one (Apply opening a new tab) starts with its opener's
//   4. here, prose: the page's text, when it reads like a job description
// The result says how it was read (`source`: json-ld, microdata, page) and
// where it was found (`found`: here, linked, remembered).

const key = (tabId) => `posting:${tabId}`;
const store = chrome.storage.session;

const host = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

// The last posting seen wins, except that prose read off a page never replaces
// structured data seen on the same site: that is a later step of the same
// application, whose text (a privacy notice, long questions) is not the job.
async function remember(tabId, posting) {
  const kept = (await store.get(key(tabId)))[key(tabId)];
  if (kept && kept.source !== 'page' && posting.source === 'page' && host(kept.url) === host(posting.url)) return;
  await store.set({ [key(tabId)]: posting });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'posting-seen' && sender.tab) {
    remember(sender.tab.id, msg.posting);
  } else if (msg.type === 'posting') {
    findPosting(msg.tabId).then(reply, (e) => reply({ error: String(e) }));
    return true; // reply is async
  }
});

chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab.openerTabId == null) return;
  const kept = (await store.get(key(tab.openerTabId)))[key(tab.openerTabId)];
  if (kept) await store.set({ [key(tab.id)]: kept });
});

chrome.tabs.onRemoved.addListener((tabId) => store.remove(key(tabId)));

// The posting page of an application form's address, or null.
export function postingUrl(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (/(^|\.)greenhouse\.io$/.test(u.hostname) && u.pathname.includes('/embed/job_app')) {
    const board = u.searchParams.get('for');
    const id = u.searchParams.get('token');
    return board && id ? `https://job-boards.greenhouse.io/${board}/jobs/${id}` : null;
  }
  const path = u.pathname
    .replace(/\/(applications\/new|c\/new)\/?$/i, '')
    .replace(/\/(apply|application|apply-now|bewerben|bewerbung)(\/.*)?$/i, '');
  if (path === u.pathname || path.length < 2) return null;
  u.pathname = path;
  u.hash = '';
  return u.href;
}

// The posting page the form's address points to, fetched and read; null if none.
async function linkedPosting(tabId, reads) {
  for (const url of new Set(reads.map((r) => postingUrl(r.url)).filter(Boolean))) {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) continue;
      const html = await res.text();
      // the service worker has no DOM: the page's top frame parses it
      const [out] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (h, u) => globalThis.__posting?.parse(h, u) ?? null,
        args: [html, url],
      });
      if (out?.result) return { ...out.result, found: 'linked' };
    } catch {
      // unreachable or not a posting: try the next one
    }
  }
  return null;
}

const length = (p) => (p?.description || '').length;
const sameTitle = (a, b) => a.title?.toLowerCase().trim() === b.title?.toLowerCase().trim();
const SHORT = 1000; // a structured description shorter than this may be a teaser

export async function findPosting(tabId) {
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => globalThis.__posting?.read() ?? null,
  });
  const reads = frames.sort((a, b) => (a.frameId === 0 ? -1 : b.frameId === 0 ? 1 : 0))
    .map((f) => f.result).filter(Boolean);

  const here = reads.map((r) => r.posting).filter(Boolean);
  const structured = here.find((p) => p.source !== 'page');
  if (structured && length(structured) >= SHORT) return { ...structured, found: 'here' };

  const linked = await linkedPosting(tabId, reads);
  let kept = (await store.get(key(tabId)))[key(tabId)];
  if (kept) kept = { ...kept, found: kept.url === here[0]?.url ? 'here' : 'remembered' };

  // a teaser on the form's page (a short JSON-LD description): the same job's
  // full text, from its posting page or an earlier page, when there is one
  if (structured) {
    return [linked, kept].filter((p) => p && sameTitle(p, structured))
      .reduce((best, p) => (length(p) > 1.5 * length(best) ? p : best), { ...structured, found: 'here' });
  }
  // what the tab remembers comes before the prose on screen: a page that reads
  // like a posting is remembered when it loads, unless it is a later step of
  // an application whose posting had structured data (remember)
  return linked || kept || (here[0] ? { ...here[0], found: 'here' } : null);
}
