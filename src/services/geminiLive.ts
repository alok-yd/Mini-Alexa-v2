import { GoogleGenAI, Modality, Type } from '@google/genai';
import type { AvatarSettings, MediaControlAction, VoiceLiveCallbacks } from '../types';

const DEFAULT_MODEL = 'gemini-3.8-live';
const SYSTEM_INSTRUCTION = `You are Mini Alexa v3.0, a capable, friendly, voice-first AI assistant. Understand natural requests and use the available tools for real browser-side actions. For requests to play music or videos, call search_youtube with a concise search query; do not merely say you cannot play media. For requests to open a website, call open_url with its HTTPS URL. For pause, resume, stop, next, mute, unmute or volume commands, call control_media. For reminders, use set_reminder. Never claim a task is complete until a tool result confirms it. A prepared link is not the same as opening an app. Playback may require the user to press Play because browsers can block autoplay. When camera frames are provided, answer only from what is reasonably visible and mention uncertainty. If a tool returns an error, explain the actual limitation and offer the supported fallback.`;

type SessionLike = {
  sendRealtimeInput: (input: Record<string, unknown>) => void;
  sendClientContent: (input: Record<string, unknown>) => void;
  sendToolResponse: (input: Record<string, unknown>) => void;
  close: () => void;
};

type LiveMessage = {
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> };
};

type CameraFrameSource = HTMLVideoElement;

function floatToPcmBase64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  let binary = '';
  const stride = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += stride) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + stride, bytes.length)));
  }
  return btoa(binary);
}


function isModelUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const referencesModel = /\bmodel\b|models\/[a-z0-9._-]+/i.test(message);
  const unavailable = /\b(not found|not available|does not exist|not supported|unsupported|not enabled|not allowlisted)\b/i.test(message);
  return referencesModel && unavailable;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class GeminiLiveService {
  private session: SessionLike | null = null;
  private inputContext: AudioContext | null = null;
  private outputContext: AudioContext | null = null;
  private inputStream: MediaStream | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private recorderNode: AudioWorkletNode | null = null;
  private fallbackProcessor: ScriptProcessorNode | null = null;
  private silenceGain: GainNode | null = null;
  private nextOutputTime = 0;
  private playingSources = new Set<AudioBufferSourceNode>();
  private cameraTimer: number | null = null;
  private cameraCanvas: HTMLCanvasElement | null = null;
  private callbacks: VoiceLiveCallbacks;
  private settings: AvatarSettings;
  private connected = false;
  private stopping = false;
  private turnCompleteReceived = false;

  constructor(settings: AvatarSettings, callbacks: VoiceLiveCallbacks) {
    this.settings = settings;
    this.callbacks = callbacks;
  }

  updateSettings(settings: AvatarSettings): void {
    this.settings = settings;
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    this.stopping = false;
    this.callbacks.onStateChange('connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is not available. Use a modern browser over HTTPS.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.inputStream = stream;

      const excludedModels: string[] = [];
      let connectedSession: unknown = null;

      for (let attempt = 0; attempt < 5 && !connectedSession; attempt += 1) {
        const tokenResponse = await fetch('/api/live-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ excludeModels: excludedModels }),
        });
        const tokenPayload = await tokenResponse.json() as {
          token?: string;
          model?: string;
          error?: string;
          attemptedModels?: string[];
        };
        if (!tokenResponse.ok || !tokenPayload.token) {
          throw new Error(tokenPayload.error || 'Unable to create a secure Gemini Live session. Check the server API key.');
        }

        if (!this.inputContext || !this.outputContext || !this.inputSource) {
          const AudioContextClass = window.AudioContext;
          this.inputContext = new AudioContextClass({ sampleRate: 16_000 });
          this.outputContext = new AudioContextClass({ sampleRate: 24_000 });
          await Promise.all([this.inputContext.resume(), this.outputContext.resume()]);
          this.inputSource = this.inputContext.createMediaStreamSource(stream);
        }

        const ai = new GoogleGenAI({ apiKey: tokenPayload.token, apiVersion: 'v1alpha' });
        const voiceName = this.settings.voiceName || 'Zephyr';
        try {
          connectedSession = await ai.live.connect({
            model: tokenPayload.model || DEFAULT_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: { languageCode: this.settings.language || 'en-US', voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
              systemInstruction: SYSTEM_INSTRUCTION,
              tools: [{ functionDeclarations: [
                {
                  name: 'search_youtube',
                  description: 'Search YouTube for the song, music, playlist or video the user requested and load the best matching result in the in-app player.',
                  parameters: {
                    type: Type.OBJECT,
                    properties: { query: { type: Type.STRING }, autoplay: { type: Type.BOOLEAN } },
                    required: ['query'],
                  },
                },
                {
                  name: 'control_media',
                  description: 'Control the currently loaded YouTube player. Use only for a current video or song.',
                  parameters: {
                    type: Type.OBJECT,
                    properties: {
                      action: { type: Type.STRING, enum: ['play', 'pause', 'resume', 'stop', 'next', 'volume_up', 'volume_down', 'mute', 'unmute'] },
                    },
                    required: ['action'],
                  },
                },
                {
                  name: 'open_url',
                  description: 'Prepare a safe HTTP or HTTPS website link requested by the user. The UI will show a clickable link.',
                  parameters: { type: Type.OBJECT, properties: { url: { type: Type.STRING } }, required: ['url'] },
                },
                {
                  name: 'set_reminder',
                  description: 'Create a reminder in the browser. Duration is in minutes from now.',
                  parameters: {
                    type: Type.OBJECT,
                    properties: { task: { type: Type.STRING }, delay_minutes: { type: Type.NUMBER } },
                    required: ['task', 'delay_minutes'],
                  },
                },
              ] }],
            },
            callbacks: {
              onmessage: (message: unknown) => { void this.handleMessage(message as LiveMessage); },
              onerror: (event: unknown) => {
                const message = event instanceof Error ? event.message : 'Gemini Live connection failed.';
                if (this.connected) this.callbacks.onError(message);
              },
              onclose: () => {
                if (!this.stopping && this.connected) {
                  this.callbacks.onStateChange('ready');
                  this.cleanup(false);
                }
              },
            },
          });
        } catch (error) {
          if (!isModelUnavailableError(error) || !tokenPayload.model) throw error;
          const failedCandidates = [...(tokenPayload.attemptedModels || []), tokenPayload.model];
          for (const failedModel of failedCandidates) {
            if (!excludedModels.includes(failedModel)) excludedModels.push(failedModel);
          }
          console.warn('Gemini Live could not connect with model "' + tokenPayload.model + '". Requesting the next configured model.', error);
        }
      }

      if (!connectedSession) {
        throw new Error('No configured Gemini Live model could establish a session. Check Live model access in your Google project.');
      }

      this.session = connectedSession as SessionLike;
      this.connected = true;
      await this.startRecorder();
      this.callbacks.onStateChange('connected');
    } catch (error) {
      await this.cleanup(true);
      const message = error instanceof Error ? error.message : 'Unable to connect to Gemini Live.';
      this.callbacks.onError(message);
      this.callbacks.onStateChange('error');
      throw error;
    }
  }

  private async startRecorder(): Promise<void> {
    if (!this.inputContext || !this.inputSource) throw new Error('Microphone stream was not initialized.');
    try {
      await this.inputContext.audioWorklet.addModule('/audio-processor.js');
      this.recorderNode = new AudioWorkletNode(this.inputContext, 'mini-alexa-recorder');
      this.recorderNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (!this.connected || !this.session) return;
        const samples = event.data;
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
        this.callbacks.onVolumeChange(Math.sqrt(sum / samples.length), 0);
        this.session.sendRealtimeInput({ audio: { mimeType: 'audio/pcm;rate=16000', data: floatToPcmBase64(samples) } });
      };
      this.silenceGain = this.inputContext.createGain();
      this.silenceGain.gain.value = 0;
      this.inputSource.connect(this.recorderNode);
      this.recorderNode.connect(this.silenceGain);
      this.silenceGain.connect(this.inputContext.destination);
    } catch (error) {
      console.warn('AudioWorklet unavailable; using compatibility audio processor.', error);
      this.fallbackProcessor = this.inputContext.createScriptProcessor(1024, 1, 1);
      this.fallbackProcessor.onaudioprocess = (event) => {
        if (!this.connected || !this.session) return;
        const samples = event.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
        this.callbacks.onVolumeChange(Math.sqrt(sum / samples.length), 0);
        this.session.sendRealtimeInput({ audio: { mimeType: 'audio/pcm;rate=16000', data: floatToPcmBase64(samples) } });
      };
      const gain = this.inputContext.createGain();
      gain.gain.value = 0;
      this.inputSource.connect(this.fallbackProcessor);
      this.fallbackProcessor.connect(gain);
      gain.connect(this.inputContext.destination);
    }
  }

  private async handleMessage(message: LiveMessage): Promise<void> {
    const content = message.serverContent;
    for (const part of content?.modelTurn?.parts ?? []) {
      const data = part.inlineData?.data;
      if (data && part.inlineData?.mimeType?.startsWith('audio/pcm')) this.playAudio(data);
    }
    const inputText = content?.inputTranscription?.text?.trim();
    if (inputText) this.callbacks.onCaption(inputText, 'user', true);
    const outputText = content?.outputTranscription?.text?.trim();
    if (outputText) this.callbacks.onCaption(outputText, 'assistant', Boolean(content?.turnComplete));
    if (content?.interrupted) this.stopAudioPlayback();

    const calls = message.toolCall?.functionCalls ?? [];
    if (calls.length) {
      const responses = [];
      for (const call of calls) {
        if (!call.id || !call.name) continue;
        const result = await this.runTool(call.name, call.args || {});
        responses.push({ id: call.id, name: call.name, response: result.response });
        this.callbacks.onToolAction(result.label, result.url);
      }
      if (this.session) this.session.sendToolResponse({ functionResponses: responses });
    }

    if (content?.turnComplete) {
      this.turnCompleteReceived = true;
      if (this.playingSources.size === 0) {
        this.callbacks.onVolumeChange(0, 0);
        this.callbacks.onStateChange('connected');
      }
    }
  }

  private async runTool(name: string, args: Record<string, unknown>): Promise<{ response: Record<string, unknown>; label: string; url?: string }> {
    if (name === 'search_youtube') {
      const query = String(args.query || '').trim().slice(0, 120);
      if (!query) return { response: { status: 'invalid_argument', retryable: false, message: 'A YouTube search query is required.' }, label: 'YouTube search needs a query.' };
      const outcome = await this.callbacks.onYouTubeSearch(query, args.autoplay !== false);
      return {
        response: { status: outcome.success ? 'ok' : 'error', retryable: false, message: outcome.message },
        label: outcome.message,
        url: outcome.url,
      };
    }
    if (name === 'control_media') {
      const allowed: MediaControlAction[] = ['play', 'pause', 'resume', 'stop', 'next', 'volume_up', 'volume_down', 'mute', 'unmute'];
      const action = String(args.action || '') as MediaControlAction;
      if (!allowed.includes(action)) return { response: { status: 'invalid_argument', retryable: false, message: 'Unsupported media control action.' }, label: 'That media control is not supported.' };
      const outcome = this.callbacks.onMediaControl(action);
      return { response: { status: outcome.success ? 'ok' : 'error', retryable: false, message: outcome.message }, label: outcome.message, url: outcome.url };
    }
    if (name === 'open_url') {
      const raw = String(args.url || '');
      let url: URL;
      try { url = new URL(raw); } catch { return { response: { status: 'invalid_argument', retryable: false, message: 'The website URL is invalid.' }, label: 'I could not prepare that URL.' }; }
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
        return { response: { status: 'invalid_argument', retryable: false, message: 'Only standard HTTP and HTTPS links without embedded credentials are allowed.' }, label: 'That link type is not allowed.' };
      }
      return { response: { status: 'ok', retryable: false, message: 'Safe website link prepared.' }, label: `Open ${url.hostname}`, url: url.toString() };
    }
    if (name === 'set_reminder') {
      const task = String(args.task || '').trim();
      const minutes = Number(args.delay_minutes);
      if (!task || !Number.isFinite(minutes) || minutes <= 0 || minutes > 30 * 24 * 60) {
        return { response: { status: 'invalid_argument', retryable: false, message: 'A reminder needs a task and a duration between 1 minute and 30 days.' }, label: 'Reminder details were invalid.' };
      }
      // The reminder is scheduled locally by the browser and persisted for this device.
      const dueAt = Date.now() + Math.round(minutes * 60_000);
      const id = crypto.randomUUID();
      window.dispatchEvent(new CustomEvent('mini-alexa:create-reminder', { detail: { id, task, dueAt } }));
      const due = new Date(dueAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return { response: { status: 'ok', retryable: false, message: `A local reminder for ${task} is scheduled at ${due}.`, task, dueAt, localOnly: true }, label: `Reminder set: ${task} · ${due}` };
    }
    return { response: { status: 'unsupported', retryable: false, message: `The tool ${name} is not supported.` }, label: `Unsupported assistant action: ${name}` };
  }

  private playAudio(base64Audio: string): void {
    if (!this.outputContext) return;
    const bytes = base64ToBytes(base64Audio);
    const sampleCount = Math.floor(bytes.length / 2);
    if (!sampleCount) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const buffer = this.outputContext.createBuffer(1, sampleCount, 24_000);
    const channel = buffer.getChannelData(0);
    let power = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const value = view.getInt16(i * 2, true) / 32768;
      channel[i] = value;
      power += value * value;
    }
    this.callbacks.onVolumeChange(0, Math.sqrt(power / sampleCount));
    this.turnCompleteReceived = false;
    const source = this.outputContext.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = this.settings.vocalSpeed;
    source.connect(this.outputContext.destination);
    const startAt = Math.max(this.outputContext.currentTime + 0.025, this.nextOutputTime);
    this.nextOutputTime = startAt + buffer.duration;
    this.playingSources.add(source);
    source.onended = () => {
      this.playingSources.delete(source);
      if (this.turnCompleteReceived && this.playingSources.size === 0) {
        this.callbacks.onVolumeChange(0, 0);
        this.callbacks.onStateChange('connected');
      }
    };
    source.start(startAt);
    this.callbacks.onStateChange('speaking');
  }

  private stopAudioPlayback(): void {
    this.turnCompleteReceived = true;
    this.playingSources.forEach((source) => { try { source.stop(); } catch { /* already stopped */ } });
    this.playingSources.clear();
    this.callbacks.onVolumeChange(0, 0);
    if (this.outputContext) this.nextOutputTime = this.outputContext.currentTime;
  }

  startCameraFrames(video: CameraFrameSource): void {
    this.stopCameraFrames();
    if (!this.session) return;
    this.cameraCanvas = document.createElement('canvas');
    const context = this.cameraCanvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    this.cameraTimer = window.setInterval(() => {
      if (!this.connected || !this.session || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, 1));
      this.cameraCanvas!.width = Math.max(1, Math.round(video.videoWidth * scale));
      this.cameraCanvas!.height = Math.max(1, Math.round(video.videoHeight * scale));
      context.drawImage(video, 0, 0, this.cameraCanvas!.width, this.cameraCanvas!.height);
      const encoded = this.cameraCanvas!.toDataURL('image/jpeg', 0.65).split(',')[1];
      if (encoded) this.session.sendRealtimeInput({ video: { mimeType: 'image/jpeg', data: encoded } });
    }, 1000);
  }

  stopCameraFrames(): void {
    if (this.cameraTimer !== null) window.clearInterval(this.cameraTimer);
    this.cameraTimer = null;
    this.cameraCanvas = null;
  }

  sendText(text: string): void {
    if (!this.session || !this.connected) throw new Error('Connect the Gemini voice engine before sending a message.');
    this.session.sendClientContent({ turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true });
    this.callbacks.onCaption(text, 'user', true);
  }

  async disconnect(): Promise<void> {
    this.stopping = true;
    try { this.session?.close(); } catch { /* already closed */ }
    await this.cleanup(true);
    this.callbacks.onStateChange('ready');
  }

  private async cleanup(closeSession: boolean): Promise<void> {
    this.connected = false;
    this.stopCameraFrames();
    if (closeSession) {
      try { this.session?.close(); } catch { /* already closed */ }
    }
    this.session = null;
    this.stopAudioPlayback();
    this.recorderNode?.disconnect();
    this.fallbackProcessor?.disconnect();
    this.inputSource?.disconnect();
    this.silenceGain?.disconnect();
    this.recorderNode = null;
    this.fallbackProcessor = null;
    this.inputSource = null;
    this.silenceGain = null;
    this.inputStream?.getTracks().forEach((track) => track.stop());
    this.inputStream = null;
    const contexts = [this.inputContext, this.outputContext];
    this.inputContext = null;
    this.outputContext = null;
    await Promise.all(contexts.map(async (context) => {
      if (context && context.state !== 'closed') await context.close().catch(() => undefined);
    }));
    this.callbacks.onVolumeChange(0, 0);
  }
}
