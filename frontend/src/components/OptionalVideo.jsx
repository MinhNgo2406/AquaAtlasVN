import { useState } from 'react';

export default function OptionalVideo({ className, source, label, poster }) {
  const [playing, setPlaying] = useState(false);

  return <>
    {playing && <video
      className={className}
      src={source}
      poster={poster}
      autoPlay
      muted
      loop
      playsInline
      aria-label={label}
      onError={() => setPlaying(false)}
    />}
    <button type="button" className="video-toggle" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
      {playing ? 'Dừng video' : 'Phát video'}
    </button>
  </>;
}
