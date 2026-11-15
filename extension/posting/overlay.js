// The job as autofill read it, in a panel on top of the page (popup's "Show
// job" button). Injected with chrome.scripting.executeScript({func: showJob}),
// so it must not use anything outside itself. A shadow root keeps the page's
// CSS out; the job's text only ever goes in as textContent.
function showJob(job) {
  const ID = 'jobsifty-job-panel';
  document.getElementById(ID)?.remove();

  const host = document.createElement('div');
  host.id = ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    .panel { position: fixed; top: 16px; right: 16px; z-index: 2147483647; box-sizing: border-box;
             width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px); display: flex;
             flex-direction: column; background: #fff; color: #1f2328; border-radius: 10px;
             box-shadow: 0 8px 32px rgba(0,0,0,.25); font: 13px/1.5 system-ui, sans-serif; text-align: left; }
    header { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-bottom: 1px solid #e5e7eb; }
    h2 { font-size: 15px; margin: 0; flex: 1; }
    .meta { color: #57606a; font-weight: 400; font-size: 12px; margin-top: 2px; }
    button { all: unset; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 6px; color: #57606a; }
    button:hover { background: #f3f4f6; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 0; padding: 10px 14px 0; font-size: 12px; }
    dt { color: #57606a; } dd { margin: 0; overflow-wrap: anywhere; }
    pre { margin: 0; padding: 10px 14px 14px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
    .none { color: #b42318; }
  </style>
  <div class="panel" role="dialog" aria-label="Job read by autofill">
    <header><h2></h2><button type="button" title="Close (Esc)">×</button></header>
    <dl></dl>
    <pre></pre>
  </div>`;

  const close = () => {
    host.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  root.querySelector('button').addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);

  const h2 = root.querySelector('h2');
  const desc = job?.description || '';
  h2.textContent = job?.title || 'No job found';
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = job?.error ||
    [job?.found && `found: ${job.found}`, job?.source && `source: ${job.source}`, `${desc.length.toLocaleString()} chars`]
      .filter(Boolean).join(' · ');
  h2.append(meta);

  const dl = root.querySelector('dl');
  const facts = ['company', 'location', 'remote', 'employmentType', 'salary', 'datePosted', 'validThrough', 'url'];
  for (const k of facts) {
    if (job?.[k] == null || job[k] === '') continue;
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = typeof job[k] === 'object' ? JSON.stringify(job[k]) : String(job[k]);
    dl.append(dt, dd);
  }

  const pre = root.querySelector('pre');
  pre.textContent = desc || 'No description read.';
  if (!desc) pre.className = 'none';

  document.documentElement.append(host);
}
