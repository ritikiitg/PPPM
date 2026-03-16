import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useSound } from '../context/SoundContext';
import { capsuleApi } from '../services/api';
import VoiceInput from '../components/capsule/VoiceInput';
import MediaUpload from '../components/capsule/MediaUpload';
import styles from './CreateCapsulePage.module.css';

interface MediaFile {
  id: string;
  file: File;
  preview: string;
  type: 'image' | 'video' | 'audio';
}

type Step = 'input' | 'conversation' | 'processing' | 'preview';

const PROCESSING_STAGES = [
  { key: 'uploading', icon: 'UP', label: 'Uploading your memories...' },
  { key: 'understanding', icon: 'AI', label: 'Understanding your story...' },
  { key: 'planning', icon: 'PLAN', label: 'Planning your narrative...' },
  { key: 'generating', icon: 'GEN', label: 'Generating your capsule...' },
  { key: 'finalizing', icon: 'DONE', label: 'Finalizing your experience...' },
];

const SERVER_STAGE_MAP: Record<string, number> = {
  UPLOADING: 0,
  UNDERSTANDING: 1,
  PLANNING: 2,
  GENERATING: 3,
  FINALIZING: 4,
};

function parseActionPrompts(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // ignore
    }
    return [raw];
  }
  return [];
}

function parseNarrative(raw: any): any {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export default function CreateCapsulePage() {
  const { t, i18n } = useTranslation();
  const { playSound } = useSound();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('input');
  const [textInput, setTextInput] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([]);
  const [capsuleId, setCapsuleId] = useState<string | null>(null);

  const [aiMessages, setAiMessages] = useState<{ role: 'ai' | 'user'; text: string }[]>([]);
  const [conversationInput, setConversationInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const [processingStage, setProcessingStage] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState(45);
  const [processingProgress, setProcessingProgress] = useState(0);

  const [capsuleResult, setCapsuleResult] = useState<{
    title: string;
    narrative: any;
    actionPrompts: string[];
  } | null>(null);
  const [capsuleTitle, setCapsuleTitle] = useState('');

  const hasInput = textInput.trim() || voiceTranscript || mediaFiles.length > 0;

  const handleVoiceTranscript = (text: string) => {
    setVoiceTranscript(prev => (prev ? `${prev}\n${text}` : text));
  };

  const handleStartConversation = async () => {
    if (!hasInput) return;
    playSound('button');
    setStep('conversation');

    try {
      const res = await capsuleApi.create({ title: textInput.slice(0, 100) || 'My Memory' });
      const newCapsuleId = res.data.capsule.id as string;
      setCapsuleId(newCapsuleId);

      if (mediaFiles.length > 0) {
        await Promise.all(
          mediaFiles.map((media) =>
            capsuleApi.uploadMedia(newCapsuleId, media.file).catch((err) => {
              console.error('[CREATE] media upload failed:', media.file.name, err);
              return null;
            }),
          ),
        );
      }
    } catch {
      setCapsuleId(`local-${Date.now()}`);
    }

    setAiMessages([
      {
        role: 'ai',
        text: `Thanks for sharing your memory. Can you tell me more about how this moment made you feel and what changed after it?`,
      },
    ]);
  };

  const handleConversationSend = async () => {
    if (!conversationInput.trim()) return;
    playSound('button');

    const userMsg = conversationInput.trim();
    const nextHistory = [...aiMessages, { role: 'user' as const, text: userMsg }];
    setAiMessages(nextHistory);
    setConversationInput('');
    setAiLoading(true);

    const memory = [textInput, voiceTranscript].filter(Boolean).join('\n\n');
    try {
      const res = await capsuleApi.converse(
        capsuleId || 'temp',
        memory,
        nextHistory
          .filter(m => m.role === 'user')
          .map(m => ({ role: 'user', text: m.text })),
      );
      setAiMessages(prev => [...prev, { role: 'ai', text: res.data.response }]);
    } catch {
      const fallbacks = [
        'I can feel the strength in this memory. What specific action did you take that made the difference?',
        'Great detail. Who was around you, and how did they react to your growth in that moment?',
        'Perfect. I have enough context now and can generate your confidence capsule.',
      ];
      setAiMessages(prev => [
        ...prev,
        { role: 'ai', text: fallbacks[Math.min(prev.filter(m => m.role === 'user').length, fallbacks.length - 1)] },
      ]);
    }
    setAiLoading(false);
  };

  const handleStartProcessing = () => {
    playSound('button');
    setStep('processing');
    setProcessingStage(0);
    setProcessingProgress(0);
    setEtaSeconds(45);
  };

  useEffect(() => {
    if (step !== 'processing') return;

    const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    let cancelled = false;

    const run = async () => {
      const memory = [textInput, voiceTranscript].filter(Boolean).join('\n\n');
      const convoContext = aiMessages.map(m => `${m.role}: ${m.text}`).join('\n');

      try {
        if (!capsuleId || capsuleId.startsWith('local-')) {
          for (let i = 1; i <= 100; i++) {
            if (cancelled) return;
            setProcessingProgress(i);
            setProcessingStage(Math.min(4, Math.floor(i / 20)));
            setEtaSeconds(Math.max(0, 12 - Math.floor(i / 10)));
            await sleep(60);
          }

          const fallbackTitle = textInput.slice(0, 80) || 'My Confidence Moment';
          playSound('memory_ready');
          setCapsuleResult({
            title: fallbackTitle,
            narrative: [
              { type: 'text', content: `This memory shows your resilience and growth. You handled a difficult moment and turned it into progress.` },
              { type: 'text', content: 'Use this as proof that you can do hard things again tomorrow.' },
            ],
            actionPrompts: [
              'Take 3 deep breaths and replay this moment.',
              'Write one lesson from this memory.',
              'Take one concrete action tomorrow morning.',
            ],
          });
          setCapsuleTitle(fallbackTitle);
          setStep('preview');
          return;
        }

        const enqueueRes = await capsuleApi.generate(capsuleId, {
          memoryText: memory,
          conversationContext: convoContext,
          locale: i18n.language || 'en',
        });

        const jobId = enqueueRes.data.jobId;
        for (let attempt = 0; attempt < 180; attempt++) {
          if (cancelled) return;

          const statusRes = await capsuleApi.getGenerationJob(jobId);
          const job = statusRes.data.job;

          setProcessingStage(SERVER_STAGE_MAP[job.stage] ?? 0);
          setProcessingProgress(Math.max(0, Math.min(100, job.progress ?? 0)));
          setEtaSeconds(Math.max(0, job.etaSeconds ?? 0));

          if (job.status === 'COMPLETED') {
            let title = job.result?.title || 'My Confidence Moment';
            let narrative = parseNarrative(job.result?.narrative);
            let prompts = parseActionPrompts(job.result?.actionPrompts);

            if (!job.result) {
              const capsuleRes = await capsuleApi.get(capsuleId);
              const capsule = capsuleRes.data.capsule;
              title = capsule.title || title;
              narrative = parseNarrative(capsule.narrative);
              prompts = parseActionPrompts(capsule.actionPrompts);
            }

            playSound('memory_ready');
            setCapsuleResult({
              title,
              narrative,
              actionPrompts: prompts,
            });
            setCapsuleTitle(title);
            setStep('preview');
            return;
          }

          if (job.status === 'FAILED') {
            throw new Error(job.error || 'Generation failed');
          }

          await sleep(1500);
        }

        throw new Error('Generation timed out');
      } catch (err) {
        if (cancelled) return;
        console.error('[CREATE] generation failed:', err);

        const fallbackTitle = textInput.slice(0, 80) || 'My Confidence Moment';
        playSound('memory_ready');
        setCapsuleResult({
          title: fallbackTitle,
          narrative: [
            { type: 'text', content: 'Your memory has been preserved. You can still revisit and edit this capsule.' },
          ],
          actionPrompts: [
            'Replay this moment before your next challenge.',
            'Write down what this memory taught you.',
            'Use this confidence in one action tomorrow.',
          ],
        });
        setCapsuleTitle(fallbackTitle);
        setStep('preview');
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [step, textInput, voiceTranscript, aiMessages, capsuleId, playSound, i18n.language]);

  const handleSaveCapsule = async () => {
    playSound('button');
    if (capsuleId && capsuleTitle && !capsuleId.startsWith('local-')) {
      try {
        await capsuleApi.list();
      } catch {
        // ignore
      }
    }
    navigate('/dashboard');
  };

  const formatEta = useCallback((seconds: number) => {
    const s = Math.round(seconds);
    if (s <= 0) return 'Almost done...';
    if (s < 60) return `~${s}s remaining`;
    return `~${Math.ceil(s / 60)}m remaining`;
  }, []);

  const renderSegments = (narrative: any) => {
    if (!narrative) return null;
    if (typeof narrative === 'string') {
      return narrative.split('\n\n').map((p, i) => <p key={i}>{p}</p>);
    }
    if (Array.isArray(narrative)) {
      return narrative.map((seg, i) => {
        if (seg.type === 'image') {
          return (
            <div key={i} className={styles.mediaSegment}>
              <img src={seg.content} alt={seg.caption || 'Memory visual'} />
              {seg.caption ? <p className={styles.mediaCaption}>{seg.caption}</p> : null}
            </div>
          );
        }
        if (seg.type === 'audio') {
          return (
            <div key={i} className={styles.mediaSegment}>
              <audio controls src={seg.content} />
              {seg.caption ? <p className={styles.mediaCaption}>{seg.caption}</p> : null}
            </div>
          );
        }
        if (seg.type === 'video') {
          return (
            <div key={i} className={styles.mediaSegment}>
              <video controls src={seg.content} />
              {seg.caption ? <p className={styles.mediaCaption}>{seg.caption}</p> : null}
            </div>
          );
        }
        return <p key={i}>{seg.content}</p>;
      });
    }
    return null;
  };

  return (
    <div className={styles.container}>
      <div className={styles.stepIndicator}>
        {['input', 'conversation', 'processing', 'preview'].map((s, i) => (
          <div
            key={s}
            className={`${styles.stepDot} ${step === s ? styles.stepActive : ''} ${['input', 'conversation', 'processing', 'preview'].indexOf(step) > i ? styles.stepComplete : ''}`}
          >
            <span>{i + 1}</span>
          </div>
        ))}
      </div>

      {step === 'input' && (
        <div className={styles.stepContent}>
          <h1 className={styles.title}>{t('capsule.createTitle')}</h1>
          <p className={styles.subtitle}>{t('capsule.step1')}</p>

          <div className={styles.section}>
            <VoiceInput onTranscript={handleVoiceTranscript} />
            {voiceTranscript && (
              <div className={styles.transcriptPreview}>
                <span className={styles.transcriptLabel}>Voice transcript:</span>
                <p>{voiceTranscript}</p>
              </div>
            )}
          </div>

          <div className={styles.section}>
            <textarea
              className={`input ${styles.textArea}`}
              placeholder={t('capsule.textPrompt')}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              rows={4}
            />
          </div>

          <div className={styles.section}>
            <MediaUpload files={mediaFiles} onFilesChange={setMediaFiles} />
          </div>

          <button
            className={`btn btn-primary btn-lg ${styles.nextBtn}`}
            onClick={handleStartConversation}
            disabled={!hasInput}
          >
            {t('common.next')} - {t('capsule.step2')}
          </button>
        </div>
      )}

      {step === 'conversation' && (
        <div className={styles.stepContent}>
          <h2 className={styles.title}>{t('capsule.step2')}</h2>
          <p className={styles.subtitle}>Our GenAI is getting to know your memory better</p>

          <div className={styles.chatArea}>
            {aiMessages.map((msg, i) => (
              <div key={i} className={`${styles.chatMsg} ${msg.role === 'user' ? styles.chatUser : styles.chatAi}`}>
                <div className={styles.chatAvatar}>{msg.role === 'ai' ? 'AI' : 'YOU'}</div>
                <div className={styles.chatBubble}>
                  <p>{msg.text}</p>
                </div>
              </div>
            ))}
            {aiLoading && (
              <div className={`${styles.chatMsg} ${styles.chatAi}`}>
                <div className={styles.chatAvatar}>AI</div>
                <div className={styles.chatBubble}>
                  <div className={styles.typingDots}><span /><span /><span /></div>
                </div>
              </div>
            )}
          </div>

          <div className={styles.chatInputArea}>
            <input
              className={`input ${styles.chatInput}`}
              value={conversationInput}
              onChange={(e) => setConversationInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleConversationSend()}
              placeholder="Share more details..."
              disabled={aiLoading}
            />
            <button className="btn btn-primary btn-sm" onClick={handleConversationSend} disabled={!conversationInput.trim() || aiLoading}>
              Send
            </button>
          </div>

          <button className={`btn btn-warm btn-lg ${styles.nextBtn}`} onClick={handleStartProcessing}>
            Generate My Capsule
          </button>
        </div>
      )}

      {step === 'processing' && (
        <div className={styles.stepContent}>
          <h2 className={styles.title}>{t('capsule.step3')}</h2>

          <div className={styles.processingCard}>
            <div className={styles.progressBar}>
              <div className={styles.progressFill} style={{ width: `${processingProgress}%` }} />
            </div>
            <p className={styles.progressLabel}>{Math.round(processingProgress)}%</p>

            <div className={styles.stages}>
              {PROCESSING_STAGES.map((stage, i) => (
                <div key={stage.key} className={`${styles.stage} ${i <= processingStage ? styles.stageActive : ''} ${i < processingStage ? styles.stageComplete : ''}`}>
                  <span className={styles.stageIcon}>{stage.icon}</span>
                  <span className={styles.stageLabel}>{t(`capsule.processing.${stage.key}`) || stage.label}</span>
                  {i === processingStage && <span className={styles.stageDot} />}
                </div>
              ))}
            </div>

            <p className={styles.eta}>{formatEta(etaSeconds)}</p>
          </div>
        </div>
      )}

      {step === 'preview' && capsuleResult && (
        <div className={styles.stepContent}>
          <h2 className={styles.title}>{t('capsule.preview')}</h2>

          <div className={styles.previewCard}>
            <div className={styles.previewField}>
              <label className={styles.previewLabel}>{t('capsule.saveTitle')}</label>
              <input
                className={`input ${styles.titleInput}`}
                value={capsuleTitle}
                onChange={(e) => setCapsuleTitle(e.target.value)}
                placeholder={t('capsule.saveTitlePlaceholder')}
              />
            </div>

            <div className={styles.narrativeBox}>
              {renderSegments(capsuleResult.narrative)}
            </div>

            <div className={styles.actionPrompts}>
              <h4>{t('capsule.actionPrompts')}</h4>
              {capsuleResult.actionPrompts.map((ap, i) => (
                <div key={i} className={styles.actionItem}>
                  <p>{ap}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.previewActions}>
            <button className={`btn btn-primary btn-lg ${styles.saveBtn}`} onClick={handleSaveCapsule}>
              {t('capsule.saveBtn')}
            </button>
            <button className="btn btn-ghost" onClick={() => { playSound('button'); setStep('conversation'); }}>
              {t('capsule.regenerate')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
