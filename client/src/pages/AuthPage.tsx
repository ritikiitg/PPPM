import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useSound } from '../context/SoundContext';
import { useTheme } from '../context/ThemeContext';
import styles from './AuthPage.module.css';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

function getPasswordStrength(pw: string): number {
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  return Math.min(score, 4);
}

export default function AuthPage() {
  const { t } = useTranslation();
  const { playSound } = useSound();
  const { toggleTheme, mode: themeMode } = useTheme();
  const { login, register, guestLogin, isLoading, error, clearError } = useAuthStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [authMode, setAuthMode] = useState<AuthMode>((params.get('mode') as AuthMode) || 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [captchaChecked, setCaptchaChecked] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || '';
  const turnstileWidgetRef = useRef<string | number | null>(null);

  useEffect(() => {
    clearError();
    setLocalError(null);
  }, [authMode, clearError]);

  const renderTurnstile = useCallback(() => {
    const turnstile = (window as any).turnstile;
    if (!turnstile || !turnstileSiteKey) return;

    const container = document.getElementById('turnstile-container');
    if (!container) return;

    container.innerHTML = '';
    setCaptchaToken('');
    setCaptchaChecked(false);

    turnstileWidgetRef.current = turnstile.render('#turnstile-container', {
      sitekey: turnstileSiteKey,
      callback: (token: string) => {
        setCaptchaToken(token);
        setCaptchaChecked(true);
      },
      'expired-callback': () => {
        setCaptchaToken('');
        setCaptchaChecked(false);
      },
      'error-callback': () => {
        setCaptchaToken('');
        setCaptchaChecked(false);
      },
    });
  }, [turnstileSiteKey]);

  useEffect(() => {
    if (!(authMode === 'login' || authMode === 'register')) return;
    if (!turnstileSiteKey) return;

    if ((window as any).turnstile) {
      renderTurnstile();
      return;
    }

    const existing = document.querySelector('script[data-turnstile="true"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', renderTurnstile, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.turnstile = 'true';
    script.onload = renderTurnstile;
    document.head.appendChild(script);
  }, [authMode, turnstileSiteKey, renderTurnstile]);

  const getCaptchaTokenForApi = useCallback(() => {
    if (turnstileSiteKey) return captchaToken || undefined;
    return captchaChecked ? 'checkbox-passed' : undefined;
  }, [turnstileSiteKey, captchaToken, captchaChecked]);

  const isCaptchaSatisfied = useCallback(() => {
    if (turnstileSiteKey) return Boolean(captchaToken);
    return captchaChecked;
  }, [turnstileSiteKey, captchaToken, captchaChecked]);

  const passwordStrength = getPasswordStrength(password);
  const strengthLabel = ['', t('auth.passwordStrength.weak'), t('auth.passwordStrength.fair'), t('auth.passwordStrength.good'), t('auth.passwordStrength.strong')][passwordStrength];
  const strengthColor = ['', '#ef4444', '#f59e0b', '#10b981', '#6366f1'][passwordStrength];

  const switchMode = useCallback((m: AuthMode) => {
    playSound('click');
    setAuthMode(m);
  }, [playSound]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    playSound('button');
    setLocalError(null);

    try {
      const needsCaptcha = authMode === 'login' || authMode === 'register';
      if (needsCaptcha && !isCaptchaSatisfied()) {
        setLocalError(t('auth.captchaError'));
        return;
      }

      const captchaForApi = getCaptchaTokenForApi();

      if (authMode === 'login') {
        await login(email, password, rememberMe, captchaForApi);
        navigate('/dashboard');
      } else if (authMode === 'register') {
        await register(email, password, name, captchaForApi);
        navigate('/dashboard');
      } else if (authMode === 'forgot') {
        // TODO: integrate forgot password API
        setAuthMode('reset');
      } else if (authMode === 'reset') {
        // TODO: integrate reset password API
        setAuthMode('login');
      }
    } catch {
      // error handled by store
    }
  };

  const handleGuestLogin = async () => {
    playSound('button');
    setLocalError(null);
    try {
      if (!isCaptchaSatisfied()) {
        setLocalError(t('auth.captchaError'));
        return;
      }
      await guestLogin(getCaptchaTokenForApi());
      navigate('/dashboard');
    } catch {
      // error handled by store
    }
  };

  const titles: Record<AuthMode, string> = {
    login: t('auth.welcomeBack'),
    register: t('auth.joinUs'),
    forgot: t('auth.secureRecovery'),
    reset: t('auth.newPassword'),
  };

  return (
    <div className={styles.container}>
      <div className={styles.brandPanel}>
        <div className={styles.brandContent}>
          <img src="/logo.png" alt="PPPM" className={styles.logo} />
          <h1 className={styles.brandTitle}>{t('app.name')}</h1>
          <p className={styles.brandTagline}>{t('auth.welcomeSubtitle')}</p>
        </div>
        <div className={styles.orbContainer}>
          <div className={styles.orb1}></div>
          <div className={styles.orb2}></div>
        </div>
        <button className={styles.themeBtn} onClick={() => { toggleTheme(); playSound('button'); }}>
          {themeMode === 'dark' ? 'SUN' : themeMode === 'light' ? 'MOON' : 'SYS'}
        </button>
      </div>

      <div className={styles.formPanel}>
        <div className={styles.formWrapper}>
          <h2 className={styles.formTitle}>{titles[authMode]}</h2>

          {(localError || error) && <div className={styles.errorBanner}>{localError || error}</div>}

          <form onSubmit={handleSubmit} className={styles.form}>
            {authMode === 'register' && (
              <div className={styles.field}>
                <label htmlFor="auth-name" className={styles.label}>{t('auth.fullName')}</label>
                <input
                  id="auth-name"
                  type="text"
                  className="input"
                  placeholder={t('auth.namePlaceholder')}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </div>
            )}

            {authMode !== 'reset' && (
              <div className={styles.field}>
                <label htmlFor="auth-email" className={styles.label}>{t('auth.email')}</label>
                <input
                  id="auth-email"
                  type="email"
                  className="input"
                  placeholder={t('auth.emailPlaceholder')}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
            )}

            {authMode === 'reset' && (
              <div className={styles.field}>
                <label htmlFor="auth-otp" className={styles.label}>{t('auth.otpLabel')}</label>
                <input
                  id="auth-otp"
                  type="text"
                  className="input"
                  placeholder={t('auth.otpPlaceholder')}
                  value={otp}
                  onChange={e => setOtp(e.target.value)}
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                />
              </div>
            )}

            {(authMode === 'login' || authMode === 'register' || authMode === 'reset') && (
              <div className={styles.field}>
                <label htmlFor="auth-pw" className={styles.label}>{authMode === 'reset' ? t('auth.newPasswordLabel') : t('auth.password')}</label>
                <div className={styles.passwordWrapper}>
                  <input
                    id="auth-pw"
                    type={showPassword ? 'text' : 'password'}
                    className="input"
                    placeholder={t('auth.passwordPlaceholder')}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    required
                    minLength={10}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  />
                  <button
                    type="button"
                    className={styles.togglePw}
                    onClick={() => { playSound('click'); setShowPassword(!showPassword); }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'HIDE' : 'SHOW'}
                  </button>
                </div>

                {(authMode === 'register' || authMode === 'reset') && password.length > 0 && (
                  <div className={styles.strengthBar}>
                    <div className={styles.strengthTrack}>
                      <div className={styles.strengthFill} style={{ width: `${passwordStrength * 25}%`, background: strengthColor }}></div>
                    </div>
                    <span className={styles.strengthLabel} style={{ color: strengthColor }}>{strengthLabel}</span>
                  </div>
                )}
              </div>
            )}

            {authMode === 'login' && (
              <div className={styles.loginExtras}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={() => { playSound('button'); setRememberMe(!rememberMe); }}
                  />
                  <span>{t('auth.rememberMe')}</span>
                </label>
                <button type="button" className={styles.linkBtn} onClick={() => switchMode('forgot')}>
                  {t('auth.forgotLink')}
                </button>
              </div>
            )}

            {(authMode === 'login' || authMode === 'register') && (
              <>
                {turnstileSiteKey ? (
                  <div className={`${styles.captcha} ${captchaChecked ? styles.captchaChecked : ''}`}>
                    <div id="turnstile-container" />
                  </div>
                ) : (
                  <label className={`${styles.captcha} ${captchaChecked ? styles.captchaChecked : ''}`}>
                    <input
                      type="checkbox"
                      checked={captchaChecked}
                      onChange={() => { playSound('button'); setCaptchaChecked(!captchaChecked); }}
                    />
                    <span className={styles.captchaBox}>{captchaChecked ? '✓' : ''}</span>
                    <span>{t('auth.captcha')}</span>
                  </label>
                )}
              </>
            )}

            <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={isLoading}>
              {isLoading ? <span className="spinner"></span> : {
                login: t('auth.signInBtn'),
                register: t('auth.signUpBtn'),
                forgot: t('auth.sendRecovery'),
                reset: t('auth.resetBtn'),
              }[authMode]}
            </button>
          </form>

          {(authMode === 'login' || authMode === 'register') && (
            <>
              <div className={styles.divider}><span>{t('auth.orDivider')}</span></div>

              <button
                className={`btn btn-secondary ${styles.oauthBtn}`}
                onClick={async () => {
                  playSound('button');
                  if (!isCaptchaSatisfied()) {
                    setLocalError(t('auth.captchaError'));
                    return;
                  }

                  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
                  if (!clientId) {
                    alert('Google Sign-In is not configured. Please set VITE_GOOGLE_CLIENT_ID in your .env file.');
                    return;
                  }

                  const initAndPrompt = () => {
                    (window as any).google.accounts.id.initialize({
                      client_id: clientId,
                      callback: async (response: any) => {
                        try {
                          const { googleLogin } = useAuthStore.getState();
                          await googleLogin(response.credential, getCaptchaTokenForApi());
                          navigate('/dashboard');
                        } catch {
                          // error handled by store
                        }
                      },
                    });
                    (window as any).google.accounts.id.prompt();
                  };

                  if ((window as any).google?.accounts?.id) {
                    initAndPrompt();
                    return;
                  }

                  const script = document.createElement('script');
                  script.src = 'https://accounts.google.com/gsi/client';
                  script.onload = initAndPrompt;
                  document.head.appendChild(script);
                }}
              >
                <svg width="18" height="18" viewBox="0 0 18 18"><path d="M17.64 9.2c0-.63-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62z" fill="#4285F4"/><path d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" fill="#34A853"/><path d="M3.96 10.71A5.41 5.41 0 0 1 3.68 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l3-2.33z" fill="#FBBC05"/><path d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.17 6.66 3.58 9 3.58z" fill="#EA4335"/></svg>
                {t('auth.googleLogin')}
              </button>

              <button className={`btn btn-ghost ${styles.guestBtn}`} onClick={handleGuestLogin}>
                {t('auth.guestLogin')}
              </button>
            </>
          )}

          <div className={styles.modeSwitch}>
            {authMode === 'login' && (
              <p>{t('auth.noAccount')} <button className={styles.linkBtn} onClick={() => switchMode('register')}>{t('auth.signUp')}</button></p>
            )}
            {authMode === 'register' && (
              <p>{t('auth.haveAccount')} <button className={styles.linkBtn} onClick={() => switchMode('login')}>{t('auth.signIn')}</button></p>
            )}
            {(authMode === 'forgot' || authMode === 'reset') && (
              <p><button className={styles.linkBtn} onClick={() => switchMode('login')}>{t('auth.backToSignIn')}</button></p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
