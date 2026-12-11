import { normalizeActionCall } from '../../shared/actionRegistry.mjs';
import type { MiniAlexaAction } from '../../shared/actionRegistry.mjs';
import type { ActionOutcome, MediaControlAction } from '../types';

export interface ClientActionCallbacks {
  onYouTubeSearch: (query: string, autoplay: boolean) => Promise<ActionOutcome>;
  onMediaControl: (action: MediaControlAction) => ActionOutcome;
  onActionLink: (label: string, url: string) => void;
}

export interface ActionExecutionResult {
  success: boolean;
  message: string;
  url?: string;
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
      const url = action.args.url;
      const label = new URL(url).hostname;
      callbacks.onActionLink(`Open ${label}`, url);
      return { success: true, message: `Prepared a safe link to ${label}. Select Open to navigate.`, url };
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
      window.dispatchEvent(new CustomEvent('mini-alexa:create-reminder', {
        detail: { task: action.args.task, dueAt },
      }));
      return {
        success: true,
        message: `Created a browser reminder for “${action.args.task}”. It will notify while this browser app is active.`,
      };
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
