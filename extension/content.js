// Eyes and hands. Runs in every frame.
//   scan()       -> the form as a list of fields (label, kind, options)
//   fill(values) -> writes each value into its field, reports what stuck
// The service worker (background.js) collects the scans of all frames,
// picks a value per field and sends the values back here.
(() => {
  if (globalThis.__autofill) return;

  const registry = new Map(); // field id -> { kind, el, els }
  const ids = new WeakMap(); // element -> field id, stable across scans
  let seq = 0;

  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'search', 'password']);
  const CONTROLS = 'input, select, textarea, [role="combobox"], button[aria-haspopup="listbox"]';
  const CHROME = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"], [role="search"], ' +
    '[id*="cookie" i], [class*="cookie" i], [id*="onetrust" i], [id*="cybot" i], [id*="usercentrics" i]';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  // Shadow DOM: some forms build each field as a web component whose input
  // lives in the component's shadow root (SmartRecruiters, AFAS). Queries look
  // into open shadow roots, in page order, and walking up crosses out of them.
  function deepAll(sel, root = document, out = []) {
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(sel)) out.push(el);
      if (el.shadowRoot) deepAll(sel, el.shadowRoot, out);
    }
    return out;
  }
  const up = (el) => el.parentElement || el.getRootNode().host || null;
  const closest = (el, sel) => {
    for (let x = el; x; x = up(x)) if (x.matches(sel)) return x;
    return null;
  };
  const within = (box, el) => {
    for (let x = el; x; x = up(x)) if (x === box) return true;
    return false;
  };
  const byId = (el, id) => (el.getRootNode().getElementById?.(id)) || document.getElementById(id);
  // events a user's typing or clicking fires leave the shadow root (composed)
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));

  let controls = []; // the visible fields of the current scan

  // ---------------------------------------------------------------- reading

  function visible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  }

  // Radios, checkboxes and file inputs are often hidden behind a styled label
  // or button: they count as visible when something around them is.
  function shown(el) {
    if (visible(el)) return true;
    if (['radio', 'checkbox', 'file'].includes(el.type)) {
      if ([...(el.labels || [])].some(visible)) return true;
      const p = up(el);
      return visible(p) || Boolean(p && visible(up(p)));
    }
    return false;
  }

  function isControl(el) {
    // site chrome, cookie banners and job search are not the application form
    if (closest(el, CHROME)) return false;
    if (el.matches('input')) return !SKIP_TYPES.has(el.type) && !el.disabled;
    if (el.matches('textarea')) return !el.disabled && !/recaptcha|captcha/i.test(el.name + el.id);
    return true;
  }

  // Text inside `root` that does not belong to any of `exclude` (the field
  // itself, its options, their labels, other fields' widgets).
  // Components' shadow roots are read too (a label drawn by the component).
  // Button text is an action ("Attach", "Yes"), not the question.
  const NO_TEXT = 'script, style, button, option, [role="listbox"], [role="option"]';
  function textOutside(root, exclude) {
    const parts = [];
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) {
          if (visible(n.parentElement)) parts.push(n.textContent);
        } else if (n.nodeType === Node.ELEMENT_NODE && !n.matches(NO_TEXT) && !exclude.includes(n)) {
          if (n.shadowRoot) walk(n.shadowRoot);
          walk(n);
        }
      }
    };
    if (!closest(root, NO_TEXT)) walk(root);
    return clean(parts.join(' ')).slice(0, 200);
  }

  const byIds = (el, ids) =>
    clean((ids || '').split(/\s+/).map((id) => (id && byId(el, id)?.textContent) || '').join(' '));

  // The question a field (or a group of radios/checkboxes) answers.
  // explicit labels first, then the nearest wrapper text that holds no other field.
  function labelOf(els) {
    const el = els[0];
    if (els.length === 1) {
      const lb = byIds(el, el.getAttribute('aria-labelledby'));
      if (lb) return lb;
      const own = [...(el.labels || [])].map((l) => textOutside(l, [el])).filter(Boolean)[0];
      if (own) return own;
      if (el.getAttribute('aria-label')) return clean(el.getAttribute('aria-label'));
    }
    // a fieldset / ARIA group around this field and nothing else
    const group = closest(el, 'fieldset, [role="radiogroup"], [role="group"]');
    if (group && controls.every((c) => els.includes(c) || !within(group, c))) {
      const legend = group.querySelector('legend');
      const t = (legend && clean(legend.textContent)) || byIds(group, group.getAttribute('aria-labelledby')) ||
        clean(group.getAttribute('aria-label'));
      if (t) return t;
    }
    const exclude = [...els, ...els.flatMap((e) => [...(e.labels || [])])];
    for (let a = up(el), depth = 0; a && depth < 6; a = up(a), depth++) {
      const foreign = controls.some((c) => !els.includes(c) && within(a, c));
      if (foreign) break;
      const t = textOutside(a, exclude);
      if (t) return t;
    }
    return clean(el.getAttribute('placeholder') || el.getAttribute('title') || el.name || el.id);
  }

  const optionLabel = (input) =>
    clean([...(input.labels || [])].map((l) => l.textContent).join(' ')) ||
    clean(input.getAttribute('aria-label')) || input.value;

  const required = (els) =>
    els.some((e) => e.required || e.getAttribute('aria-required') === 'true');

  // Polls until `fn` returns something, or `ms` pass: a menu usually renders
  // in a frame or two, so fixed waits would mostly be wasted.
  async function waitFor(fn, ms) {
    const end = performance.now() + ms;
    for (;;) {
      const v = fn();
      if (v || performance.now() > end) return v;
      await sleep(16);
    }
  }

  // Custom dropdowns (react-select & co) render their options only while open,
  // and only one can be open at a time: they are the part that goes one by one.
  // Returns a finder for this dropdown's menu: the one it points to
  // (aria-controls / aria-owns), else a menu that appeared since it was opened,
  // never the previous dropdown's menu that is still closing.
  async function openCombo(el) {
    const before = new Set(visibleListboxes());
    const menu = () => {
      for (const id of [el.getAttribute('aria-controls'), el.getAttribute('aria-owns')]) {
        const lb = id && byId(el, id);
        if (lb && visible(lb)) return lb;
      }
      return visibleListboxes().find((lb) => !before.has(lb)) || null;
    };
    const ready = () => (optionsIn(menu()).length ? menu() : null);
    el.focus({ preventScroll: true });
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true, composed: true }));
    if (!(await waitFor(ready, 150))) {
      press(el);
      await waitFor(ready, 400);
    }
    return menu;
  }

  // Waits until the menu is gone: a dropdown opened while the last one is
  // still closing ignores its ArrowDown (Ashby).
  async function closeCombo(el, menu) {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, composed: true }));
    el.blur();
    await waitFor(() => !menu(), 300);
  }

  // Option text as shown: textContent would add hidden text (a flag icon's <title>).
  const optionText = (o) => clean(o.innerText || o.textContent);

  const visibleListboxes = () => deepAll('[role="listbox"]').filter(visible);

  const optionsIn = (lb) =>
    lb ? deepAll('[role="option"]', lb).filter(visible) : [];

  const comboOptions = new WeakMap(); // dropdown -> its options, so a re-read never reopens it

  async function scan() {
    registry.clear();
    const fields = [];
    const seen = new Set();
    const add = (kind, els, options) => {
      const id = ids.get(els[0]) || `f${++seq}`;
      ids.set(els[0], id);
      els.forEach((e) => seen.add(e));
      registry.set(id, { kind, el: els[0], els });
      const f = { id, kind, label: labelOf(els), required: required(els) };
      const hint = clean(els[0].getAttribute('placeholder'));
      if (hint && hint !== f.label) f.placeholder = hint; // formats: "+XX XXX XXX", "DD.MM.YYYY"
      if (options) f.options = options;
      fields.push(f);
    };

    const combos = [];
    controls = deepAll(CONTROLS).filter((el) => isControl(el) && shown(el));
    for (const el of controls) {
      if (seen.has(el)) continue;
      const type = el.type;

      if (el.matches('input') && (type === 'radio' || type === 'checkbox')) {
        let group = el.name
          ? controls.filter((x) => x.type === type && x.name === el.name && x.form === el.form)
          : [el];
        const box = closest(el, 'fieldset, [role="group"]');
        if (group.length === 1 && box) {
          const inside = controls.filter((c) => within(box, c));
          if (inside.every((c) => c.type === type)) group = inside;
        }
        if (type === 'checkbox' && group.length === 1) add('checkbox', group);
        else add(type === 'radio' ? 'radio' : 'checkboxes', group, group.map(optionLabel));
      } else if (el.matches('select')) {
        const options = [...el.options].filter((o) => o.value !== '' && !o.disabled).map((o) => clean(o.text));
        add(el.multiple ? 'multiselect' : 'select', [el], options);
      } else if (el.matches('[role="combobox"], button[aria-haspopup="listbox"]')) {
        const options = comboOptions.get(el) || [];
        add('combobox', [el], options); // options filled in below
        if (!comboOptions.has(el)) combos.push([el, options]);
      } else if (el.matches('textarea')) {
        add('textarea', [el]);
      } else {
        add(type || 'text', [el]); // text, email, tel, url, number, date, file, ...
      }
    }

    // Everything above was read in one pass; the dropdowns not read before
    // need opening, one at a time.
    for (const [el, options] of combos) {
      const menu = await openCombo(el);
      options.push(...optionsIn(menu()).map(optionText).slice(0, 300));
      await closeCombo(el, menu);
      comboOptions.set(el, options);
    }
    return fields;
  }

  // ---------------------------------------------------------------- writing

  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus({ preventScroll: true });
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    fire(el, 'input');
    fire(el, 'change');
  }

  function press(el) {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window }));
    }
  }

  // Custom radios/checkboxes keep their state on an ARIA wrapper (role="radio")
  // and may ignore a click on the hidden input: then check(retry=true) presses
  // the wrapper (Workable needs the click first, then the wrapper).
  const wrapperOf = (el) => closest(el, '[role="radio"], [role="checkbox"], [role="switch"]');
  const isOn = (el) => el.checked || wrapperOf(el)?.getAttribute('aria-checked') === 'true';

  function toggle(el, on) {
    if (isOn(el) !== on) el.click();
    return (retry) => {
      if (isOn(el) === on) return true;
      if (retry && wrapperOf(el)) press(wrapperOf(el));
      return false;
    };
  }

  const norm = (s) => clean(s).toLowerCase();
  const pick = (candidates, value, textOf) =>
    candidates.find((c) => norm(textOf(c)) === norm(value)) ||
    candidates.find((c) => norm(textOf(c)).includes(norm(value)));

  // A one-page PDF standing in for the CV until real files come from the user.
  const PDF = Uint8Array.from(atob('JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAzNyA+PgpzdHJlYW0KQlQgL0YxIDE4IFRmIDcyIDcyMCBUZCAoY3YucGRmKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDEgMDAwMDAgbiAKMDAwMDAwMDMyOCAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjM5OAolJUVPRg=='), (c) => c.charCodeAt(0));

  // Each writer acts at once and returns a check, run once the page has
  // re-rendered (check(true) may retry a toggle). Only dropdowns wait (for their menu).
  const writers = {
    text(f, v) {
      setValue(f.el, String(v));
      f.el.blur();
      return () => f.el.value !== ''; // sites reformat (phone numbers), so: did something stick
    },
    select(f, v) {
      const opt = pick([...f.el.options], v, (o) => o.text);
      if (!opt) return () => false;
      f.el.value = opt.value;
      fire(f.el, 'input');
      fire(f.el, 'change');
      return () => f.el.value === opt.value;
    },
    multiselect(f, v) {
      const wanted = [].concat(v).map(norm);
      for (const o of f.el.options) o.selected = wanted.includes(norm(o.text));
      fire(f.el, 'change');
      return () => true;
    },
    radio(f, v) {
      const el = pick(f.els, v, optionLabel);
      return el ? toggle(el, true) : () => false;
    },
    checkboxes(f, v) {
      const wanted = [].concat(v).map(norm);
      const checks = f.els.map((el) => toggle(el, wanted.includes(norm(optionLabel(el)))));
      return (retry) => checks.map((c) => c(retry)).every(Boolean);
    },
    checkbox(f, v) {
      return toggle(f.el, Boolean(v));
    },
    file(f, v) {
      const dt = new DataTransfer();
      dt.items.add(new File([PDF], typeof v === 'string' ? v : 'cv.pdf', { type: 'application/pdf' }));
      f.el.files = dt.files;
      fire(f.el, 'input');
      fire(f.el, 'change');
      return () => f.el.files.length === 1;
    },
    // A dropdown: open it, click the option (typed search: type, take a suggestion).
    async combobox(f, v) {
      const el = f.el;
      const menu = await openCombo(el);
      let opt = pick(optionsIn(menu()), v, optionText);
      if (!opt && el.matches('input')) {
        setValue(el, String(v));
        const opts = (await waitFor(() => optionsIn(menu()).length && optionsIn(menu()), 3000)) || [];
        opt = pick(opts, v, optionText) || opts[0];
      }
      if (!opt) {
        await closeCombo(el, menu);
        return () => false;
      }
      press(opt);
      return () => true;
    },
  };

  // Native fields first, all at once; then dropdowns, one at a time (only one
  // menu can be open); files last (an upload can start a resume parser that
  // rewrites the other fields). Then one check of everything.
  const ORDER = { combobox: 1, file: 2 };

  async function fill(values) {
    const items = Object.entries(values)
      .map(([id, v]) => ({ id, f: registry.get(id), v }))
      .filter((it) => it.f && it.v !== undefined && it.v !== null)
      .sort((a, b) => (ORDER[a.f.kind] || 0) - (ORDER[b.f.kind] || 0));
    for (const it of items) {
      try {
        it.check = await (writers[it.f.kind] || writers.text)(it.f, it.v);
      } catch (e) {
        it.error = String(e);
        it.check = () => false;
      }
    }
    await sleep(50);
    for (const it of items) it.ok = it.check(true);
    if (items.some((it) => !it.ok)) {
      await sleep(50); // a toggle retried on its ARIA wrapper
      for (const it of items) it.ok = it.ok || it.check(false);
    }
    return items.map((it) => ({ id: it.id, ok: it.ok, ...(it.error && { error: it.error }) }));
  }

  globalThis.__autofill = { scan, fill };
})();
