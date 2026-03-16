import { useState, useRef, useCallback, useEffect } from 'react';
import { useSound } from '../../context/SoundContext';
import styles from './VoiceInput.module.css';

interface VoiceInputProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

export default function VoiceInput({ onTranscript, disabled }: VoiceInputProps) {
  const { playSound } = useSound();
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const [amplitude, setAmplitude] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const durationRef = useRef(0); // ref to avoid stale closure
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef('');

  // Format duration as mm:ss
  const formatDuration = (s: number) => {
    const mins = Math.floor(s / 60).toString().padStart(2, '0');
    const secs = (s % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  // Visualize amplitude
  const updateAmplitude = useCallback(() => {
    if (analyserRef.current) {
      const data = new Uint8Array(analyserRef.current.fftSize);
      analyserRef.current.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      setAmplitude(Math.sqrt(sum / data.length));
    }
    animFrameRef.current = requestAnimationFrame(updateAmplitude);
  }, []);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Start real-time speech recognition if available
      transcriptRef.current = '';
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (event: any) => {
          let finalText = '';
          for (let i = 0; i < event.results.length; i++) {
            if (event.results[i].isFinal) {
              finalText += event.results[i][0].transcript + ' ';
            }
          }
          if (finalText.trim()) {
            transcriptRef.current = finalText.trim();
          }
        };
        recognition.onerror = () => {};
        recognition.start();
        recognitionRef.current = recognition;
      }

      const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        setAmplitude(0);

        // Stop speech recognition
        if (recognitionRef.current) {
          recognitionRef.current.stop();
          recognitionRef.current = null;
        }

        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);

        // Use real transcript if captured, otherwise provide audio link
        const dur = formatDuration(durationRef.current);
        if (transcriptRef.current) {
          onTranscript(transcriptRef.current);
        } else {
          onTranscript(`[Voice recording - ${dur}]`);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setIsPaused(false);
      setDuration(0);
      durationRef.current = 0;
      setAudioUrl(null);
      playSound('button');

      // Start timer using ref to avoid stale closure
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setDuration(durationRef.current);
      }, 1000);

      updateAmplitude();
    } catch (err) {
      console.error('Microphone access denied:', err);
      onTranscript('[Microphone access denied — please allow microphone access in your browser]');
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      if (timerRef.current) clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      playSound('click');
    }
  };

  const resumeRecording = () => {
    if (mediaRecorderRef.current?.state === 'paused') {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      timerRef.current = window.setInterval(() => {
        setDuration(prev => prev + 1);
      }, 1000);
      updateAmplitude();
      playSound('click');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setIsPaused(false);
      if (timerRef.current) clearInterval(timerRef.current);
      playSound('button');
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (mediaRecorderRef.current?.state !== 'inactive') {
        mediaRecorderRef.current?.stop();
      }
    };
  }, []);

  const ringScale = 1 + amplitude * 2;

  return (
    <div className={styles.container}>
      {/* Amplitude Ring */}
      <div className={styles.ringWrapper}>
        <div
          className={`${styles.ring} ${isRecording && !isPaused ? styles.ringActive : ''}`}
          style={{ transform: `scale(${ringScale})` }}
        />
        <button
          className={`${styles.micBtn} ${isRecording ? styles.micRecording : ''}`}
          onClick={isRecording ? stopRecording : startRecording}
          disabled={disabled}
          aria-label={isRecording ? 'Stop recording' : 'Start recording'}
        >
          {isRecording ? '⏹' : '🎙️'}
        </button>
      </div>

      {/* Duration / Status */}
      <div className={styles.status}>
        {isRecording ? (
          <>
            <span className={styles.recordingDot} />
            <span className={styles.durationText}>{formatDuration(duration)}</span>
            {isPaused && <span className={styles.pausedLabel}>Paused</span>}
          </>
        ) : audioUrl ? (
          <span className={styles.hint}>✅ Recording captured</span>
        ) : (
          <span className={styles.hint}>Tap to record your memory</span>
        )}
      </div>

      {/* Audio Preview */}
      {audioUrl && !isRecording && (
        <audio src={audioUrl} controls className={styles.audioPreview} />
      )}

      {/* Pause/Resume (only when recording) */}
      {isRecording && (
        <button
          className={styles.pauseBtn}
          onClick={isPaused ? resumeRecording : pauseRecording}
        >
          {isPaused ? '▶ Resume' : '⏸ Pause'}
        </button>
      )}
    </div>
  );
}
