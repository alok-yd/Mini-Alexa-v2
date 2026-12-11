import { normalizeActionCall } from '../../shared/actionRegistry.mjs';
import type { MiniAlexaAction } from '../../shared/actionRegistry.mjs';
import type { ActionOutcome, MediaControlAction } from '../types';
import { getPrivateApiToken, privateApiRequest } from './privateApi';

export interface ClientActionCallbacks {
  onYouTubeSearch: (query: string, autoplay: boolean) => Promise<ActionOutcome>;
  onMediaControl: (action: MediaControlAction) => ActionOutcome;
  onActionLink: (label: string, url: string) => void;
}

export interface ActionExecutionResult {
  success: boolean;
  message: string;
  url?: string;
  data?: Record<string, unknown>;
}

function requestExtension(action: string, args: Record<string, unknown> = {}): Promise<ActionExecutionResult> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    let finished = false;
    const finish = (result: ActionExecutionResult) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('message', listener);
      window.clearTimeout(timeout);
      resolve(result);
    };
    const listener = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const payload = event.data;
      if (payload?.source !== 'mini-alexa-extension' || payload?.type !== 'MINI_ALEXA_EXTENSION_RESPONSE' || payload.requestId !== requestId) return;
      finish(payload.response && typeof payload.response === 'object'
        ? payload.response as ActionExecutionResult
        : { success: false, message: 'The browser extension returned an invalid response.' });
    };
    const timeout = window.setTimeout(() => finish({
      success: false,
      message: 'The Mini Alexa browser extension did not respond. Install it and authorize a website tab from its popup.',
    }), 1_800);
    window.addEventListener('message', listener);
    window.postMessage({
      source: 'mini-alexa-app',
      type: 'MINI_ALEXA_EXTENSION_REQUEST',
      requestId,
      action,
      args,
    }, window.location.origin);
  });
}

/** Run a validated action in the browser environment. Model output is always revalidated. */
export async function executeClientAction(
  name: string,
  input: unknown,
  callbacks: ClientActionCallbacks,
): Promise<ActionExecutionResult> {
  const action = normalizeActionCall(name, input);
  if (!action) return { success: false, message: 'The requested action had invalid or unsupported parameters.' };

  switch (action.name) {
    case 'open_url': {
      const extensionResult = await requestExtension('open_url', action.args);
      if (extensionResult.success) return extensionResult;
      const url = action.args.url;
      const label = new URL(url).hostname;
      callbacks.onActionLink(`Open ${label}`, url);
      return {
        success: true,
        message: `The browser companion is unavailable, so I prepared a safe link to ${label}. Select Open to navigate.`,
        url,
      };
    }
    case 'search_youtube': {
      const result = await callbacks.onYouTubeSearch(action.args.query, action.args.autoplay);
      return { success: result.success, message: result.message, url: result.url };
    }
    case 'control_media': {
      const result = callbacks.onMediaControl(action.args.action as MediaControlAction);
      return { success: result.success, message: result.message, url: result.url };
    }
    case 'set_reminder': {
      const dueAt = Date.now() + action.args.delay_minutes * 60_000;
      if (getPrivateApiToken()) {
        try {
          await privateApiRequest('reminders', {
            method: 'POST',
            body: { task: action.args.task, dueAt: new Date(dueAt).toISOString() },
          });
          return {
            success: true,
            message: `Saved a persistent reminder for “${action.args.task}” at ${new Date(dueAt).toLocaleString()}.`,
          };
        } catch (error) {
          return {
            success: false,
            message: error instanceof Error
              ? `The reminder could not be saved to private storage: ${error.message}`
              : 'The reminder could not be saved to private storage.',
          };
        }
      }
      window.dispatchEvent(new CustomEvent('mini-alexa:create-reminder', {
        detail: { task: action.args.task, dueAt },
      }));
      return {
        success: true,
        message: `Created a local browser reminder for “${action.args.task}”. Connect the Productivity Hub to save reminders persistently across devices.`,
      };
    }
    case 'browser_active_tab':
    case 'browser_list_tabs':
    case 'browser_close_tab':
    case 'browser_switch_tab':
    case 'browser_read_page':
    case 'browser_scroll_page':
    case 'browser_find_text':
    case 'browser_click_text':
    case 'browser_fill_field': {
      const result = await requestExtension(action.name, action.args as Record<string, unknown>);
      if (!result.success && result.message.includes('extension did not respond')) {
        return { ...result, message: 'Browser automation needs the Mini Alexa extension. Install extension/chrome, then authorize the target website from the extension popup.' };
      }
      const data = result as ActionExecutionResult & { title?: string; url?: string; text?: string; headings?: string[]; tabs?: Array<{ title: string; url: string }> };
      if (action.name === 'browser_read_page' && data.success) {
        return {
          success: true,
          message: `Read visible content from ${data.title || 'the authorized webpage'}.`,
          data: { title: data.title || '', url: data.url || '', headings: data.headings || [], text: data.text || '' },
        };
      }
      if (action.name === 'browser_list_tabs' && data.success) {
        return { success: true, message: `Found ${data.tabs?.length || 0} browser tabs.`, data: { tabs: data.tabs || [] } };
      }
      if (action.name === 'browser_active_tab' && data.success) {
        return { success: true, message: `The authorized tab is ${data.title || data.url}.`, data: { title: data.title || '', url: data.url || '' } };
      }
      return result;
    }
    case 'desktop_get_system_info':
    case 'desktop_open_app':
    case 'desktop_open_workspace_path': {
      if (action.name === 'desktop_open_app') {
        const app = action.args.app;
        if (!window.confirm(`Allow Mini Alexa Desktop Companion to launch ${app} on this Windows computer?`)) {
          return { success: false, message: `Launching ${app} was cancelled.` };
        }
      }
      if (action.name === 'desktop_open_workspace_path') {
        const workspacePath = action.args.path;
        if (!window.confirm(`Allow Mini Alexa to open “${workspacePath}” inside your approved Windows workspace?`)) {
          return { success: false, message: 'Opening the workspace item was cancelled.' };
        }
      }
      const result = await requestExtension(action.name, action.args as Record<string, unknown>);
      if (!result.success && result.message.includes('extension did not respond')) {
        return { ...result, message: 'Desktop automation requires the Windows Tauri companion and paired Mini Alexa extension. Start the companion and pair it from the extension popup.' };
      }
      return result;
    }
    default:
      return { success: false, message: 'This action is not available in the browser client.' };
  }
}

export function isClientAction(value: unknown): value is MiniAlexaAction {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { name?: unknown; args?: unknown };
  return Boolean(normalizeActionCall(String(candidate.name || ''), candidate.args));
}
