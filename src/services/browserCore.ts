import { safeHttpUrl } from '../lib/format';

export interface BrowserCoreCallbacks {
  onStateChange: (state: 'ready' | 'listening' | 'speaking' | 'error') => void;
  onCaption: (text: string, role: 'user' | 'assistant') => void;
  onError: (message: string) => void;
  onVolumeChange: (level: number) => void;
  onActionLink: (label: string, url: string) => void;
}

type RecognitionAlternative = { transcript: string };
type RecognitionResult = ArrayLike<RecognitionAlternative>;
type RecognitionEvent = { results: ArrayLike<RecognitionResult>; resultIndex: number };
type RecognitionErrorEvent = { error: string; message?: string };
type RecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionConstructor = new () => RecognitionInstance;

export class BrowserCoreService {
  private recognition: RecognitionInstance | null = null;
  private callbacks: BrowserCoreCallbacks;
  private voiceName: string;
  private speed: number;
  private language: string;
  private active = false;
  private isSpeaking = false;

  constructor(options: { callbacks: BrowserCoreCallbacks; voiceName: string; speed: number; language: string }) {
    this.callbacks = options.callbacks;
    this.voiceName = options.voiceName;
    this.speed = options.speed;
    this.language = options.language;
  }

  updateVoice(voiceName: string, speed: number, language: string): void {
    this.voiceName = voiceName;
    this.speed = speed;
    this.language = language;
  }

  async start(): Promise<void> {
    const scope = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Recognition = scope.SpeechRecognition || scope.webkitSpeechRecognition;
    if (!Recognition) {
      throw new Error('Speech recognition is not supported in this browser. Use Chrome or Edge, or switch to Gemini Neural.');
    }
    if (!('speechSynthesis' in window)) throw new Error('Browser speech synthesis is not available.');
    this.stop();
    const recognition = new Recognition();
    recognition.lang = this.language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onstart = () => {
      this.active = true;
      this.callbacks.onStateChange('listening');
    };
    recognition.onresult = (event) => {
      const result = event.results[event.resultIndex];
      const text = result?.[0]?.transcript?.trim();
      if (text) void this.respond(text);
    };
    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        this.callbacks.onError(event.message || `Browser speech recognition error: ${event.error}`);
      }
    };
    recognition.onend = () => {
      if (this.active && !this.isSpeaking) {
        try { recognition.start(); } catch { /* browser may still be completing a previous recognition cycle */ }
      }
    };
    this.recognition = recognition;
    recognition.start();
  }

  private async respond(prompt: string): Promise<void> {
    this.isSpeaking = true;
    this.recognition?.stop();
    this.callbacks.onCaption(prompt, 'user');
    this.callbacks.onStateChange('speaking');

    const youtubeMatch = prompt.match(/(?:search|find|look up).{0,24}youtube.{0,12}(?:for|about)?\s+(.+)/i)
      || prompt.match(/youtube\s+(?:search|videos?)\s+(?:for|about)?\s+(.+)/i);
    if (youtubeMatch?.[1]) {
      const query = youtubeMatch[1].trim().replace(/[.!?]+$/, '');
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
      this.callbacks.onActionLink(`YouTube search: ${query}`, url);
      this.callbacks.onCaption(`I prepared a YouTube search for ${query}.`, 'assistant');
      this.speak(`I prepared a YouTube search for ${query}.`);
      return;
    }

    const openMatch = prompt.match(/(?:open|visit|go to)\s+((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/i);
    if (openMatch?.[1]) {
      const candidate = openMatch[1].replace(/[),.!?]+$/, '');
      const normalized = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
      const url = safeHttpUrl(normalized);
      if (url) {
        this.callbacks.onActionLink(`Open ${new URL(url).hostname}`, url);
        this.callbacks.onCaption(`I prepared a safe link to ${new URL(url).hostname}.`, 'assistant');
        this.speak(`I prepared a safe link to ${new URL(url).hostname}.`);
        return;
      }
    }

    const reminderBefore = prompt.match(/remind me to\s+(.+?)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)/i);
    const reminderAfter = prompt.match(/remind me\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)\s+to\s+(.+)/i);
    if (reminderBefore || reminderAfter) {
      const task = String(reminderBefore?.[1] || reminderAfter?.[3] || '').trim();
      const amount = Number(reminderBefore?.[2] || reminderAfter?.[1]);
      const unit = String(reminderBefore?.[3] || reminderAfter?.[2] || '').toLowerCase();
      const multiplier = unit.startsWith('day') ? 1440 : unit.startsWith('hour') || unit.startsWith('hr') ? 60 : 1;
      const delayMinutes = amount * multiplier;
      if (task && Number.isFinite(delayMinutes) && delayMinutes > 0 && delayMinutes <= 30 * 24 * 60) {
        const dueAt = Date.now() + delayMinutes * 60_000;
        window.dispatchEvent(new CustomEvent('mini-alexa:create-reminder', { detail: { task, dueAt } }));
        this.callbacks.onCaption(`I set a reminder for ${task}.`, 'assistant');
        this.speak(`I set a reminder for ${task}.`);
        return;
      }
    }

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: prompt }),
      });
      const payload = await response.json() as { text?: string; error?: string };
      if (!response.ok || !payload.text) throw new Error(payload.error || 'The assistant did not return a response.');
      this.callbacks.onCaption(payload.text, 'assistant');
      this.speak(payload.text);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to contact the assistant.';
      this.callbacks.onError(message);
      this.isSpeaking = false;
      if (this.active && this.recognition) {
        try { this.recognition.start(); } catch { /* recognition is already active */ }
        this.callbacks.onStateChange('listening');
      } else {
        this.callbacks.onStateChange('ready');
      }
    }
  }

  async sendText(prompt: string): Promise<void> {
    const clean = prompt.trim();
    if (!clean) return;
    await this.respond(clean);
  }

  private speak(text: string): void {
    window.speechSynthesis.cancel();
    this.isSpeaking = true;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = this.speed;
    utterance.lang = this.language;
    const voices = window.speechSynthesis.getVoices();
    if (this.voiceName && this.voiceName !== 'System Default Voice') {
      const selected = voices.find((voice) => voice.name === this.voiceName);
      if (selected) utterance.voice = selected;
    }
    utterance.onstart = () => this.callbacks.onStateChange('speaking');
    utterance.onend = () => this.finishSpeaking();
    utterance.onerror = () => this.finishSpeaking();
    window.speechSynthesis.speak(utterance);
  }

  private finishSpeaking(): void {
    this.isSpeaking = false;
    if (this.active && this.recognition) {
      try { this.recognition.start(); } catch { /* recognition is already restarting */ }
      this.callbacks.onStateChange('listening');
    } else {
      this.callbacks.onStateChange('ready');
    }
  }

  stop(): void {
    this.active = false;
    this.isSpeaking = false;
    this.recognition?.stop();
    this.recognition = null;
    window.speechSynthesis?.cancel();
    this.callbacks.onVolumeChange(0);
    this.callbacks.onStateChange('ready');
  }
}

export function getBrowserVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}
