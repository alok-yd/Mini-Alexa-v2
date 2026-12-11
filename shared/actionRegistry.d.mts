export type MediaActionName = 'play' | 'pause' | 'resume' | 'stop' | 'next' | 'volume_up' | 'volume_down' | 'mute' | 'unmute';
export type BrowserActionName = 'browser_active_tab' | 'browser_list_tabs' | 'browser_close_tab' | 'browser_read_page';
export type DesktopActionName = 'desktop_get_system_info';

export type MiniAlexaAction =
  | { name: 'open_url'; args: { url: string }; requiresClient: true }
  | { name: 'search_youtube'; args: { query: string; autoplay: boolean }; requiresClient: true }
  | { name: 'control_media'; args: { action: MediaActionName }; requiresClient: true }
  | { name: 'set_reminder'; args: { task: string; delay_minutes: number }; requiresClient: true }
  | { name: BrowserActionName; args: Record<string, never>; requiresClient: true }
  | { name: 'browser_switch_tab' | 'browser_scroll_page'; args: { direction: 'next' | 'previous' | 'up' | 'down' }; requiresClient: true }
  | { name: 'browser_find_text'; args: { query: string }; requiresClient: true }
  | { name: 'browser_click_text'; args: { text: string }; requiresClient: true }
  | { name: 'browser_fill_field'; args: { selector: string; value: string }; requiresClient: true }
  | { name: 'list_tasks'; args: Record<string, never>; requiresClient: true }
  | { name: 'create_task'; args: { title: string; description: string; priority: 'low' | 'normal' | 'high'; due_at?: string }; requiresClient: true }
  | { name: 'create_note'; args: { title: string; content: string }; requiresClient: true }
  | { name: 'list_calendar_events'; args: { from?: string; to?: string }; requiresClient: true }
  | { name: 'create_calendar_event'; args: { summary: string; description: string; start: string; end: string }; requiresClient: true }
  | { name: 'create_gmail_draft'; args: { to: string; subject: string; body: string }; requiresClient: true }
  | { name: 'send_gmail_draft'; args: { draft_id: string }; requiresClient: true }
  | { name: 'list_approved_memories'; args: Record<string, never>; requiresClient: true }
  | { name: 'save_approved_memory'; args: { key: string; value: string }; requiresClient: true }
  | { name: 'desktop_get_system_info'; args: Record<string, never>; requiresClient: true }
  | { name: 'desktop_open_app'; args: { app: 'notepad' | 'calculator' | 'chrome' | 'edge' | 'vscode' }; requiresClient: true }
  | { name: 'desktop_open_workspace_path'; args: { path: string }; requiresClient: true };

export declare const ACTION_TOOL_DECLARATIONS: readonly {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}[];

export declare function normalizeActionCall(name: string, input: unknown): MiniAlexaAction | null;
