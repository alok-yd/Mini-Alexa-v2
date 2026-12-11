import { ExternalLink, Pause, Play, SkipForward, Volume2, X } from 'lucide-react';
import type { MediaControlAction, YouTubeVideo } from '../types';

interface YouTubePanelProps {
  query: string;
  notice: string;
  videos: YouTubeVideo[];
  activeVideo: YouTubeVideo | null;
  onClose: () => void;
  onSelect: (video: YouTubeVideo) => void;
  onControl: (action: MediaControlAction) => void;
}

export function YouTubePanel({
  query, notice, videos, activeVideo, onClose, onSelect, onControl,
}: YouTubePanelProps) {
  const embedUrl = activeVideo
    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeVideo.videoId)}?autoplay=1&controls=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}&rel=0&playsinline=1`
    : '';

  return (
    <aside className="youtube-panel" aria-label="YouTube media player">
      <div className="youtube-panel-header">
        <div>
          <div className="youtube-panel-eyebrow">MINI ALEXA MEDIA</div>
          <strong>{query ? `YouTube · ${query}` : 'YouTube Player'}</strong>
        </div>
        <button className="youtube-close" onClick={onClose} aria-label="Close YouTube panel"><X size={17} /></button>
      </div>

      {activeVideo ? (
        <div className="youtube-player-wrap">
          <iframe
            id="mini-alexa-youtube-player"
            key={activeVideo.videoId}
            src={embedUrl}
            title={activeVideo.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      ) : null}

      {notice ? <p className="youtube-notice">{notice}</p> : null}

      {videos.length ? (
        <div className="youtube-results">
          {videos.map((video) => (
            <button
              className={activeVideo?.videoId === video.videoId ? 'youtube-result selected' : 'youtube-result'}
              key={video.videoId}
              onClick={() => onSelect(video)}
            >
              <img src={video.thumbnail} alt="" loading="lazy" />
              <span className="youtube-result-copy">
                <strong>{video.title}</strong>
                <small>{video.channelTitle}</small>
              </span>
              <Play size={15} />
            </button>
          ))}
        </div>
      ) : null}

      {activeVideo ? (
        <div className="youtube-controls" aria-label="Media controls">
          <button onClick={() => onControl('resume')} aria-label="Play"><Play size={16} /></button>
          <button onClick={() => onControl('pause')} aria-label="Pause"><Pause size={16} /></button>
          <button onClick={() => onControl('next')} aria-label="Next video"><SkipForward size={16} /></button>
          <button onClick={() => onControl('volume_up')} aria-label="Volume up"><Volume2 size={16} /></button>
          <a href={activeVideo.url} target="_blank" rel="noreferrer" aria-label="Open on YouTube"><ExternalLink size={15} /></a>
        </div>
      ) : null}
    </aside>
  );
}
