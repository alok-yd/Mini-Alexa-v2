import type { MediaControlAction, RoutedCommand } from '../types';

const WEBSITES: Record<string, { label: string; url: string }> = {
  youtube: { label: 'YouTube', url: 'https://www.youtube.com' },
  'youtube music': { label: 'YouTube Music', url: 'https://music.youtube.com' },
  google: { label: 'Google', url: 'https://www.google.com' },
  gmail: { label: 'Gmail', url: 'https://mail.google.com' },
  github: { label: 'GitHub', url: 'https://github.com' },
  chatgpt: { label: 'ChatGPT', url: 'https://chatgpt.com' },
  spotify: { label: 'Spotify', url: 'https://open.spotify.com' },
  wikipedia: { label: 'Wikipedia', url: 'https://www.wikipedia.org' },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com' },
  instagram: { label: 'Instagram', url: 'https://www.instagram.com' },
};

function cleanText(value: string): string {
  return value.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
}

function parseDuration(unit: string): number {
  const normalized = unit.toLowerCase();
  if (normalized.startsWith('day')) return 24 * 60;
  if (normalized.startsWith('hour') || normalized.startsWith('hr')) return 60;
  return 1;
}

function parseMediaControl(text: string): MediaControlAction | null {
  const value = text.toLowerCase().replace(/[.!?]+$/, '').trim();
  if (/^(?:pause|pause the|pause my)(?: music| song| video| youtube| playback)?$/.test(value)) return 'pause';
  if (/^(?:resume|continue|unpause)(?: the| my)?(?: music| song| video| youtube| playback)?$/.test(value) || /^play(?: the| my)?(?:back)?$/.test(value)) return 'resume';
  if (/^(?:stop|stop the|stop my)(?: music| song| video| youtube| playback)?$/.test(value)) return 'stop';
  if (/^(?:next|skip|next song|skip song|play next|play next song)$/.test(value)) return 'next';
  if (/^(?:volume up|turn (?:the )?volume up|increase volume|make it louder|louder)$/.test(value)) return 'volume_up';
  if (/^(?:volume down|turn (?:the )?volume down|decrease volume|make it quieter|quieter)$/.test(value)) return 'volume_down';
  if (/^(?:mute|mute the music|mute youtube)$/.test(value)) return 'mute';
  if (/^(?:unmute|unmute the music|unmute youtube)$/.test(value)) return 'unmute';
  return null;
}

export function routeNaturalLanguageCommand(input: string): RoutedCommand | null {
  const text = cleanText(input)
    .replace(/^(?:(?:hey|hi|hello|okay|ok|achha|acha|please|alexa|mini alexa)[,\s]+)+/i, '')
    .trim();
  if (!text) return null;

  const control = parseMediaControl(text);
  if (control) return { kind: 'youtube.control', action: control };

  const openMatch = text.match(/^(?:open|launch|visit|go to|navigate to)\s+(.+)$/i);
  if (openMatch?.[1]) {
    const target = cleanText(openMatch[1]).replace(/^the\s+/i, '').replace(/^my\s+/i, '').replace(/\s+(?:app|website|site)$/i, '').toLowerCase();
    const known = WEBSITES[target];
    if (known) return { kind: 'website.open', ...known };

    const candidate = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(target)
      ? (/^https?:\/\//i.test(target) ? target : 'https://' + target)
      : '';
    if (candidate) {
      try {
        const url = new URL(candidate);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
          return { kind: 'website.open', label: url.hostname, url: url.toString() };
        }
      } catch { /* invalid website name; let Gemini handle the request */ }
    }
    return null;
  }

  const youtubeSearch = text.match(/^(?:search|find|look up)\s+(?:on\s+)?youtube\s+(?:for\s+)?(.+)$/i)
    || text.match(/^youtube\s+(?:search|find)\s+(?:for\s+)?(.+)$/i);
  if (youtubeSearch?.[1]) {
    const query = cleanText(youtubeSearch[1]).replace(/^(?:for\s+)?/i, '');
    if (query) return { kind: 'youtube.search', query, autoplay: true };
  }

  const playMatch = text.match(/^(?:play|put on|find me)\s+(.+)$/i);
  if (playMatch?.[1]) {
    let query = cleanText(playMatch[1]).replace(/\s+on\s+(?:youtube|youtube music)$/i, '');
    query = query.replace(/^(?:some|a|an|the)\s+/i, '');
    if (query && !/^(?:next|the next song)$/.test(query.toLowerCase())) {
      return { kind: 'youtube.search', query, autoplay: true };
    }
  }

  const reminderBefore = text.match(/^remind me to\s+(.+?)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)$/i);
  const reminderAfter = text.match(/^remind me\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)\s+to\s+(.+)$/i);
  if (reminderBefore || reminderAfter) {
    const task = cleanText(reminderBefore?.[1] || reminderAfter?.[3] || '');
    const amount = Number(reminderBefore?.[2] || reminderAfter?.[1]);
    const unit = String(reminderBefore?.[3] || reminderAfter?.[2] || 'minutes');
    const delayMinutes = amount * parseDuration(unit);
    if (task && Number.isFinite(delayMinutes) && delayMinutes >= 1 && delayMinutes <= 30 * 24 * 60) {
      return { kind: 'reminder.create', task, delayMinutes };
    }
  }

  return null;
}
