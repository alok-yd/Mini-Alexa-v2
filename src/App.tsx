import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Camera, CameraOff, Check, ChevronDown, CircleHelp, ExternalLink,
  ClipboardList, LogOut, Mic, MicOff, RotateCcw, Settings, ShieldCheck, Sparkles, X,
} from 'lucide-react';
import { BrowserCoreService, getBrowserVoices } from './services/browserCore';
import { GeminiLiveService } from './services/geminiLive';
import { createReminder, dismissReminder, getPendingReminders, initReminderScheduler } from './lib/reminders';
import { deleteMedia, getMedia, loadSettings, saveSettings } from './lib/storage';
import { formatBytes } from './lib/format';
import { YouTubePanel } from './components/YouTubePanel';
import { ProductivityPanel } from './components/ProductivityPanel';
import type { ActionOutcome, AssistantStatus, AvatarSettings, ChatMessage, MediaControlAction, ReminderItem, YouTubeVideo } from './types';
import type { User } from 'firebase/auth';
import { useFirebaseAuth } from './firebase/AuthContext';
import { AuthScreen } from './firebase/AuthScreen';
import { deleteCloudAvatar, ensureUserProfile, getCloudAvatar, getUserSettings, loadUserMessages, saveUserMessages, saveUserSettings, uploadAvatar } from './firebase/cloudData';

const GEMINI_VOICES = [
  'Zephyr', 'Kore', 'Orus', 'Autonoe', 'Umbriel', 'Erinome', 'Laomedeia', 'Schedar', 'Achird', 'Sadachbia',
  'Puck', 'Fenrir', 'Aoede', 'Enceladus', 'Algieba', 'Algenib', 'Achernar', 'Gacrux', 'Zubenelgenubi', 'Sadaltager',
  'Charon', 'Leda', 'Callirrhoe', 'Iapetus', 'Despina', 'Rasalgethi', 'Alnilam', 'Pulcherrima', 'Vindemiatrix', 'Sulafat',
];
const SPEECH_LANGUAGES = [
  ['en-US', 'English (United States)'], ['en-IN', 'English (India)'], ['hi-IN', 'Hindi (India)'],
  ['bn-BD', 'Bengali'], ['ta-IN', 'Tamil'], ['te-IN', 'Telugu'], ['mr-IN', 'Marathi'],
  ['gu-IN', 'Gujarati'], ['kn-IN', 'Kannada'], ['ml-IN', 'Malayalam'], ['ur', 'Urdu'],
  ['es-US', 'Spanish'], ['fr-FR', 'French'], ['de-DE', 'German'], ['it-IT', 'Italian'],
  ['ja-JP', 'Japanese'], ['ko-KR', 'Korean'], ['pt-BR', 'Portuguese'], ['ar-EG', 'Arabic'],
  ['nl-NL', 'Dutch'], ['id-ID', 'Indonesian'], ['ru-RU', 'Russian'], ['th-TH', 'Thai'],
] as const;

function newMessage(role: ChatMessage['role'], text: string, actionUrl?: string): ChatMessage {
  return { id: crypto.randomUUID(), role, text, createdAt: Date.now(), actionUrl };
}

function StatusLabel({ status }: { status: AssistantStatus }) {
  const labels: Record<AssistantStatus, string> = {
    ready: 'Ready', connecting: 'Connecting', connected: 'Listening', listening: 'Listening', speaking: 'Speaking', error: 'Connection issue',
  };
  return <div className={`status-pill status-${status}`}><span className="status-dot" />{labels[status]}</div>;
}

function AvatarView({
  settings, portraitUrl, videoUrl, status, inputLevel, outputLevel,
}: {
  settings: AvatarSettings; portraitUrl: string | null; videoUrl: string | null;
  status: AssistantStatus; inputLevel: number; outputLevel: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const speaking = status === 'speaking' || outputLevel > 0.012;
  const useVideo = Boolean(settings.isActive && videoUrl && speaking);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (useVideo) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
      if (Number.isFinite(video.duration)) video.currentTime = 0;
    }
  }, [useVideo, videoUrl]);

  const intensity = Math.min(0.55, Math.max(inputLevel, outputLevel));
  return (
    <div className="avatar-stage">
      <div className={`avatar-ring ${speaking ? 'is-speaking' : ''}`} style={{ transform: `scale(${1 + intensity * 0.08})` }}>
        <div className="avatar-inner">
          {settings.isActive && portraitUrl ? <img src={portraitUrl} alt="Your Mini Alexa avatar" className={`avatar-portrait ${useVideo ? 'is-hidden' : ''}`} /> : null}
          {settings.isActive && videoUrl ? (
            <video ref={videoRef} src={videoUrl} className={`avatar-video ${useVideo ? 'is-visible' : ''}`} muted loop playsInline preload="metadata" />
          ) : null}
          {(!settings.isActive || !portraitUrl) && !useVideo ? (
            <div className="orb-avatar" aria-label="Mini Alexa animated avatar">
              <div className="orb-core" />
              <div className="orb-wave orb-wave-one" />
              <div className="orb-wave orb-wave-two" />
              <div className="orb-wave orb-wave-three" />
              <Sparkles className="orb-spark" size={22} />
            </div>
          ) : null}
          {settings.isActive && !portraitUrl && videoUrl && useVideo ? null : null}
          <div className="avatar-scanline" />
          <div className="avatar-ready"><span className="tiny-dot" />{speaking ? 'ACTIVE' : 'READY'}</div>
        </div>
      </div>
      <div className="avatar-audio-line">
        <span style={{ width: `${Math.max(8, Math.max(inputLevel, outputLevel) * 175)}px` }} />
      </div>
      <div className="avatar-caption">{!settings.isActive ? 'Avatar disabled' : speaking ? 'Mini Alexa is speaking' : status === 'connected' || status === 'listening' ? 'Listening for your voice' : 'Ready to connect'}</div>
    </div>
  );
}

function SettingsPanel({
  settings, onChange, onClose, portraitFile, videoFile, onUploadPortrait, onUploadVideo,
  onClearPortrait, onClearVideo, onRestore,
}: {
  settings: AvatarSettings; onChange: (next: AvatarSettings) => void; onClose: () => void;
  portraitFile: { name: string; size: number } | null; videoFile: { name: string; size: number } | null;
  onUploadPortrait: (file: File) => Promise<void>; onUploadVideo: (file: File) => Promise<void>;
  onClearPortrait: () => Promise<void>; onClearVideo: () => Promise<void>; onRestore: () => Promise<void>;
}) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [busy, setBusy] = useState<'portrait' | 'video' | 'restore' | null>(null);
  const [uploadError, setUploadError] = useState('');
  const portraitInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refresh = () => setVoices(getBrowserVoices());
    refresh();
    window.speechSynthesis?.addEventListener('voiceschanged', refresh);
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', refresh);
  }, []);

  const availableVoices = settings.synthEngine === 'gemini'
    ? GEMINI_VOICES.map((name) => ({ name, label: name }))
    : voices.map((voice) => ({ name: voice.name, label: `${voice.name} · ${voice.lang}` }));

  async function handleUpload(kind: 'portrait' | 'video', file?: File) {
    if (!file) return;
    setUploadError('');
    if (kind === 'portrait' && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadError('Choose a JPG, PNG or WebP image.'); return;
    }
    if (kind === 'video' && !['video/mp4', 'video/webm', 'video/ogg'].includes(file.type)) {
      setUploadError('Choose an MP4, WebM or Ogg video.'); return;
    }
    const limit = kind === 'portrait' ? 8 * 1024 * 1024 : 40 * 1024 * 1024;
    if (file.size > limit) {
      setUploadError(`${kind === 'portrait' ? 'Portrait' : 'Video'} must be smaller than ${kind === 'portrait' ? '8 MB' : '40 MB'}.`); return;
    }
    setBusy(kind);
    try {
      if (kind === 'portrait') await onUploadPortrait(file);
      else await onUploadVideo(file);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Unable to save this file.');
    } finally {
      setBusy(null);
    }
  }

  async function clear(kind: 'portrait' | 'video') {
    setBusy(kind);
    setUploadError('');
    try {
      if (kind === 'portrait') await onClearPortrait();
      else await onClearVideo();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : `Unable to clear ${kind}.`);
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    setBusy('restore');
    setUploadError('');
    try { await onRestore(); } catch (error) { setUploadError(error instanceof Error ? error.message : 'Unable to restore defaults.'); }
    finally { setBusy(null); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="settings-header">
          <div><div className="eyebrow">AVATAR & VOICE</div><h2 id="settings-title">Voice Parameters</h2></div>
          <button className="icon-button close-button" onClick={onClose} aria-label="Close settings"><X size={19} /></button>
        </div>

        <div className="setting-section">
          <label className="setting-label">SYNTHESIS ENGINE</label>
          <div className="engine-switch">
            <button className={settings.synthEngine === 'gemini' ? 'selected' : ''} onClick={() => onChange({ ...settings, synthEngine: 'gemini', voiceName: 'Zephyr' })}>Gemini Neural</button>
            <button className={settings.synthEngine === 'browser' ? 'selected' : ''} onClick={() => onChange({ ...settings, synthEngine: 'browser', voiceName: 'System Default Voice' })}>Browser Core</button>
          </div>
          <div className="setting-label voice-label">SELECTED {settings.synthEngine === 'gemini' ? 'GEMINI' : 'BROWSER'} VOICE</div>
          <div className="select-wrap">
            <select value={settings.voiceName} onChange={(event) => onChange({ ...settings, voiceName: event.target.value })}>
              {settings.synthEngine === 'browser' ? <option value="System Default Voice">System Default Voice</option> : null}
              {availableVoices.map((voice) => <option value={voice.name} key={voice.name}>{voice.label}</option>)}
            </select>
            <ChevronDown size={16} />
          </div>
        </div>

        <div className="setting-section language-section">
          <label className="setting-label" htmlFor="speech-language">SPEECH LANGUAGE</label>
          <div className="select-wrap">
            <select id="speech-language" value={settings.language} onChange={(event) => onChange({ ...settings, language: event.target.value })}>
              {SPEECH_LANGUAGES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
            <ChevronDown size={16} />
          </div>
        </div>

        <div className="setting-section speed-section">
          <div className="setting-row"><label className="setting-label" htmlFor="vocal-speed">VOCAL SPEED</label><span className="speed-value">{settings.vocalSpeed.toFixed(1)}x</span></div>
          <input id="vocal-speed" className="range-input" type="range" min="0.7" max="1.5" step="0.1" value={settings.vocalSpeed} onChange={(event) => onChange({ ...settings, vocalSpeed: Number(event.target.value) })} />
          <div className="range-scale"><span>Slower</span><span>Faster</span></div>
        </div>

        <div className="setting-section avatar-active-row">
          <label className="setting-label">AVATAR ACTIVE</label>
          <button className={`toggle-pill ${settings.isActive ? 'on' : ''}`} onClick={() => onChange({ ...settings, isActive: !settings.isActive })} aria-pressed={settings.isActive}>{settings.isActive ? 'Enabled' : 'Disabled'}</button>
        </div>

        <div className="upload-grid">
          <div className="upload-card">
            <div className="setting-label">PORTRAIT PHOTO</div>
            <div className="file-name">{portraitFile?.name || 'No portrait selected'}</div>
            <div className="file-size">{portraitFile ? formatBytes(portraitFile.size) : 'Recommended: square image'}</div>
            <div className="upload-actions">
              <button className="primary-small" onClick={() => portraitInput.current?.click()} disabled={busy !== null}>{busy === 'portrait' ? 'Saving…' : 'Browse'}</button>
              <button className="secondary-small" onClick={() => void clear('portrait')} disabled={!portraitFile || busy !== null}>Clear</button>
            </div>
            <input ref={portraitInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { void handleUpload('portrait', event.target.files?.[0]); event.currentTarget.value = ''; }} />
          </div>
          <div className="upload-card">
            <div className="setting-label">LIPSYNC VIDEO</div>
            <div className="file-name">{videoFile?.name || 'No video selected'}</div>
            <div className="file-size">{videoFile ? formatBytes(videoFile.size) : 'MP4, WebM or Ogg · up to 40 MB'}</div>
            <div className="upload-actions">
              <button className="primary-small" onClick={() => videoInput.current?.click()} disabled={busy !== null}>{busy === 'video' ? 'Saving…' : 'Browse'}</button>
              <button className="secondary-small" onClick={() => void clear('video')} disabled={!videoFile || busy !== null}>Clear</button>
            </div>
            <input ref={videoInput} type="file" accept="video/mp4,video/webm,video/ogg" hidden onChange={(event) => { void handleUpload('video', event.target.files?.[0]); event.currentTarget.value = ''; }} />
          </div>
        </div>
        {uploadError ? <div className="inline-error">{uploadError}</div> : null}
        <div className="settings-footer">
          <button className="restore-button" onClick={() => void restore()} disabled={busy !== null}><RotateCcw size={14} />{busy === 'restore' ? 'Restoring…' : 'RESTORE DEFAULT AVATAR'}</button>
          <button className="done-button" onClick={onClose}><Check size={15} /> Done</button>
        </div>
        <div className="privacy-note"><ShieldCheck size={14} /> Your avatar files are stored in your private Firebase Storage account.</div>
      </section>
    </div>
  );
}

function AssistantWorkspace({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const [settings, setSettings] = useState<AvatarSettings>(() => loadSettings(user.uid));
  const [status, setStatus] = useState<AssistantStatus>('ready');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [productivityOpen, setProductivityOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [portraitUrl, setPortraitUrl] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [portraitFile, setPortraitFile] = useState<{ name: string; size: number } | null>(null);
  const [videoFile, setVideoFile] = useState<{ name: string; size: number } | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>(() => getPendingReminders());
  const [youtubeResults, setYoutubeResults] = useState<YouTubeVideo[]>([]);
  const [youtubeQuery, setYoutubeQuery] = useState('');
  const [activeYoutubeVideo, setActiveYoutubeVideo] = useState<YouTubeVideo | null>(null);
  const [youtubePanelOpen, setYoutubePanelOpen] = useState(false);
  const [youtubeNotice, setYoutubeNotice] = useState('');
  const [youtubeVolume, setYoutubeVolume] = useState(60);
  const [toast, setToast] = useState('');
  const [reminderToast, setReminderToast] = useState('');
  const [profileReady, setProfileReady] = useState(false);
  const liveRef = useRef<GeminiLiveService | null>(null);
  const browserRef = useRef<BrowserCoreService | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const portraitObjectUrlRef = useRef<string | null>(null);
  const videoObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    setProfileReady(false);

    async function hydrateAccount() {
      try {
        await ensureUserProfile(user);
        const cloudSettings = await getUserSettings(user.uid);
        const localDefaults = loadSettings(user.uid);
        const nextSettings = {
          ...localDefaults,
          ...(cloudSettings || {}),
        } as AvatarSettings;
        nextSettings.synthEngine = nextSettings.synthEngine === 'browser' ? 'browser' : 'gemini';
        nextSettings.vocalSpeed = Math.min(2, Math.max(0.5, Number(nextSettings.vocalSpeed) || 1));

        // Migrate avatar files from the previous browser-only IndexedDB store on first sign-in.
        if (!cloudSettings) {
          for (const kind of ['portrait', 'video'] as const) {
            const currentId = kind === 'portrait' ? nextSettings.portraitId : nextSettings.videoId;
            if (!currentId || currentId.startsWith('users/')) continue;
            const localMedia = await getMedia(currentId);
            if (!localMedia) continue;
            const file = new File([localMedia.blob], localMedia.name, { type: localMedia.type });
            const uploaded = await uploadAvatar(user.uid, kind, file);
            if (kind === 'portrait') {
              nextSettings.portraitId = uploaded.path;
              nextSettings.portraitName = uploaded.name;
            } else {
              nextSettings.videoId = uploaded.path;
              nextSettings.videoName = uploaded.name;
            }
            await deleteMedia(localMedia.id);
          }
          await saveUserSettings(user.uid, nextSettings);
        }

        const cloudMessages = await loadUserMessages(user.uid);
        if (!active) return;
        setSettings(nextSettings);
        setMessages(cloudMessages);
        setProfileReady(true);
      } catch (cause) {
        if (!active) return;
        setProfileReady(true);
        setToast(cause instanceof Error
          ? 'Firebase cloud sync is unavailable: ' + cause.message
          : 'Firebase cloud sync is unavailable. Local settings will remain available.');
      }
    }

    void hydrateAccount();
    return () => { active = false; };
  }, [user.uid]);

  useEffect(() => { saveSettings(settings, user.uid); }, [settings, user.uid]);

  useEffect(() => {
    if (!profileReady) return;
    void saveUserSettings(user.uid, settings).catch((cause) => {
      setToast(cause instanceof Error ? 'Firebase settings sync failed: ' + cause.message : 'Firebase settings sync failed.');
    });
  }, [profileReady, settings, user.uid]);

  useEffect(() => {
    if (!profileReady || messages.length === 0) return;
    void saveUserMessages(user.uid, messages).catch((cause) => {
      setToast(cause instanceof Error ? 'Firebase conversation sync failed: ' + cause.message : 'Firebase conversation sync failed.');
    });
  }, [messages, profileReady, user.uid]);

  useEffect(() => {
    let cancelled = false;
    const loadAssets = async () => {
      const [portrait, video] = await Promise.all([
        settings.portraitId?.startsWith('users/' + user.uid + '/avatars/')
          ? getCloudAvatar(user.uid, settings.portraitId, 'portrait')
          : getMedia(settings.portraitId),
        settings.videoId?.startsWith('users/' + user.uid + '/avatars/')
          ? getCloudAvatar(user.uid, settings.videoId, 'video')
          : getMedia(settings.videoId),
      ]);
      if (cancelled) return;
      if (portraitObjectUrlRef.current) URL.revokeObjectURL(portraitObjectUrlRef.current);
      if (videoObjectUrlRef.current) URL.revokeObjectURL(videoObjectUrlRef.current);
      portraitObjectUrlRef.current = null;
      videoObjectUrlRef.current = null;
      if (portrait) {
        const url = URL.createObjectURL(portrait.blob);
        portraitObjectUrlRef.current = url;
        setPortraitUrl(url);
        setPortraitFile({ name: portrait.name, size: portrait.blob.size });
      } else {
        setPortraitUrl(null); setPortraitFile(null);
      }
      if (video) {
        const url = URL.createObjectURL(video.blob);
        videoObjectUrlRef.current = url;
        setVideoUrl(url);
        setVideoFile({ name: video.name, size: video.blob.size });
      } else {
        setVideoUrl(null); setVideoFile(null);
      }
    };
    void loadAssets().catch((error) => {
      if (!cancelled) setToast(error instanceof Error ? error.message : 'Unable to load avatar media.');
    });
    return () => { cancelled = true; };
  }, [settings.portraitId, settings.videoId, user.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const addMessage = useCallback((role: ChatMessage['role'], text: string, actionUrl?: string) => {
    const clean = text.trim();
    if (!clean) return;
    setMessages((current) => {
      const last = current[current.length - 1];
      if (last && last.role === role && Date.now() - last.createdAt < 4500 && !last.actionUrl && !actionUrl) {
        return [...current.slice(0, -1), { ...last, text: `${last.text}${role === 'assistant' ? '' : '\n'}${clean}`, createdAt: Date.now() }];
      }
      return [...current.slice(-11), newMessage(role, clean, actionUrl)];
    });
  }, []);

  const searchYouTube = useCallback(async (query: string, autoplay = true): Promise<ActionOutcome> => {
    const cleanQuery = query.trim().slice(0, 120);
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
    if (!cleanQuery) return { success: false, message: 'Tell me what you would like to find on YouTube.', url: searchUrl };

    setYoutubePanelOpen(true);
    setYoutubeQuery(cleanQuery);
    setYoutubeNotice('Searching YouTube…');
    setYoutubeResults([]);
    setActiveYoutubeVideo(null);

    try {
      const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(cleanQuery)}`);
      const payload = await response.json() as { videos?: YouTubeVideo[]; error?: string };
      if (!response.ok) {
        const message = response.status === 503
          ? 'In-app YouTube search needs a YouTube Data API key. I prepared a YouTube search link instead.'
          : payload.error || 'YouTube search is temporarily unavailable. I prepared a search link instead.';
        setYoutubeNotice(message);
        return { success: false, message, url: searchUrl };
      }

      const videos = Array.isArray(payload.videos) ? payload.videos : [];
      if (!videos.length) {
        const message = `I could not find embeddable YouTube videos for ${cleanQuery}. Try the YouTube search page.`;
        setYoutubeNotice(message);
        return { success: false, message, url: searchUrl };
      }

      setYoutubeResults(videos);
      setActiveYoutubeVideo(videos[0]);
      const message = `I found ${videos.length} YouTube videos for ${cleanQuery} and loaded the first result. If playback does not start automatically, press Play in the player.`;
      setYoutubeNotice(autoplay ? message : `Found ${videos.length} videos for ${cleanQuery}. Choose one to play.`);
      return { success: true, message, url: videos[0].url };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to search YouTube right now.';
      setYoutubeNotice(`${message} You can still search directly on YouTube.`);
      return { success: false, message: 'YouTube search could not be completed. I prepared a YouTube search link instead.', url: searchUrl };
    }
  }, []);

  const controlYouTube = useCallback((action: MediaControlAction): ActionOutcome => {
    if (action === 'next') {
      if (!youtubeResults.length || !activeYoutubeVideo) {
        return { success: false, message: 'No YouTube video is loaded yet. Ask me to play a song first.' };
      }
      const currentIndex = youtubeResults.findIndex((video) => video.videoId === activeYoutubeVideo.videoId);
      const nextVideo = youtubeResults[currentIndex + 1];
      if (!nextVideo) return { success: false, message: 'There are no more videos in the current YouTube results.' };
      setActiveYoutubeVideo(nextVideo);
      setYoutubeNotice(`Loaded next video: ${nextVideo.title}. Press Play if your browser blocks autoplay.`);
      return { success: true, message: `Loaded the next video: ${nextVideo.title}.`, url: nextVideo.url };
    }

    const frame = document.getElementById('mini-alexa-youtube-player') as HTMLIFrameElement | null;
    if (!frame?.contentWindow || !activeYoutubeVideo) {
      return { success: false, message: 'No YouTube video is playing yet. Ask me to play a song or choose a video first.' };
    }

    const commands: Record<Exclude<MediaControlAction, 'next'>, { func: string; args?: unknown[] }> = {
      play: { func: 'playVideo' },
      resume: { func: 'playVideo' },
      pause: { func: 'pauseVideo' },
      stop: { func: 'stopVideo' },
      volume_up: { func: 'setVolume', args: [Math.min(100, youtubeVolume + 10)] },
      volume_down: { func: 'setVolume', args: [Math.max(0, youtubeVolume - 10)] },
      mute: { func: 'mute' },
      unmute: { func: 'unMute' },
    };
    const command = commands[action];
    if (action === 'volume_up') setYoutubeVolume(Math.min(100, youtubeVolume + 10));
    if (action === 'volume_down') setYoutubeVolume(Math.max(0, youtubeVolume - 10));
    frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: command.func, args: command.args || [] }), 'https://www.youtube-nocookie.com');
    const messages: Record<MediaControlAction, string> = {
      play: 'Sent the play command to the YouTube player.',
      resume: 'Sent the resume command to the YouTube player.',
      pause: 'Sent the pause command to the YouTube player.',
      stop: 'Sent the stop command to the YouTube player.',
      next: 'Moved to the next video.',
      volume_up: 'Raised the YouTube player volume.',
      volume_down: 'Lowered the YouTube player volume.',
      mute: 'Sent the mute command to the YouTube player.',
      unmute: 'Sent the unmute command to the YouTube player.',
    };
    return { success: true, message: messages[action] };
  }, [activeYoutubeVideo, youtubeResults, youtubeVolume]);

  const handleReminder = useCallback((item: ReminderItem) => {
    setReminderToast(item.task);
    setTimeout(() => setReminderToast(''), 9000);
    addMessage('system', `Reminder: ${item.task}`);
    setReminders(getPendingReminders());
  }, [addMessage]);

  useEffect(() => {
    initReminderScheduler(handleReminder);
    const onCreate = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; task: string; dueAt: number }>).detail;
      if (!detail?.task || !Number.isFinite(detail.dueAt)) return;
      const delayMinutes = (detail.dueAt - Date.now()) / 60_000;
      void createReminder(detail.task, delayMinutes).then(() => setReminders(getPendingReminders())).catch((error) => setToast(error instanceof Error ? error.message : 'Could not create reminder.'));
    };
    window.addEventListener('mini-alexa:create-reminder', onCreate);
    return () => window.removeEventListener('mini-alexa:create-reminder', onCreate);
  }, [handleReminder]);

  useEffect(() => () => {
    void liveRef.current?.disconnect();
    browserRef.current?.stop();
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (portraitObjectUrlRef.current) URL.revokeObjectURL(portraitObjectUrlRef.current);
    if (videoObjectUrlRef.current) URL.revokeObjectURL(videoObjectUrlRef.current);
  }, []);

  useEffect(() => {
    const video = cameraVideoRef.current;
    const stream = cameraStreamRef.current;
    if (cameraActive && video && stream) {
      if (video.srcObject !== stream) video.srcObject = stream;
      void video.play().catch(() => undefined);
      if (liveRef.current && (status === 'connected' || status === 'listening' || status === 'speaking')) {
        liveRef.current.startCameraFrames(video);
      }
    } else if (video) {
      video.srcObject = null;
    }
  }, [cameraActive, status]);

  const liveCallbacks = useMemo(() => ({
    onYouTubeSearch: searchYouTube,
    onMediaControl: controlYouTube,
    onStateChange: (next: AssistantStatus) => setStatus(next),
    onCaption: (text: string, role: 'user' | 'assistant') => addMessage(role, text),
    onVolumeChange: (input: number, output: number) => { setInputLevel(input); setOutputLevel(output); },
    onError: (error: string) => setToast(error),
    onToolAction: (label: string, url?: string) => {
      addMessage('system', label, url);
      if (url) setToast('Action ready — open the link in the conversation panel.');
    },
  }), [addMessage, searchYouTube, controlYouTube]);

  const startAssistant = async () => {
    setToast('');
    if (settings.synthEngine === 'gemini') {
      if (liveRef.current) await liveRef.current.disconnect();
      const service = new GeminiLiveService(settings, liveCallbacks);
      liveRef.current = service;
      try { await service.connect(); }
      catch { liveRef.current = null; }
    } else {
      browserRef.current?.stop();
      const service = new BrowserCoreService({
        callbacks: {
          onStateChange: setStatus,
          onCaption: (text, role) => addMessage(role, text),
          onError: setToast,
          onVolumeChange: setInputLevel,
          onActionLink: (label, url) => addMessage('system', label, url),
          onYouTubeSearch: searchYouTube,
          onMediaControl: controlYouTube,
        },
        voiceName: settings.voiceName,
        speed: settings.vocalSpeed,
        language: settings.language,
      });
      browserRef.current = service;
      try { await service.start(); }
      catch (error) {
        setToast(error instanceof Error ? error.message : 'Browser voice could not start.');
        setStatus('error');
      }
    }
  };

  const stopAssistant = async () => {
    browserRef.current?.stop();
    browserRef.current = null;
    if (liveRef.current) await liveRef.current.disconnect();
    liveRef.current = null;
    setStatus('ready');
    setInputLevel(0); setOutputLevel(0);
  };

  const toggleAssistant = async () => {
    if (status === 'ready' || status === 'error') await startAssistant();
    else await stopAssistant();
  };

  const toggleCamera = async () => {
    setCameraError('');
    if (cameraActive) {
      liveRef.current?.stopCameraFrames();
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      setCameraActive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        await cameraVideoRef.current.play().catch(() => undefined);
        if (liveRef.current) liveRef.current.startCameraFrames(cameraVideoRef.current);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Camera access was denied.';
      setCameraError(message);
      setToast(`Camera unavailable: ${message}`);
    }
  };

  const sendText = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    try {
      if (settings.synthEngine === 'gemini' && liveRef.current && status !== 'ready' && status !== 'error') {
        liveRef.current.sendText(text);
      } else {
        // Typed chat remains available even when the real-time microphone session is disconnected.
        if (!browserRef.current) {
          const service = new BrowserCoreService({
            callbacks: {
              onStateChange: setStatus,
              onCaption: (caption, role) => addMessage(role, caption),
              onError: setToast,
              onVolumeChange: setInputLevel,
              onActionLink: (label, url) => addMessage('system', label, url),
              onYouTubeSearch: searchYouTube,
              onMediaControl: controlYouTube,
            }, voiceName: settings.voiceName, speed: settings.vocalSpeed, language: settings.language,
          });
          browserRef.current = service;
        }
        await browserRef.current.sendText(text);
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Unable to send your message.');
    }
  };

  const updateSettings = (next: AvatarSettings) => {
    const changedEngine = next.synthEngine !== settings.synthEngine;
    setSettings(next);
    if (changedEngine && status !== 'ready') void stopAssistant();
    browserRef.current?.updateVoice(next.voiceName, next.vocalSpeed, next.language);
    liveRef.current?.updateSettings(next);
  };

  const removeSavedAvatar = async (assetId: string | null) => {
    if (!assetId) return;
    if (assetId.startsWith('users/' + user.uid + '/avatars/')) {
      await deleteCloudAvatar(user.uid, assetId);
    } else {
      await deleteMedia(assetId);
    }
  };

  const uploadPortrait = async (file: File) => {
    const record = await uploadAvatar(user.uid, 'portrait', file);
    await removeSavedAvatar(settings.portraitId);
    setSettings((current) => ({ ...current, portraitId: record.path, portraitName: record.name }));
  };

  const uploadVideo = async (file: File) => {
    const record = await uploadAvatar(user.uid, 'video', file);
    await removeSavedAvatar(settings.videoId);
    setSettings((current) => ({ ...current, videoId: record.path, videoName: record.name }));
  };

  const clearPortrait = async () => {
    await removeSavedAvatar(settings.portraitId);
    if (portraitObjectUrlRef.current) URL.revokeObjectURL(portraitObjectUrlRef.current);
    portraitObjectUrlRef.current = null;
    setPortraitUrl(null); setPortraitFile(null);
    setSettings((current) => ({ ...current, portraitId: null, portraitName: null }));
  };

  const clearVideo = async () => {
    await removeSavedAvatar(settings.videoId);
    if (videoObjectUrlRef.current) URL.revokeObjectURL(videoObjectUrlRef.current);
    videoObjectUrlRef.current = null;
    setVideoUrl(null); setVideoFile(null);
    setSettings((current) => ({ ...current, videoId: null, videoName: null }));
  };

  const restoreAvatar = async () => {
    await Promise.all([removeSavedAvatar(settings.portraitId), removeSavedAvatar(settings.videoId)]);
    if (portraitObjectUrlRef.current) URL.revokeObjectURL(portraitObjectUrlRef.current);
    if (videoObjectUrlRef.current) URL.revokeObjectURL(videoObjectUrlRef.current);
    portraitObjectUrlRef.current = null; videoObjectUrlRef.current = null;
    setPortraitUrl(null); setVideoUrl(null); setPortraitFile(null); setVideoFile(null);
    setSettings((current) => ({
      ...current,
      isActive: true,
      portraitId: null,
      videoId: null,
      portraitName: null,
      videoName: null,
    }));
  };

  const handleDismissReminder = (item: ReminderItem) => {
    dismissReminder(item.id);
    setReminders(getPendingReminders());
  };

  return (
    <main className="app-shell">
      <div className="ambient-glow glow-left" /><div className="ambient-glow glow-right" />
      <header className="topbar">
        <div className="brand-lockup"><div className="brand-mark"><Mic size={17} /></div><div><div className="brand-name">MINI ALEXA</div><div className="brand-subtitle">GEMINI POWERED ASSISTANT</div></div></div>
        <div className="topbar-actions"><div className="secure-chip"><ShieldCheck size={13} /> FIREBASE SECURE</div><span className="account-email" title={user.email || user.displayName || "Signed in"}>{user.displayName || user.email}</span><button className="settings-trigger" onClick={() => void onSignOut()} title="Sign out" aria-label="Sign out"><LogOut size={15} /><span>Sign out</span></button><button className="settings-trigger" onClick={() => setProductivityOpen(true)}><ClipboardList size={16} /><span>Workspace</span></button><button className="settings-trigger" onClick={() => setSettingsOpen(true)}><Settings size={17} /><span>Settings</span></button></div>
      </header>

      <section className="main-workspace">
        <div className="status-area"><StatusLabel status={status} /><div className="status-hint">{status === 'connected' || status === 'listening' ? 'Listening for your voice' : status === 'speaking' ? 'Generating a response' : status === 'connecting' ? 'Establishing a secure session' : 'Ready to connect'}</div></div>

        <AvatarView settings={settings} portraitUrl={portraitUrl} videoUrl={videoUrl} status={status} inputLevel={inputLevel} outputLevel={outputLevel} />

        <div className="assistant-meta"><span className="meta-line" /><span>{settings.synthEngine === 'gemini' ? 'GEMINI NEURAL ENGINE' : 'BROWSER CORE ENGINE'}</span><span className="meta-line" /></div>

        <div className="control-dock">
          <button className={`dock-button ${cameraActive ? 'dock-active' : ''}`} onClick={() => void toggleCamera()} aria-label={cameraActive ? 'Turn camera off' : 'Turn camera on'} title={cameraActive ? 'Turn camera off' : 'Turn camera on'}>
            {cameraActive ? <CameraOff size={20} /> : <Camera size={20} />}
          </button>
          <button className={`mic-button ${status !== 'ready' && status !== 'error' ? 'mic-active' : ''}`} onClick={() => void toggleAssistant()} aria-label={status === 'ready' || status === 'error' ? 'Connect assistant' : 'Disconnect assistant'}>
            {status === 'ready' || status === 'error' ? <Mic size={28} /> : <MicOff size={26} />}
          </button>
          <button className="dock-button" onClick={() => setSettingsOpen(true)} aria-label="Open settings" title="Voice and avatar settings"><Settings size={20} /></button>
        </div>

        <div className="control-caption">{status === 'ready' || status === 'error' ? 'TAP TO CONNECT' : 'TAP TO DISCONNECT'}</div>
        <div className="powered-line"><span className="powered-orb" /> POWERED BY {settings.synthEngine === 'gemini' ? 'GEMINI 3.8 LIVE' : 'BROWSER SPEECH'}</div>
      </section>

      <aside className="conversation-panel" aria-label="Conversation transcript">
        {messages.length ? (
          <>
            <div className="conversation-heading"><span>SESSION TRANSCRIPT</span><button onClick={() => setMessages([])}>CLEAR</button></div>
            <div className="conversation-list">
              {messages.map((message) => (
                <div className={`message message-${message.role}`} key={message.id}>
                  <div className="message-role">{message.role === 'user' ? 'YOU' : message.role === 'assistant' ? 'MINI ALEXA' : 'ACTION'}</div>
                  <div className="message-text">{message.text}</div>
                  {message.actionUrl ? <a href={message.actionUrl} target="_blank" rel="noreferrer" className="action-link"><ExternalLink size={13} /> Open link</a> : null}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          </>
        ) : (
          <div className="idle-hint"><Sparkles size={14} /> Your conversation will appear here</div>
        )}
      </aside>

      {youtubePanelOpen ? <YouTubePanel
        query={youtubeQuery} notice={youtubeNotice} videos={youtubeResults} activeVideo={activeYoutubeVideo}
        onClose={() => setYoutubePanelOpen(false)} onSelect={(video) => { setActiveYoutubeVideo(video); setYoutubeNotice(`Loaded ${video.title}. Press Play if playback is blocked.`); }}
        onControl={(action) => { const result = controlYouTube(action); setYoutubeNotice(result.message); }}
      /> : null}

      <form className="text-composer" onSubmit={(event) => void sendText(event)}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={'Ask Mini Alexa anything…'} aria-label="Message Mini Alexa" />
        <button type="submit" disabled={!draft.trim()}><span>Send</span><ChevronDown size={15} className="send-arrow" /></button>
      </form>

      {cameraActive ? <div className="camera-preview"><div className="preview-heading"><span><span className="record-dot" /> CAMERA ACTIVE</span><button onClick={() => void toggleCamera()} aria-label="Close camera preview"><X size={14} /></button></div><video ref={cameraVideoRef} muted playsInline autoPlay /></div> : null}
      {!cameraActive ? <video ref={cameraVideoRef} className="hidden-video" muted playsInline autoPlay /> : null}
      {cameraError ? <div className="camera-warning">{cameraError}</div> : null}

      {toast ? <div className="toast toast-error" role="alert"><CircleHelp size={16} /><span>{toast}</span><button onClick={() => setToast('')} aria-label="Dismiss message"><X size={14} /></button></div> : null}
      {reminderToast ? <div className="toast toast-reminder"><Check size={16} /><span>Reminder: {reminderToast}</span><button onClick={() => setReminderToast('')} aria-label="Dismiss reminder"><X size={14} /></button></div> : null}

      {reminders.length ? <div className="reminder-drawer"><div className="reminder-title">UPCOMING REMINDERS <span>{reminders.length}</span></div>{reminders.slice(0, 3).map((item) => <div className="reminder-item" key={item.id}><div><strong>{item.task}</strong><small>{new Date(item.dueAt).toLocaleString()}</small></div><button onClick={() => handleDismissReminder(item)} aria-label="Dismiss reminder"><X size={13} /></button></div>)}</div> : null}

      <footer className="footer-note">Mini Alexa v4.0 <span>·</span> Voice, vision, actions and media assistant</footer>

      {productivityOpen ? <ProductivityPanel onClose={() => setProductivityOpen(false)} onYouTubeSearch={searchYouTube} onMediaControl={controlYouTube} onActionLink={(label, url) => addMessage('system', label, url)} /> : null}

      {settingsOpen ? <SettingsPanel
        settings={settings} onChange={updateSettings} onClose={() => setSettingsOpen(false)}
        portraitFile={portraitFile} videoFile={videoFile}
        onUploadPortrait={uploadPortrait} onUploadVideo={uploadVideo}
        onClearPortrait={clearPortrait} onClearVideo={clearVideo} onRestore={restoreAvatar}
      /> : null}
    </main>
  );
}


function AuthLoading() {
  return <main className="auth-loading">Connecting to your secure account…</main>;
}

export default function App() {
  const { user, loading, signOut } = useFirebaseAuth();
  if (loading) return <AuthLoading />;
  if (!user) return <AuthScreen />;
  return <AssistantWorkspace user={user} onSignOut={signOut} />;
}
