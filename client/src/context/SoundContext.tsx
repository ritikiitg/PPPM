import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';

type SoundType = 'click' | 'button' | 'memory_ready';

interface SoundContextType {
  isMuted: boolean;
  toggleMute: () => void;
  playSound: (type: SoundType) => void;
}

const SoundContext = createContext<SoundContextType | undefined>(undefined);

const soundFiles: Record<SoundType, string> = {
  click: '/sounds/click.wav',
  button: '/sounds/button.wav',
  memory_ready: '/sounds/memory_ready.wav',
};

const soundVolumes: Record<SoundType, number> = {
  click: 0.3,
  button: 0.5,
  memory_ready: 0.6,
};

// Pre-load audio elements
const audioCache: Record<string, HTMLAudioElement | null> = {};

function getAudio(type: SoundType): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!audioCache[type]) {
    const audio = new Audio(soundFiles[type]);
    audio.volume = soundVolumes[type];
    audioCache[type] = audio;
  }
  return audioCache[type];
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [isMuted, setIsMuted] = useState(() => {
    try {
      return localStorage.getItem('pppm_sound_muted') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('pppm_sound_muted', String(isMuted));
    } catch { /* ignore */ }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    setIsMuted(prev => !prev);
  }, []);

  const playSound = useCallback((type: SoundType) => {
    if (isMuted) return;
    const audio = getAudio(type);
    if (audio) {
      audio.currentTime = 0;
      audio.play().catch(() => { /* ignore autoplay errors */ });
    }
  }, [isMuted]);

  return (
    <SoundContext.Provider value={{ isMuted, toggleMute, playSound }}>
      {children}
    </SoundContext.Provider>
  );
}

export function useSound() {
  const context = useContext(SoundContext);
  if (!context) {
    throw new Error('useSound must be used within a SoundProvider');
  }
  return context;
}
