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
    const ok = report.results.filter((r) => r.ok).length;
    status.textContent = report.fields.length ? `Filled ${ok}/${report.fields.length}` : 'No form here';
  } catch (e) {
    console.error('[autofill]', e);
    status.textContent = 'Autofill failed';
  } finally {
    button.disabled = false;
    button.textContent = 'Autofill';
    status.classList.remove('busy');
  }
});
