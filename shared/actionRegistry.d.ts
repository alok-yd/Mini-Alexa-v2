export type MediaActionName = 'play' | 'pause' | 'resume' | 'stop' | 'next' | 'volume_up' | 'volume_down' | 'mute' | 'unmute';

export type MiniAlexaAction =
  | { name: 'open_url'; args: { url: string }; requiresClient: true }
  | { name: 'search_youtube'; args: { query: string; autoplay: boolean }; requiresClient: true }
  | { name: 'control_media'; args: { action: MediaActionName }; requiresClient: true }
  | { name: 'set_reminder'; args: { task: string; delay_minutes: number }; requiresClient: true };

export declare const ACTION_TOOL_DECLARATIONS: readonly {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}[];

export declare function normalizeActionCall(name: string, input: unknown): MiniAlexaAction | null;
