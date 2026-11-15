// The toolbar popup: one button that fills the form in the active tab, and a
// line that follows the steps (background.js sends them) and shows the result.
const button = document.getElementById('autofill');
const status = document.getElementById('status');
let tabId;

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'progress' && msg.tabId === tabId) status.textContent = msg.step;
});

button.addEventListener('click', async () => {
  button.disabled = true;
  button.textContent = 'Filling…';
  status.textContent = '';
  status.classList.add('busy');
  try {
    [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
    const report = await chrome.runtime.sendMessage({ type: 'autofill', tabId });
    if (report.error) throw new Error(report.error);
    const { fields, results } = report.form;
    const ok = results.filter((r) => r.ok).length;
    status.textContent = fields.length ? `Filled ${ok}/${fields.length}` : 'No form here';
    if (report.job?.title) status.textContent += ` · ${report.job.title}`;
  } catch (e) {
    console.error('[autofill]', e);
    status.textContent = 'Autofill failed';
  } finally {
    button.disabled = false;
    button.textContent = 'Autofill';
    status.classList.remove('busy');
  }
});

// The job autofill would use, shown in a panel on the page (posting/overlay.js).
const showButton = document.getElementById('show-job');
showButton.addEventListener('click', async () => {
  showButton.disabled = true;
  try {
    const [{ id }] = await chrome.tabs.query({ active: true, currentWindow: true });
    const job = await chrome.runtime.sendMessage({ type: 'posting', tabId: id });
    await chrome.scripting.executeScript({ target: { tabId: id }, func: showJob, args: [job] });
    window.close();
  } catch (e) {
    console.error('[autofill]', e);
    status.textContent = 'Could not show the job';
  } finally {
    showButton.disabled = false;
  }
});
