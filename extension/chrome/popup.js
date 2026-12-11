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

const desktopTokenInput = document.getElementById('desktop-token');
const desktopState = document.getElementById('desktop-state');
const saveDesktopButton = document.getElementById('save-desktop');
const clearDesktopButton = document.getElementById('clear-desktop');

async function loadDesktopPairing() {
  const stored = await chrome.storage.local.get(['desktopPairingToken']);
  if (typeof stored.desktopPairingToken === 'string' && stored.desktopPairingToken.length >= 64) {
    desktopTokenInput.placeholder = 'A pairing token is saved in this extension';
    desktopState.textContent = 'Desktop companion is paired. Token hidden.';
  }
}

saveDesktopButton.addEventListener('click', async () => {
  const token = desktopTokenInput.value.trim();
  if (!/^[a-f0-9]{64,}$/i.test(token)) {
    desktopState.textContent = 'Paste the 64-character hexadecimal token from the Windows companion.';
    return;
  }
  saveDesktopButton.disabled = true;
  try {
    const response = await fetch('http://127.0.0.1:47474/v1/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'desktop_get_system_info', args: {} }),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.message || 'Desktop pairing check failed.');
    await chrome.storage.local.set({ desktopPairingToken: token });
    desktopTokenInput.value = '';
    desktopState.textContent = 'Paired with ' + (result.os || 'Windows') + ' desktop companion. Token hidden.';
  } catch (error) {
    desktopState.textContent = error instanceof Error ? error.message : 'Could not pair desktop companion.';
  } finally {
    saveDesktopButton.disabled = false;
  }
});

clearDesktopButton.addEventListener('click', async () => {
  await chrome.storage.local.remove(['desktopPairingToken']);
  desktopTokenInput.value = '';
  desktopState.textContent = 'Desktop pairing removed from this extension.';
});

void loadDesktopPairing();
