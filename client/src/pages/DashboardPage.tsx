import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useSound } from '../context/SoundContext';
import { capsuleApi } from '../services/api';
import styles from './DashboardPage.module.css';

const MOTIVATIONAL_QUOTES = [
  "You've done incredible things before. You'll do them again.",
  "Every confident step forward started with a single memory of success.",
  "Your past victories are the blueprint for your future wins.",
  "Confidence isn't born — it's built from remembered moments of courage.",
  "You are stronger than you think. Your memories prove it.",
  "The best version of you already exists in your experiences.",
  "Today's doubt is tomorrow's 'I told you I could do it.'",
  "Your story is powerful. Let it fuel you.",
];

interface CapsulePreview {
  id: string;
  title: string;
  status: string;
  isFavorite: boolean;
  viewCount: number;
  createdAt: string;
  summary?: string;
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const { playSound } = useSound();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  // ----- Typewriter Quote -----
  const [quoteIndex, setQuoteIndex] = useState(Math.floor(Date.now() / (1000 * 60 * 30)) % MOTIVATIONAL_QUOTES.length);
  const [displayedText, setDisplayedText] = useState('');
  const [isTyping, setIsTyping] = useState(true);
  const quote = MOTIVATIONAL_QUOTES[quoteIndex];

  useEffect(() => {
    setIsTyping(true);
    setDisplayedText('');
    let i = 0;
    const interval = setInterval(() => {
      if (i < quote.length) {
        setDisplayedText(quote.slice(0, i + 1));
        i++;
      } else {
        clearInterval(interval);
        setIsTyping(false);
      }
    }, 35);
    return () => clearInterval(interval);
  }, [quoteIndex, quote]);

  // Rotate quote every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setQuoteIndex((prev) => (prev + 1) % MOTIVATIONAL_QUOTES.length);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // ----- Capsules -----
  const [capsules, setCapsules] = useState<CapsulePreview[]>([]);
  const [totalCapsules, setTotalCapsules] = useState(0);
  const [totalViews, setTotalViews] = useState(0);
  const [daysActive, setDaysActive] = useState(1);
  const [loadingCapsules, setLoadingCapsules] = useState(false);

  const fetchCapsules = useCallback(async () => {
    if (!user || user.isGuest) return;
    setLoadingCapsules(true);
    try {
      const res = await capsuleApi.list(1, 12);
      setCapsules(res.data.capsules || []);
      setTotalCapsules(res.data.total || 0);
      // Calculate total views from capsules
      const views = (res.data.capsules || []).reduce((sum: number, c: CapsulePreview) => sum + (c.viewCount || 0), 0);
      setTotalViews(views);
    } catch {
      // API might not be fully ready yet
    } finally {
      setLoadingCapsules(false);
    }
  }, [user]);

  useEffect(() => {
    fetchCapsules();
    // Calculate days active
    if (user && !user.isGuest) {
      setDaysActive(1); // Will be updated when profile API returns createdAt
    }
  }, [fetchCapsules, user]);

  const handleCreateCapsule = () => {
    playSound('button');
    navigate('/create');
  };

  const handleNeedBoost = async () => {
    playSound('button');
    try {
      const res = await capsuleApi.getBoost();
      if (res.data.capsule?.id) {
        playSound('memory_ready');
        navigate(`/capsule/${res.data.capsule.id}`);
      } else {
        navigate('/create');
      }
    } catch {
      navigate('/create');
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent, capsuleId: string) => {
    e.stopPropagation();
    playSound('button');
    try {
      await capsuleApi.toggleFavorite(capsuleId);
      setCapsules(prev => prev.map(c => c.id === capsuleId ? { ...c, isFavorite: !c.isFavorite } : c));
    } catch { /* ignore */ }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div className={styles.container}>
      {/* Motivational Quote with Typewriter */}
      <div className={styles.quoteSection}>
        <div className={styles.quoteCard}>
          <div className={styles.quoteIcon}>💫</div>
          <p className={styles.quoteText}>
            "{displayedText}"
            {isTyping && <span className={styles.cursor}>|</span>}
          </p>
        </div>
      </div>

      {/* Stats Bar */}
      <div className={styles.statsBar}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{totalCapsules}</span>
          <span className={styles.statLabel}>{t('dashboard.totalCapsules')}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{totalViews}</span>
          <span className={styles.statLabel}>{t('dashboard.totalViews')}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{daysActive}</span>
          <span className={styles.statLabel}>{t('dashboard.daysSinceJoined')}</span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className={styles.actions}>
        <button className={`btn btn-primary btn-lg ${styles.createBtn}`} onClick={handleCreateCapsule} id="create-capsule-btn">
          <span className={styles.createIcon}>✨</span>
          {t('dashboard.createCapsule')}
        </button>
        <button className={`btn btn-warm btn-lg ${styles.boostBtn}`} onClick={handleNeedBoost} id="need-boost-btn">
          <span className={styles.boostIcon}>⚡</span>
          {t('dashboard.needBoost')}
          <span className={styles.boostDesc}>{t('dashboard.needBoostDesc')}</span>
        </button>
      </div>

      {/* Guest Prompt */}
      {user?.isGuest && (
        <div className={styles.guestBanner}>
          <p>{t('dashboard.guestPrompt')}</p>
          <button className="btn btn-secondary btn-sm" onClick={() => { playSound('button'); navigate('/auth?mode=register'); }}>
            {t('auth.signUp')}
          </button>
        </div>
      )}

      {/* Past Capsules */}
      <div className={styles.capsuleSection}>
        <div className={styles.capsuleHeader}>
          <h2>{t('dashboard.pastCapsules')}</h2>
        </div>

        {loadingCapsules ? (
          <div className={styles.noCapsules}>
            <span className="spinner"></span>
          </div>
        ) : capsules.length > 0 ? (
          <div className={styles.capsuleGrid}>
            {capsules.map((c, i) => (
              <div
                key={c.id}
                className={styles.capsuleCard}
                onClick={() => { playSound('click'); navigate(`/capsule/${c.id}`); }}
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <div className={styles.capsuleCardThumb}>
                  <span className={styles.capsuleCardEmoji}>
                    {c.status === 'READY' ? '🎬' : c.status === 'PROCESSING' ? '⏳' : '📝'}
                  </span>
                </div>
                <div className={styles.capsuleCardBody}>
                  <h4 className={styles.capsuleCardTitle}>{c.title || 'Untitled Capsule'}</h4>
                  <p className={styles.capsuleCardDate}>{formatDate(c.createdAt)}</p>
                  <div className={styles.capsuleCardMeta}>
                    <span className={styles.capsuleCardViews}>👁 {c.viewCount}</span>
                    <button
                      className={`${styles.capsuleCardFav} ${c.isFavorite ? styles.favActive : ''}`}
                      onClick={(e) => handleToggleFavorite(e, c.id)}
                      aria-label={c.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                    >
                      {c.isFavorite ? '★' : '☆'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.noCapsules}>
            <div className={styles.emptyIcon}>📸</div>
            <p>{t('dashboard.noCapsules')}</p>
            <button className="btn btn-secondary" onClick={handleCreateCapsule}>
              {t('dashboard.createCapsule')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
