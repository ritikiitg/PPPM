import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { useSound } from '../context/SoundContext';
import { useAuthStore } from '../stores/authStore';
import { userApi } from '../services/api';
import styles from './SettingsPage.module.css';

const LANGUAGES = [
  { code: 'en', label: 'English', flag: '🇺🇸' },
  { code: 'hi', label: 'हिन्दी', flag: '🇮🇳' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'zh-CN', label: '中文', flag: '🇨🇳' },
  { code: 'de', label: 'Deutsch', flag: '🇩🇪' },
];

interface SessionInfo {
  id: string;
  deviceName: string | null;
  lastActiveAt: string;
  createdAt: string;
  rememberMe: boolean;
}

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { mode, setMode } = useTheme();
  const { isMuted, toggleMute, playSound } = useSound();
  const user = useAuthStore((s) => s.user);

  // Sessions
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Delete account
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Messages
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchSessions = useCallback(async () => {
    if (!user || user.isGuest) return;
    setLoadingSessions(true);
    try {
      const res = await userApi.getSessions();
      setSessions(res.data.sessions || []);
    } catch { /* ignore */ }
    finally { setLoadingSessions(false); }
  }, [user]);

  useEffect(() => { fetchSessions(); }, [fetchSessions]);

  const changeLanguage = (lang: string) => {
    playSound('button');
    i18n.changeLanguage(lang);
    if (user && !user.isGuest) {
      userApi.updateProfile({ locale: lang }).catch(() => {});
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    playSound('button');
    try {
      await userApi.revokeSession(sessionId);
      setSessions(prev => prev.filter(s => s.id !== sessionId));
      setMessage({ type: 'success', text: 'Session revoked' });
    } catch {
      setMessage({ type: 'error', text: 'Failed to revoke session' });
    }
  };

  const handleRevokeAll = async () => {
    playSound('button');
    try {
      await userApi.revokeAllSessions();
      fetchSessions();
      setMessage({ type: 'success', text: 'All other sessions revoked' });
    } catch {
      setMessage({ type: 'error', text: 'Failed to revoke sessions' });
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    setDeleting(true);
    playSound('button');
    try {
      await userApi.requestDeletion();
      setMessage({ type: 'success', text: 'Account locked. Deletion scheduled in 30 days.' });
      setShowDeleteConfirm(false);
    } catch {
      setMessage({ type: 'error', text: 'Failed to schedule deletion' });
    } finally {
      setDeleting(false);
    }
  };

  const formatSessionDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className={styles.container}>
      <h1 className={styles.pageTitle}>{t('settings.title')}</h1>

      {message && (
        <div className={`${styles.message} ${message.type === 'error' ? styles.messageError : styles.messageSuccess}`}>
          {message.text}
        </div>
      )}

      {/* Language */}
      <div className={styles.card}>
        <h3 className={styles.cardTitle}>🌍 {t('settings.language')}</h3>
        <div className={styles.langGrid}>
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              className={`${styles.langBtn} ${i18n.language === lang.code ? styles.langActive : ''}`}
              onClick={() => changeLanguage(lang.code)}
            >
              <span className={styles.langFlag}>{lang.flag}</span>
              <span>{lang.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Appearance */}
      <div className={styles.card}>
        <h3 className={styles.cardTitle}>🎨 {t('settings.appearance')}</h3>

        <div className={styles.settingRow}>
          <span className={styles.settingLabel}>{t('settings.theme')}</span>
          <div className={styles.btnGroup}>
            {(['light', 'dark', 'system'] as const).map((m) => (
              <button
                key={m}
                className={`btn btn-sm ${mode === m ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => { setMode(m); playSound('button'); }}
              >
                {m === 'light' ? '☀️' : m === 'dark' ? '🌙' : '💻'}{' '}
                {t(`settings.theme${m.charAt(0).toUpperCase() + m.slice(1)}` as 'settings.themeLight')}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.settingRow}>
          <span className={styles.settingLabel}>{t('settings.sound')}</span>
          <button
            className={`btn btn-sm ${isMuted ? 'btn-ghost' : 'btn-primary'}`}
            onClick={() => { playSound('button'); toggleMute(); }}
          >
            {isMuted ? '🔇 ' : '🔊 '}{isMuted ? t('settings.soundOff') : t('settings.soundOn')}
          </button>
        </div>
      </div>

      {/* Security & Sessions */}
      {!user?.isGuest && (
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>🔐 {t('settings.security')}</h3>

          {/* 2FA placeholder */}
          <div className={styles.settingRow}>
            <div>
              <p className={styles.settingLabel}>{t('settings.twoFactor')}</p>
              <p className={styles.settingDesc}>{t('settings.twoFactorDesc')}</p>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => playSound('button')}>
              {t('settings.enable') || 'Enable'}
            </button>
          </div>

          {/* Active Sessions */}
          <div className={styles.sessionsSection}>
            <div className={styles.sessionsHeader}>
              <h4>📱 {t('settings.linkedDevices')}</h4>
              {sessions.length > 1 && (
                <button className="btn btn-danger btn-sm" onClick={handleRevokeAll}>
                  {t('settings.revokeAll')}
                </button>
              )}
            </div>

            {loadingSessions ? (
              <div className={styles.sessionLoading}><span className="spinner"></span></div>
            ) : sessions.length > 0 ? (
              <div className={styles.sessionList}>
                {sessions.map((s, i) => (
                  <div key={s.id} className={styles.sessionItem} style={{ animationDelay: `${i * 60}ms` }}>
                    <div className={styles.sessionInfo}>
                      <p className={styles.sessionDevice}>
                        {s.deviceName ? s.deviceName.split('/')[0].trim().slice(0, 40) : 'Unknown device'}
                        {i === 0 && <span className={styles.currentBadge}>Current</span>}
                      </p>
                      <p className={styles.sessionDate}>
                        Last active: {formatSessionDate(s.lastActiveAt)}
                        {s.rememberMe && ' · Remember me'}
                      </p>
                    </div>
                    {i !== 0 && (
                      <button className="btn btn-ghost btn-sm" onClick={() => handleRevokeSession(s.id)}>
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.noSessions}>No other active sessions</p>
            )}
          </div>
        </div>
      )}

      {/* Danger Zone */}
      {!user?.isGuest && (
        <div className={styles.dangerCard}>
          <h3 className={styles.cardTitle}>⚠️ {t('settings.deleteAccount')}</h3>
          <p className={styles.dangerDesc}>{t('settings.deleteWarning')}</p>

          {!showDeleteConfirm ? (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => { playSound('button'); setShowDeleteConfirm(true); }}
            >
              {t('settings.deleteConfirm')}
            </button>
          ) : (
            <div className={styles.deleteForm}>
              <p className={styles.deleteInstructions}>
                Type <strong>DELETE</strong> to confirm:
              </p>
              <input
                type="text"
                className="input"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
              />
              <div className={styles.deleteActions}>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={handleDeleteAccount}
                  disabled={deleteConfirmText !== 'DELETE' || deleting}
                >
                  {deleting ? '...' : 'Confirm Deletion'}
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(''); }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
