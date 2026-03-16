import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore';
import { useTheme } from '../context/ThemeContext';
import { useSound } from '../context/SoundContext';
import { userApi, authApi } from '../services/api';
import styles from './ProfilePage.module.css';

export default function ProfilePage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const { mode, setMode } = useTheme();
  const { isMuted, toggleMute, playSound } = useSound();

  // Editable fields
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password change
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    setName(user?.name || '');
  }, [user]);

  const handleSaveProfile = async () => {
    setSaving(true);
    setMessage(null);
    playSound('button');
    try {
      await userApi.updateProfile({ name });
      if (user) setUser({ ...user, name });
      setMessage({ type: 'success', text: t('settings.profileUpdated') || 'Profile updated!' });
      setIsEditing(false);
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to update' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setChangingPassword(true);
    setMessage(null);
    playSound('button');
    try {
      await authApi.changePassword(currentPassword, newPassword);
      setMessage({ type: 'success', text: 'Password changed successfully!' });
      setShowPasswordForm(false);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to change password' });
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className={styles.container}>
      <h1 className={styles.pageTitle}>{t('settings.profile')}</h1>

      {/* Status Message */}
      {message && (
        <div className={`${styles.message} ${message.type === 'error' ? styles.messageError : styles.messageSuccess}`}>
          {message.text}
        </div>
      )}

      {/* Profile Info Card */}
      <div className={styles.card}>
        <div className={styles.profileHeader}>
          <div className={styles.avatar}>
            {user?.name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || '?'}
          </div>
          <div className={styles.profileInfo}>
            {isEditing ? (
              <div className={styles.editForm}>
                <label className={styles.fieldLabel}>{t('auth.fullName')}</label>
                <input
                  type="text"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('auth.namePlaceholder')}
                />
                <div className={styles.editActions}>
                  <button className="btn btn-primary btn-sm" onClick={handleSaveProfile} disabled={saving}>
                    {saving ? '...' : t('settings.save') || 'Save'}
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => { setIsEditing(false); setName(user?.name || ''); }}>
                    {t('settings.cancel') || 'Cancel'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h3 className={styles.userName}>{user?.name || 'Guest User'}</h3>
                <p className={styles.userEmail}>{user?.email || 'No email'}</p>
                {!user?.isGuest && (
                  <button className="btn btn-ghost btn-sm" onClick={() => { playSound('click'); setIsEditing(true); }}>
                    ✏️ {t('settings.editProfile') || 'Edit Profile'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Appearance Card */}
      <div className={styles.card}>
        <h3 className={styles.cardTitle}>{t('settings.appearance')}</h3>

        {/* Theme */}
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

        {/* Sound */}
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

      {/* Security Card */}
      {!user?.isGuest && (
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>{t('settings.security')}</h3>

          {!showPasswordForm ? (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => { playSound('button'); setShowPasswordForm(true); }}
            >
              🔑 {t('settings.changePassword')}
            </button>
          ) : (
            <div className={styles.passwordForm}>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Current Password</label>
                <input
                  type="password"
                  className="input"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>New Password (min 10 chars)</label>
                <input
                  type="password"
                  className="input"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={10}
                  autoComplete="new-password"
                />
              </div>
              <div className={styles.editActions}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={handleChangePassword}
                  disabled={changingPassword || newPassword.length < 10}
                >
                  {changingPassword ? '...' : 'Change Password'}
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => { setShowPasswordForm(false); setCurrentPassword(''); setNewPassword(''); }}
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
