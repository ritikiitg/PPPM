import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useSound } from '../context/SoundContext';
import styles from './LandingPage.module.css';

export default function LandingPage() {
  const { t } = useTranslation();
  const { playSound } = useSound();

  return (
    <div className={styles.container}>
      {/* Hero Section */}
      <section className={styles.hero}>
        <div className={styles.heroContent}>
          <img src="/logo.png" alt="PPPM" className={styles.heroLogo} />
          {/* <div className="badge badge-accent">{t('app.poweredBy')}</div> */}
          <h1 className={styles.title}>
            {t('landing.heroTitle')}{' '}
            <span className={styles.gradient}>{t('landing.heroHighlight')}</span>
          </h1>
          <p className={styles.subtitle}>{t('landing.heroSubtitle')}</p>
          <div className={styles.cta}>
            <Link to="/auth?mode=register" className="btn btn-primary btn-lg" onClick={() => playSound('button')}>
              {t('landing.ctaPrimary')}
            </Link>
            <Link to="/auth" className="btn btn-secondary btn-lg" onClick={() => playSound('button')}>
              {t('landing.ctaSecondary')}
            </Link>
          </div>
          <p className={styles.brandHook}>{t('app.brandHook')}</p>
        </div>

        {/* Animated background orbs */}
        <div className={styles.heroBackground}>
          <div className={styles.orb1}></div>
          <div className={styles.orb2}></div>
          <div className={styles.orb3}></div>
        </div>
      </section>

      {/* Features Section */}
      <section className={styles.features}>
        <h2 className={styles.sectionTitle}>How It Works</h2>
        <div className={styles.featureGrid}>
          {[
            { icon: '🎙️', title: t('landing.feature1Title'), desc: t('landing.feature1Desc') },
            { icon: '📸', title: t('landing.feature2Title'), desc: t('landing.feature2Desc') },
            { icon: '🤖', title: t('landing.feature3Title'), desc: t('landing.feature3Desc') },
            { icon: '🚀', title: t('landing.feature4Title'), desc: t('landing.feature4Desc') },
          ].map((f, i) => (
            <div key={i} className={`${styles.featureCard} animate-fade-in-up delay-${i + 1}`}>
              <div className={styles.featureIcon}>{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className={styles.footer}>
        <div className={styles.footerContent}>
          <img src="/logo.png" alt="PPPM" className={styles.footerLogo} />
          <p>{t('app.tagline')}</p>
          <p className="text-sm text-muted">{t('landing.footer')}</p>
        </div>
      </footer>
    </div>
  );
}
