// A job description as readable text: one line per block, "- " before list
// items, a blank line before headings, and job-board clutter (Apply / Share
// buttons, form labels, menus, the same line twice: mobile and desktop
// copies) dropped.
//   fromNode(el)   -> the text of a live element (or of a parsed document)
//   fromHtml(html) -> the text of an HTML string (JSON-LD descriptions)
(() => {
  if (globalThis.__postingText) return;

  const SKIP = 'script, style, noscript, template, svg, img, picture, video, audio, iframe, canvas, ' +
    'button, select, option, textarea, input, label, form, nav, [role="navigation"], [role="button"], ' +
    '[hidden], [aria-hidden="true"]';
  const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE', 'HEADER', 'FOOTER', 'UL', 'OL', 'LI',
    'DL', 'DT', 'DD', 'TABLE', 'TR', 'BLOCKQUOTE', 'PRE', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'HR',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const HEADING = /^H[1-6]$/;
  const MAX = 20000;

  // On the rendered page CSS decides what is a block: spans laid out as rows
  // ("Vollzeit" "Graz" side by side) would otherwise run together.
  const isBlock = (n) => BLOCK.has(n.tagName) ||
    (n.ownerDocument === document && /^(block|flex|grid|list-item|table)/.test(getComputedStyle(n).display));
  // <p><strong>Your profile</strong></p>: a heading in all but name
  const boldLine = (n) => n.tagName === 'P' && n.children.length === 1 && /^(STRONG|B)$/.test(n.children[0].tagName) &&
    n.textContent.trim() === n.children[0].textContent.trim();

  // Short lines that are controls or page furniture, not the job.
  const CLUTTER = new RegExp('^(apply( now| for this (job|position|role))?|apply here|share( this (job|position))?|' +
    'save( job)?|save for later|back( to (all )?(jobs|results|search))?|print|tweet|copy link|email this job|' +
    'jetzt bewerben|bewerben|jetzt online bewerben|teilen|diesen job teilen|merken|zurück|drucken|postuler|partager|' +
    'solliciteer( nu)?|delen|candidati|candidatar(se)?|aplicar|compartir|read more|show more|mehr anzeigen)$', 'i');
  const BULLET = /^[•·▪●◦■□►▶✓✔➢➤→*–—-]\s*/;

  function tidy(lines) {
    const out = [];
    const seen = new Set();
    for (let line of lines) {
      if (line === '') {
        if (out.length && out[out.length - 1] !== '') out.push('');
        continue;
      }
      line = line.replace(BULLET, '- ');
      const words = line.replace(/[^\p{L}\p{N} ]/gu, '').trim();
      if (!words || CLUTTER.test(words)) continue;
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(line);
    }
    while (out[out.length - 1] === '') out.pop();
    const text = out.join('\n');
    return text.length > MAX ? `${text.slice(0, MAX)}…` : text;
  }

  function fromNode(root) {
    const lines = [];
    let line = '';
    let bullet = ''; // a list item's "- ", for its first line (its text may sit in a <p>)
    const flush = () => {
      const t = line.replace(/\s+/g, ' ').trim();
      if (t) {
        lines.push(bullet + t);
        bullet = '';
      }
      line = '';
    };
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) {
          line += n.textContent;
          continue;
        }
        if (n.nodeType !== Node.ELEMENT_NODE || n.matches(SKIP)) continue;
        const tag = n.tagName;
        if (tag === 'BR') {
          flush();
          continue;
        }
        const block = isBlock(n);
        if (block) flush();
        // two elements side by side ("<span>Vollzeit</span><span>Graz</span>"):
        // separate words, whatever CSS puts between them
        else if (n.previousSibling?.nodeType === Node.ELEMENT_NODE && /\S$/.test(line)) line += ' ';
        if (HEADING.test(tag) || boldLine(n)) lines.push('');
        if (tag === 'LI') bullet = '- ';
        if (n.shadowRoot) walk(n.shadowRoot);
        walk(n);
        if (block) flush();
      }
    };
    walk(root);
    flush();
    return tidy(lines);
  }

  // Plain text, sometimes markdown ("## Your role", "**Skills**", "* Python").
  const fromPlain = (s) => tidy(s.split('\n').map((l) => {
    const heading = /^#{1,6}\s/.test(l);
    l = l.replace(/^#{1,6}\s+/, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
    return heading ? ['', l] : [l];
  }).flat());

  function fromHtml(html) {
    const parse = (s) => new DOMParser().parseFromString(s, 'text/html').body;
    html = (html || '').replace(/\\n/g, '\n'); // "\n" written out in the JSON's text
    let body = parse(html);
    if (!body.querySelector('*')) {
      // escaped once more ("&lt;p&gt;Your role"): the decoded text is the markup
      if (/<[a-z][^>]*>/i.test(body.textContent)) body = parse(body.textContent);
      // plain text: its line breaks are the structure
      else return fromPlain(body.textContent);
    }
    return fromNode(body);
  }

  globalThis.__postingText = { fromNode, fromHtml };
})();
