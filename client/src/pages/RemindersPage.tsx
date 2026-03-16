import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSound } from '../context/SoundContext';
import { reminderApi } from '../services/api';
import styles from './RemindersPage.module.css';

interface Reminder {
  id: string;
  kind: 'MANUAL' | 'SMART';
  messageType: string;
  scheduledAt: string | null;
  rrule: string | null;
  smartReason: string | null;
  enabled: boolean;
  snoozedUntil: string | null;
}

interface ReminderPrefs {
  timezone: string;
  quietStart: string | null;
  quietEnd: string | null;
  dailyCap: number;
  webPush: boolean;
  email: boolean;
  optOutAll: boolean;
}

const MESSAGE_TYPES = [
  { value: 'POSITIVE_THOUGHT', label: '💭 Positive Thought', emoji: '💭' },
  { value: 'MEMORY_BOOST', label: '⚡ Memory Boost', emoji: '⚡' },
  { value: 'EVENT_PREP', label: '📅 Event Preparation', emoji: '📅' },
];

const FREQUENCY_OPTIONS = [
  { value: '', label: 'One-time' },
  { value: 'FREQ=DAILY', label: 'Daily' },
  { value: 'FREQ=WEEKLY', label: 'Weekly' },
  { value: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', label: 'Mon/Wed/Fri' },
];

export default function RemindersPage() {
  const { t } = useTranslation();
  const { playSound } = useSound();

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [smartSuggestion, setSmartSuggestion] = useState<Reminder | null>(null);
  const [prefs, setPrefs] = useState<ReminderPrefs>({
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    quietStart: '22:00', quietEnd: '07:00',
    dailyCap: 5, webPush: true, email: false, optOutAll: false,
  });
  const [showCreate, setShowCreate] = useState(false);
  const [newTime, setNewTime] = useState('09:00');
  const [newType, setNewType] = useState('MEMORY_BOOST');
  const [newFreq, setNewFreq] = useState('');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>('default');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [remRes, prefRes, smartRes] = await Promise.all([
        reminderApi.list(),
        reminderApi.getPreferences(),
        reminderApi.getSmartSuggestion()
      ]);
      
      if (remRes.success) setReminders(remRes.data.reminders);
      if (prefRes.success && prefRes.data.preferences) {
        setPrefs(p => ({ ...p, ...prefRes.data.preferences }));
      }
      if (smartRes.success && smartRes.data.suggestion) {
        setSmartSuggestion({
          id: 'smart-suggestion',
          kind: 'SMART',
          messageType: smartRes.data.suggestion.messageType,
          scheduledAt: smartRes.data.suggestion.suggestedTime,
          smartReason: smartRes.data.suggestion.smartReason,
          rrule: null,
          enabled: true,
          snoozedUntil: null,
        });
      }
    } catch {
      setMessage({ type: 'error', text: 'Failed to load reminders' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    if ('Notification' in window) {
      setPushPermission(Notification.permission);
    }
  }, []);

  const requestPushPermission = async () => {
    playSound('button');
    if (!('Notification' in window)) {
      setMessage({ type: 'error', text: 'Push notifications not supported in this browser' });
      return;
    }
    const perm = await Notification.requestPermission();
    setPushPermission(perm);
    if (perm === 'granted') {
      setPrefs(p => ({ ...p, webPush: true }));
      setMessage({ type: 'success', text: 'Push notifications enabled!' });
    } else {
      setMessage({ type: 'error', text: 'Notifications blocked. You can still see reminders in-app.' });
    }
  };

  const updatePref = async (updates: Partial<ReminderPrefs>) => {
    try {
      const newPrefs = { ...prefs, ...updates };
      setPrefs(newPrefs);
      await reminderApi.updatePreferences(newPrefs);
    } catch {
      setMessage({ type: 'error', text: 'Failed to update preferences' });
    }
  };

  const handleCreateReminder = async () => {
    playSound('button');
    const now = new Date();
    const [hours, minutes] = newTime.split(':').map(Number);
    const scheduledAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
    if (scheduledAt <= now) scheduledAt.setDate(scheduledAt.getDate() + 1);

    try {
      const res = await reminderApi.create({
        messageType: newType,
        scheduledAt: scheduledAt.toISOString(),
        rrule: newFreq || undefined,
      });
      if (res.success) {
        setReminders(prev => [...prev, res.data.reminder]);
        setShowCreate(false);
        setMessage({ type: 'success', text: 'Reminder created!' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Failed to create reminder' });
    }
  };

  const handleToggleReminder = async (id: string, currentEnabled: boolean) => {
    playSound('click');
    if (id === 'smart-suggestion') {
      // Create it instead
      if (!smartSuggestion) return;
      try {
        const res = await reminderApi.create({
          messageType: smartSuggestion.messageType,
          scheduledAt: smartSuggestion.scheduledAt || undefined,
        });
        if (res.success) {
          setReminders(prev => [...prev, { ...res.data.reminder, kind: 'SMART', smartReason: smartSuggestion.smartReason }]);
          setSmartSuggestion(null);
          setMessage({ type: 'success', text: 'Smart reminder enabled!' });
        }
      } catch { /* ignore */ }
      return;
    }

    setReminders(prev => prev.map(r => r.id === id ? { ...r, enabled: !currentEnabled } : r));
    try {
      await reminderApi.update(id, { enabled: !currentEnabled });
    } catch { /* ignore */ }
  };

  const handleSnooze = async (id: string) => {
    if (id === 'smart-suggestion') return;
    playSound('button');
    const snoozedUntil = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30 min
    setReminders(prev => prev.map(r => r.id === id ? { ...r, snoozedUntil } : r));
    try {
      await reminderApi.update(id, { snoozedUntil });
    } catch { /* ignore */ }
    setMessage({ type: 'success', text: 'Snoozed for 30 minutes' });
  };

  const handleDelete = async (id: string) => {
    if (id === 'smart-suggestion') {
      setSmartSuggestion(null);
      return;
    }
    playSound('click');
    setReminders(prev => prev.filter(r => r.id !== id));
    try {
      await reminderApi.delete(id);
    } catch { /* ignore */ }
  };

  const formatTime = (iso: string) => {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getFreqLabel = (rrule: string | null) => {
    if (!rrule) return 'One-time';
    return FREQUENCY_OPTIONS.find(f => f.value === rrule)?.label || rrule;
  };

  const allReminders = [...reminders, ...(smartSuggestion ? [smartSuggestion] : [])];

  if (loading) return <div className={styles.container}><div className="spinner" style={{margin: '40px auto'}}></div></div>;

  return (
    <div className={styles.container}>
      <div className={styles.headerRow}>
        <h1 className={styles.pageTitle}>🔔 {t('reminders.title')}</h1>
        <button className="btn btn-primary btn-sm" onClick={() => { playSound('button'); setShowCreate(!showCreate); }}>
          + {t('reminders.createReminder')}
        </button>
      </div>

      {message && (
        <div className={`${styles.message} ${message.type === 'error' ? styles.messageError : styles.messageSuccess}`}>
          {message.text}
        </div>
      )}

      {/* Push Permission Banner */}
      {pushPermission !== 'granted' && !prefs.optOutAll && (
        <div className={styles.permBanner}>
          <p>🔔 Enable push notifications to get reminded at the perfect time</p>
          <button className="btn btn-primary btn-sm" onClick={requestPushPermission}>
            Enable Notifications
          </button>
        </div>
      )}

      {/* Create Form */}
      {showCreate && (
        <div className={styles.createForm}>
          <h3>{t('reminders.createReminder')}</h3>

          <div className={styles.formRow}>
            <label>{t('reminders.time')}</label>
            <input type="time" className="input" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
          </div>

          <div className={styles.formRow}>
            <label>{t('reminders.messageType')}</label>
            <div className={styles.typeGrid}>
              {MESSAGE_TYPES.map((mt) => (
                <button
                  key={mt.value}
                  className={`${styles.typeBtn} ${newType === mt.value ? styles.typeActive : ''}`}
                  onClick={() => { playSound('click'); setNewType(mt.value); }}
                >
                  {mt.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.formRow}>
            <label>{t('reminders.frequency')}</label>
            <select className="input" value={newFreq} onChange={(e) => setNewFreq(e.target.value)}>
              {FREQUENCY_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>

          <div className={styles.createActions}>
            <button className="btn btn-primary btn-sm" onClick={handleCreateReminder}>Create</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowCreate(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Reminder List */}
      <div className={styles.reminderList}>
        {allReminders.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyIcon}>⏰</p>
            <p>{t('reminders.noReminders')}</p>
          </div>
        ) : (
          allReminders.map((r, i) => (
            <div key={r.id} className={`${styles.reminderCard} ${!r.enabled ? styles.reminderDisabled : ''}`}
              style={{ animationDelay: `${i * 60}ms` }}>
              <div className={styles.reminderLeft}>
                <span className={styles.reminderEmoji}>
                  {MESSAGE_TYPES.find(m => m.value === r.messageType)?.emoji || '🔔'}
                </span>
                <div className={styles.reminderInfo}>
                  <p className={styles.reminderType}>
                    {MESSAGE_TYPES.find(m => m.value === r.messageType)?.label || r.messageType}
                    {r.kind === 'SMART' && <span className={styles.smartBadge}>AI</span>}
                  </p>
                  <p className={styles.reminderTime}>
                    {r.scheduledAt && formatTime(r.scheduledAt)}
                    {r.rrule && ` · ${getFreqLabel(r.rrule)}`}
                  </p>
                  {r.smartReason && (
                    <p className={styles.whyThis}>💡 {r.smartReason}</p>
                  )}
                </div>
              </div>
              <div className={styles.reminderActions}>
                <button className={styles.toggleBtn} onClick={() => handleToggleReminder(r.id, r.enabled)}
                  title={r.enabled ? 'Disable' : 'Enable'}>
                  {r.enabled ? '✅' : '⬜'}
                </button>
                {r.id !== 'smart-suggestion' && (
                  <button className={styles.snoozeBtn} onClick={() => handleSnooze(r.id)} title="Snooze 30min">
                    💤
                  </button>
                )}
                <button className={styles.deleteBtn} onClick={() => handleDelete(r.id)} title="Delete">
                  ✕
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Preferences */}
      <div className={styles.prefsCard}>
        <h3>⚙️ {t('settings.notifications')}</h3>

        <div className={styles.prefRow}>
          <span>{t('settings.quietHours')}</span>
          <span className={styles.prefValue}>{prefs.quietStart} — {prefs.quietEnd}</span>
        </div>

        <div className={styles.prefRow}>
          <span>{t('settings.dailyCap')}</span>
          <div className={styles.capControl}>
            <button className={styles.capBtn} onClick={() => { playSound('click'); updatePref({ dailyCap: Math.max(1, prefs.dailyCap - 1) }); }}>−</button>
            <span>{prefs.dailyCap}</span>
            <button className={styles.capBtn} onClick={() => { playSound('click'); updatePref({ dailyCap: Math.min(20, prefs.dailyCap + 1) }); }}>+</button>
          </div>
        </div>

        <div className={styles.prefRow}>
          <span>{t('settings.webPush')}</span>
          <button
            className={`btn btn-sm ${prefs.webPush ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { playSound('button'); updatePref({ webPush: !prefs.webPush }); }}
          >
            {prefs.webPush ? 'On' : 'Off'}
          </button>
        </div>

        <div className={styles.prefRow}>
          <span>{t('settings.optOutAll')}</span>
          <button
            className={`btn btn-sm ${prefs.optOutAll ? 'btn-danger' : 'btn-ghost'}`}
            onClick={() => { playSound('button'); updatePref({ optOutAll: !prefs.optOutAll }); }}
          >
            {prefs.optOutAll ? 'All Off' : 'Active'}
          </button>
        </div>
      </div>
    </div>
  );
}
