export type AssistantStatus = 'ready' | 'connecting' | 'connected' | 'listening' | 'speaking' | 'error';
export type SynthesisEngine = 'gemini' | 'browser';

export interface AvatarSettings {
  isActive: boolean;
  synthEngine: SynthesisEngine;
  voiceName: string;
  vocalSpeed: number;
  language: string;
  portraitId: string | null;
  videoId: string | null;
  portraitName: string | null;
  videoName: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  createdAt: number;
  actionUrl?: string;
}

export interface ReminderItem {
  id: string;
  task: string;
  dueAt: number;
  notified: boolean;
}

export interface StoredMedia {
  id: string;
  kind: 'portrait' | 'video';
  name: string;
  type: string;
  blob: Blob;
  updatedAt: number;
}

export interface VoiceLiveCallbacks {
  onStateChange: (state: AssistantStatus) => void;
  onCaption: (text: string, role: 'user' | 'assistant', complete?: boolean) => void;
  onVolumeChange: (input: number, output: number) => void;
  onError: (error: string) => void;
  onToolAction: (label: string, url?: string) => void;
  onYouTubeSearch: (query: string, autoplay: boolean) => Promise<ActionOutcome>;
  onMediaControl: (action: MediaControlAction) => ActionOutcome;
}


export type MediaControlAction = 'play' | 'pause' | 'resume' | 'stop' | 'next' | 'volume_up' | 'volume_down' | 'mute' | 'unmute';

export interface YouTubeVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
  url: string;
}

export interface ActionOutcome {
  success: boolean;
  message: string;
  url?: string;
}

export type RoutedCommand =
  | { kind: 'youtube.search'; query: string; autoplay: boolean }
  | { kind: 'youtube.control'; action: MediaControlAction }
  | { kind: 'website.open'; label: string; url: string }
  | { kind: 'reminder.create'; task: string; delayMinutes: number };
