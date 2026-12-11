const button = document.getElementById('authorize');
const state = document.getElementById('state');

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function refresh() {
  const tab = await currentTab();
  state.textContent = tab?.url ? 'Current tab: ' + (tab.title || tab.url) : 'No active tab found.';
}

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const tab = await currentTab();
    if (!tab?.id || !tab.url) throw new Error('No current website tab is available.');
    const url = new URL(tab.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname === 'mini-alexa-v2.onrender.com' || url.hostname === 'localhost') {
      throw new Error('Open the regular website you want Mini Alexa to control, then reopen this popup.');
    }
    const granted = await chrome.permissions.request({ origins: [url.origin + '/*'] });
    if (!granted) throw new Error('Permission was not granted. Mini Alexa will not access this website.');
    const result = await chrome.runtime.sendMessage({ type: 'AUTHORIZE_ACTIVE_TAB', tabId: tab.id });
    if (!result?.success) throw new Error(result?.message || 'Could not authorize this tab.');
    state.textContent = 'Authorized: ' + (tab.title || url.origin) + '. You can now switch back to Mini Alexa.';
  } catch (error) {
    state.textContent = error instanceof Error ? error.message : 'Permission request failed.';
  } finally {
    button.disabled = false;
  }
});

void refresh();