// Read -> pick -> write. Scans every frame of the tab (application forms often
// sit in an iframe), picks a value per field, writes the values back frame by
// frame. A write can reveal new fields ("If yes, ...", a survey shown after a
// country is picked), so it reads again and fills only what is new, a few rounds.

const ROUNDS = 3;

// From the toolbar popup (or try.py): fill the given tab.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type !== 'autofill') return;
  run(msg.tabId, msg.noFiles).then(
    (report) => {
      console.log('[autofill] report', report);
      reply(report);
    },
    (e) => reply({ error: String(e) }),
  );
  return true; // reply is async
});

// Tells the popup the current step; nobody may be listening (popup closed).
const progress = (tabId, step) => chrome.runtime.sendMessage({ type: 'progress', tabId, step }).catch(() => {});

async function run(tabId, noFiles = false) {
  const fields = [];
  const values = {};
  const results = [];
  const key = (f) => `${f.frameId}:${f.id}`;
  // A field counts as done by element, or by question: sites swap in a fresh
  // <input type=file> after an upload, which must not be uploaded to again.
  const question = (f) => `${f.frameId}|${f.kind}|${f.label}`;
  const done = new Set();

  for (let round = 0; round < ROUNDS; round++) {
    // 1. read
    progress(tabId, 'Reading…');
    const scans = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => globalThis.__autofill?.scan() ?? [],
    });
    const fresh = scans
      .flatMap((s) => (s.result || []).map((f) => ({ ...f, frameId: s.frameId })))
      .filter((f) => !done.has(key(f)) && !done.has(question(f)));
    if (!fresh.length) break;

    // 2. pick (the LLM will go here)
    progress(tabId, 'Thinking…');
    for (const f of fresh) {
      done.add(key(f)).add(question(f));
      fields.push(f);
      values[key(f)] = noFiles && f.kind === 'file' ? null : pick(f);
    }

    // 3. write
    progress(tabId, 'Writing…');
    for (const frameId of new Set(fresh.map((f) => f.frameId))) {
      const mine = Object.fromEntries(
        fresh.filter((f) => f.frameId === frameId).map((f) => [f.id, values[key(f)]]),
      );
      const [out] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameId] },
        func: (v) => globalThis.__autofill.fill(v),
        args: [mine],
      });
      results.push(...(out.result || []).map((r) => ({ ...r, frameId })));
    }
  }
  return { fields, values, results };
}

const random = (list) => list[Math.floor(Math.random() * list.length)];

// Plain text boxes often ask for a phone number or a date: dummy text that
// fits the question, by its label. First match wins.
const BY_LABEL = [
  [/e-?mail/i, 'test@example.com'],
  [/phone|telef|mobil|handy|\bcell/i, '+49 151 23456789'],
  [/linkedin|github|website|portfolio|\burl\b/i, 'https://example.com'],
  [/notice|kündigungsfrist/i, '3 months'], // before dates: "notice period? when could you start?"
  [/date|datum|\bstart|beginn|eintritt/i, 'date'],
  [/salary|gehalt|compensation|vergütung/i, '60000'],
  [/first|given|vorname|voornaam|prénom/i, 'Max'],
  [/last|surname|family|nachname|achternaam/i, 'Mustermann'],
  [/name/i, 'Max Mustermann'],
  [/zip|postal|post ?code|\bplz\b/i, '10115'],
  [/city|town|stadt|wohnort|\bort\b|ville|ciudad|città/i, 'Berlin'],
];

// A date as the placeholder spells it ("DD.MM.YYYY", "TT/MM/JJJJ"), else ISO,
// which date pickers that take typing usually reformat.
function date(f) {
  const hint = f.placeholder || '';
  if (!/^[dtmyj]{1,4}([./ -][dtmyj]{1,4}){2}$/i.test(hint)) return '2027-01-15';
  return hint.replace(/[dt]+/gi, '15').replace(/m+/gi, '01').replace(/[yj]+/gi, (y) => (y.length > 2 ? '2027' : '27'));
}

function text(f) {
  const hit = BY_LABEL.find(([re]) => re.test(`${f.label} ${f.placeholder || ''}`));
  if (!hit) return 'test';
  return hit[1] === 'date' ? date(f) : hit[1];
}

// A random option for every choice, dummy text that the input type accepts.
function pick(f) {
  switch (f.kind) {
    case 'file': return 'cv.pdf';
    case 'checkbox': return true;
    case 'checkboxes':
    case 'multiselect': return f.options.length ? [random(f.options)] : null;
    case 'select':
    case 'radio': return f.options.length ? random(f.options) : null;
    case 'combobox': return f.options.length ? random(f.options) : 'London'; // typed search
    case 'email': return 'test@example.com';
    case 'tel': return '+49 151 23456789';
    case 'url': return 'https://example.com';
    case 'number': return '1';
    case 'date': return '2027-01-01';
    case 'textarea': return 'Autofill test.';
    default: return text(f);
  }
}
