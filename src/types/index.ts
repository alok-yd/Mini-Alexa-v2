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
}
