import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSound } from '../context/SoundContext';
import { capsuleApi } from '../services/api';
import styles from './CapsulePage.module.css';

interface CapsuleData {
  id: string;
  title: string;
  narrative: string;
  actionPrompts: string;
  summary: string;
  status: string;
  isFavorite: boolean;
  viewCount: number;
  createdAt: string;
  media?: { id: string; type: string; storageUri: string }[];
}

export default function CapsulePage() {
  const { t } = useTranslation();
  const { playSound } = useSound();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [capsule, setCapsule] = useState<CapsuleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [shareMsg, setShareMsg] = useState('');

  const fetchCapsule = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await capsuleApi.get(id);
      setCapsule(res.data.capsule);
      playSound('memory_ready');
    } catch {
      setCapsule(null);
    } finally {
      setLoading(false);
    }
  }, [id, playSound]);

  useEffect(() => { fetchCapsule(); }, [fetchCapsule]);

  const handleToggleFavorite = async () => {
    if (!capsule) return;
    playSound('button');
    try {
      const res = await capsuleApi.toggleFavorite(capsule.id);
      setCapsule(prev => prev ? { ...prev, isFavorite: res.data.isFavorite } : null);
    } catch { /* ignore */ }
  };

  const handleShare = async (method: 'copy' | 'native') => {
    playSound('button');
    setShowShareMenu(false);
    const shareData = {
      title: capsule?.title || 'My Confidence Capsule',
      text: capsule?.summary || 'Check out my confidence capsule on PPPM!',
      url: window.location.href,
    };

    if (method === 'native' && navigator.share) {
      try { await navigator.share(shareData); } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(`${shareData.title}\n${shareData.url}`);
      setShareMsg('Link copied!');
      setTimeout(() => setShareMsg(''), 2000);
    }
  };

  const handleDelete = async () => {
    if (!capsule || !confirm('Delete this capsule?')) return;
    playSound('button');
    try {
      await capsuleApi.delete(capsule.id);
      navigate('/dashboard');
    } catch { /* ignore */ }
  };

  const toggleFullscreen = () => {
    playSound('click');
    setIsFullscreen(!isFullscreen);
  };

  const parseActionPrompts = (raw: string | undefined): string[] => {
    if (!raw) return [];
    try { return JSON.parse(raw); } catch { return [raw]; }
  };

  const renderSegments = (raw: string | undefined) => {
    if (!raw) return null;
    let narrative: any = raw;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) narrative = parsed;
    } catch { /* keep as string */ }

    if (typeof narrative === 'string') {
      return narrative.split('\n\n').map((p: string, i: number) => <p key={i} className={styles.narrativePara}>{p}</p>);
    }
    if (Array.isArray(narrative)) {
      return narrative.map((seg: any, i: number) => {
        if (seg.type === 'image') {
          return (
            <div key={i} className={styles.mediaSegment}>
              <img src={seg.content} alt={seg.caption || 'visual'} />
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
        return <p key={i} className={styles.narrativePara}>{seg.content}</p>;
      });
    }
    return null;
  };

  const formatDate = (d: string) =>
    new Date(d).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

  if (loading) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}><span className="spinner" /></div>
      </div>
    );
  }

  if (!capsule) {
    return (
      <div className={styles.container}>
        <div className={styles.notFound}>
          <p className={styles.notFoundIcon}>🔍</p>
          <p>Capsule not found</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</button>
        </div>
      </div>
    );
  }

  const actionPrompts = parseActionPrompts(capsule.actionPrompts);

  // Full-screen Instagram-style viewer
  if (isFullscreen) {
    return (
      <div className={styles.fullscreen} onClick={toggleFullscreen}>
        <div className={styles.fullscreenContent} onClick={(e) => e.stopPropagation()}>
          <button className={styles.fullscreenClose} onClick={toggleFullscreen}>✕</button>

          <div className={styles.fullscreenHeader}>
            <h2 className={styles.fullscreenTitle}>{capsule.title}</h2>
            <span className={styles.fullscreenDate}>{formatDate(capsule.createdAt)}</span>
          </div>

          <div className={styles.fullscreenNarrative}>
            {renderSegments(capsule.narrative)}
          </div>

          {actionPrompts.length > 0 && (
            <div className={styles.fullscreenActions}>
              <h4>{t('capsule.actionPrompts')}</h4>
              {actionPrompts.map((ap, i) => (
                <p key={i} className={styles.fullscreenAction}>{ap}</p>
              ))}
            </div>
          )}

          <div className={styles.fullscreenFooter}>
            <button className={`btn btn-sm ${capsule.isFavorite ? 'btn-warm' : 'btn-ghost'}`} onClick={handleToggleFavorite}>
              {capsule.isFavorite ? '★' : '☆'} {capsule.isFavorite ? t('capsule.unfavorite') : t('capsule.favorite')}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => { toggleFullscreen(); setShowShareMenu(true); }}>
              🔗 {t('capsule.share')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Card view
  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <button className={styles.backBtn} onClick={() => { playSound('click'); navigate('/dashboard'); }}>
          ← Back
        </button>
        <div className={styles.headerActions}>
          <button className={styles.iconBtn} onClick={handleToggleFavorite} title={capsule.isFavorite ? 'Unfavorite' : 'Favorite'}>
            {capsule.isFavorite ? '★' : '☆'}
          </button>
          <button className={styles.iconBtn} onClick={() => setShowShareMenu(!showShareMenu)} title="Share">
            🔗
          </button>
          <button className={styles.iconBtn} onClick={handleDelete} title="Delete">
            🗑
          </button>
        </div>
      </div>

      {/* Share Menu */}
      {showShareMenu && (
        <div className={styles.shareMenu}>
          <button className="btn btn-ghost btn-sm" onClick={() => handleShare('copy')}>📋 Copy Link</button>
          {typeof navigator.share === 'function' && <button className="btn btn-ghost btn-sm" onClick={() => handleShare('native')}>📤 Share...</button>}
        </div>
      )}
      {shareMsg && <div className={styles.shareToast}>{shareMsg}</div>}

      {/* Capsule Card */}
      <div className={styles.capsuleCard} onClick={toggleFullscreen}>
        <div className={styles.capsuleThumb}>
          <span className={styles.capsuleEmoji}>
            {capsule.status === 'READY' ? '🎬' : capsule.status === 'PROCESSING' ? '⏳' : '📝'}
          </span>
          <span className={styles.expandHint}>Click to expand</span>
        </div>

        <div className={styles.capsuleBody}>
          <h1 className={styles.capsuleTitle}>{capsule.title || 'Untitled Capsule'}</h1>
          <div className={styles.capsuleMeta}>
            <span>{formatDate(capsule.createdAt)}</span>
            <span>👁 {capsule.viewCount} {t('capsule.views', { count: capsule.viewCount })}</span>
          </div>

          {capsule.summary && (
            <p className={styles.capsuleSummary}>{capsule.summary}</p>
          )}
        </div>
      </div>

      {/* Narrative */}
      {capsule.narrative && (
        <div className={styles.narrativeSection}>
          <h3>📖 Your Story</h3>
          <div className={styles.narrativeBox}>
            {renderSegments(capsule.narrative)}
          </div>
        </div>
      )}

      {/* Action Prompts */}
      {actionPrompts.length > 0 && (
        <div className={styles.actionSection}>
          <h3>🎯 {t('capsule.actionPrompts')}</h3>
          {actionPrompts.map((ap, i) => (
            <div key={i} className={styles.actionItem}>
              <p>{ap}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
