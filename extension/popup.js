document.documentElement.lang = chrome.i18n.getUILanguage();
for (const id of ['skipLabel', 'skipHelp', 'muteLabel', 'muteHelp']) {
  document.getElementById(id).textContent = chrome.i18n.getMessage(id);
}

const error = document.querySelector('[role="alert"]');
const inputs = document.querySelectorAll('input');
const statusLine = document.getElementById('skipStatus');
async function showSkipStatus() {
  statusLine.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const state = await chrome.tabs.sendMessage(tab.id, { type: 'skipStatus' });
    if (state && document.getElementById('enabled').checked) {
      statusLine.textContent = chrome.i18n.getMessage(state);
      statusLine.hidden = false;
    }
  } catch {
    // Tabs without a YouTube content script have no receiver.
  }
}

function showError() {
  error.textContent = chrome.i18n.getMessage('error');
  error.hidden = false;
}

chrome.storage.local.get({ enabled: true, muteAds: false }).then(values => {
  for (const input of inputs) {
    input.checked = values[input.id];
    input.disabled = false;
    input.addEventListener('change', async () => {
      statusLine.hidden = true;
      input.disabled = true;
      try {
        await chrome.storage.local.set({ [input.id]: input.checked });
        error.hidden = true;
      } catch {
        input.checked = !input.checked;
        showError();
      } finally {
        input.disabled = false;
      }
    });
  }
  showSkipStatus();
}).catch(showError);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const input of inputs) {
    if (changes[input.id]) input.checked = changes[input.id].newValue ?? (input.id === 'enabled');
  }
});
