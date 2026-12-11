const APP_HOSTS = new Set(['mini-alexa-v2.onrender.com', 'localhost', '127.0.0.1']);

function isAppPage(url) {
  try {
    const parsed = new URL(url);
    return APP_HOSTS.has(parsed.hostname) && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

async function getAuthorizedTab() {
  const stored = await chrome.storage.local.get(['authorizedTabId', 'authorizedOrigin']);
  if (!Number.isInteger(stored.authorizedTabId) || typeof stored.authorizedOrigin !== 'string') return null;
  const tab = await chrome.tabs.get(stored.authorizedTabId).catch(() => null);
  if (!tab?.url) return null;
  let origin;
  try { origin = new URL(tab.url).origin; } catch { return null; }
  if (origin !== stored.authorizedOrigin) return null;
  const granted = await chrome.permissions.contains({ origins: [origin + '/*'] });
  return granted ? tab : null;
}

async function authorizeTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab?.url) throw new Error('The selected tab is unavailable.');
  const parsed = new URL(tab.url);
  if (!['http:', 'https:'].includes(parsed.protocol) || isAppPage(tab.url)) {
    throw new Error('Choose a regular website tab, not the Mini Alexa app or a browser settings page.');
  }
  const origin = parsed.origin;
  const granted = await chrome.permissions.contains({ origins: [origin + '/*'] });
  if (!granted) throw new Error('Grant this website permission from the extension popup first.');
  await chrome.storage.local.set({ authorizedTabId: tab.id, authorizedOrigin: origin });
  return { success: true, message: 'This tab is now authorized for Mini Alexa page actions.', tabId: tab.id, title: tab.title, url: tab.url };
}

async function executeInAuthorizedTab(func, args = []) {
  const tab = await getAuthorizedTab();
  if (!tab?.id || !tab.url) {
    return { success: false, code: 'permission_required', message: 'No website tab is authorized. Open the extension popup on the page and choose “Authorize this tab”.' };
  }
  const origin = new URL(tab.url).origin;
  const granted = await chrome.permissions.contains({ origins: [origin + '/*'] });
  if (!granted) return { success: false, code: 'permission_required', message: 'Website permission has expired. Re-authorize this tab in the extension popup.' };
  await chrome.tabs.update(tab.id, { active: true });
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return results?.[0]?.result ?? { success: false, message: 'The page did not return a result.' };
}

async function callDesktopBridge(action, args = {}) {
  const stored = await chrome.storage.local.get(['desktopPairingToken']);
  const token = stored.desktopPairingToken;
  if (typeof token !== 'string' || token.length < 64) {
    return { success: false, code: 'desktop_not_paired', message: 'Pair the Windows desktop companion from the extension popup first.' };
  }
  let response;
  try {
    response = await fetch('http://127.0.0.1:47474/v1/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ action, args }),
      cache: 'no-store',
    });
  } catch {
    return { success: false, code: 'desktop_offline', message: 'The Windows desktop companion is not running or the local bridge is unreachable.' };
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) return { success: false, message: payload.message || 'The desktop companion rejected this action.' };
  return payload;
}

async function executeAction(action, args) {
  switch (action) {
    case 'desktop_get_system_info':
      return callDesktopBridge(action, {});
    case 'desktop_open_app':
    case 'desktop_open_workspace_path':
      return callDesktopBridge(action, args);
    case 'open_url': {
      const url = new URL(String(args.url || ''));
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Only public HTTP and HTTPS URLs are allowed.');
      const tab = await chrome.tabs.create({ url: url.toString(), active: true });
      return { success: true, message: 'Opened the requested website in a new browser tab.', tabId: tab.id, url: tab.url };
    }
    case 'browser_list_tabs': {
      const tabs = await chrome.tabs.query({});
      return { success: true, tabs: tabs.filter((tab) => tab.id && tab.url).map((tab) => ({ id: tab.id, title: (tab.title || '').slice(0, 180), url: tab.url })).slice(0, 40) };
    }
    case 'browser_active_tab': {
      const tab = await getAuthorizedTab();
      return tab ? { success: true, title: tab.title || '', url: tab.url || '' } : { success: false, code: 'permission_required', message: 'Authorize a website tab from the extension popup first.' };
    }
    case 'browser_close_tab': {
      const tab = await getAuthorizedTab();
      if (!tab?.id) return { success: false, code: 'permission_required', message: 'Authorize a website tab before closing it.' };
      const confirmation = await executeInAuthorizedTab(() => window.confirm('Mini Alexa is requesting to close this tab. Do you approve?'));
      if (!confirmation?.success && confirmation !== true) return { success: false, message: 'Tab close was cancelled or could not be confirmed.' };
      await chrome.tabs.remove(tab.id);
      await chrome.storage.local.remove(['authorizedTabId', 'authorizedOrigin']);
      return { success: true, message: 'Closed the authorized tab.' };
    }
    case 'browser_switch_tab': {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabs = (await chrome.tabs.query({ currentWindow: true })).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (tabs.length < 2 || !active?.id) return { success: false, message: 'There is no other tab to switch to.' };
      const index = tabs.findIndex((tab) => tab.id === active.id);
      const direction = args.direction === 'previous' ? -1 : 1;
      const next = tabs[(index + direction + tabs.length) % tabs.length];
      await chrome.tabs.update(next.id, { active: true });
      return { success: true, message: 'Switched browser tab.', title: next.title || '', url: next.url || '' };
    }
    case 'browser_read_page':
      return executeInAuthorizedTab(() => ({
        success: true,
        title: document.title,
        url: location.href,
        headings: Array.from(document.querySelectorAll('h1,h2,h3')).slice(0, 30).map((node) => node.textContent?.trim()).filter(Boolean),
        text: (document.body?.innerText || '').slice(0, 12000),
        note: 'Only visible page text was read. Password and hidden field values were not accessed.',
      }));
    case 'browser_scroll_page':
      return executeInAuthorizedTab((direction) => {
        window.scrollBy({ top: (direction === 'up' ? -1 : 1) * Math.max(400, window.innerHeight * 0.8), behavior: 'smooth' });
        return { success: true, message: direction === 'up' ? 'Scrolled up.' : 'Scrolled down.' };
      }, [args.direction]);
    case 'browser_find_text':
      return executeInAuthorizedTab((query) => {
        const found = window.find(query, false, false, true, false, true, false);
        return { success: found, message: found ? 'Found the requested text and moved to it.' : 'That text was not found on this page.' };
      }, [args.query]);
    case 'browser_click_text':
      return executeInAuthorizedTab((requestedText) => {
        const candidates = Array.from(document.querySelectorAll('a,button,[role="button"]'))
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            const text = (node.textContent || '').trim().replace(/\s+/g, ' ');
            return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
              && text.toLowerCase() === requestedText.toLowerCase()
              && !(node instanceof HTMLButtonElement && node.type === 'submit');
          });
        if (candidates.length !== 1) return { success: false, message: candidates.length ? 'More than one visible element matches. Use a more specific label.' : 'No unique visible button or link matched that text.' };
        if (!window.confirm('Mini Alexa wants to click “' + requestedText + '”. Continue?')) return { success: false, message: 'Click cancelled by the user.' };
        candidates[0].click();
        return { success: true, message: 'Clicked the confirmed page element.' };
      }, [args.text]);
    case 'browser_fill_field':
      return executeInAuthorizedTab((selector, value) => {
        let field;
        try { field = document.querySelector(selector); } catch { return { success: false, message: 'The CSS selector is invalid.' }; }
        if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return { success: false, message: 'The selector must identify a visible text input, textarea or select element.' };
        const type = field instanceof HTMLInputElement ? field.type.toLowerCase() : '';
        const rect = field.getBoundingClientRect();
        if (type === 'password' || ['hidden', 'file', 'submit', 'button'].includes(type) || field.disabled || rect.width === 0 || rect.height === 0) {
          return { success: false, message: 'That field is protected, disabled or not visible.' };
        }
        if (!window.confirm('Mini Alexa wants to fill the selected field. This will not submit the form. Continue?')) return { success: false, message: 'Field fill cancelled by the user.' };
        const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value');
        if (descriptor?.set) descriptor.set.call(field, value);
        else field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        return { success: true, message: 'Filled the selected field. The form was not submitted.' };
      }, [args.selector, args.value]);
    default:
      return { success: false, code: 'unsupported_action', message: 'This browser action is not supported.' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'AUTHORIZE_ACTIVE_TAB') {
    if (sender.id !== chrome.runtime.id) return false;
    authorizeTab(Number(message.tabId)).then(sendResponse).catch((error) => sendResponse({ success: false, message: error.message }));
    return true;
  }

  if (message?.type !== 'MINI_ALEXA_EXECUTE') return false;
  if (!sender.tab?.url || !isAppPage(sender.tab.url) || sender.frameId !== 0) {
    sendResponse({ success: false, code: 'origin_denied', message: 'Only the configured Mini Alexa app origin can request browser actions.' });
    return false;
  }
  executeAction(String(message.action || ''), message.args || {})
    .then(sendResponse)
    .catch((error) => sendResponse({ success: false, message: error instanceof Error ? error.message : 'Browser action failed.' }));
  return true;
});