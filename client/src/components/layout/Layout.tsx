import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useTheme } from '../../context/ThemeContext';
import { useSound } from '../../context/SoundContext';
import styles from './Layout.module.css';

export default function Layout({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { mode, toggleTheme } = useTheme();
  const { isMuted, toggleMute, playSound } = useSound();
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const handleNavClick = () => playSound('click');
  const handleLogout = () => {
    playSound('button');
    logout();
    navigate('/');
  };

  const ThemeIcon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;

  return (
    <div className={`${styles.layout} ${sidebarCollapsed ? styles.collapsed : ''}`}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarHeader}>
          <img src="/logo.png" alt="PPPM" className={styles.logo} />
          {!sidebarCollapsed && <span className={styles.brand}>PPPM</span>}
          <button
            className={styles.collapseBtn}
            onClick={() => {
              playSound('click');
              setSidebarCollapsed(!sidebarCollapsed);
            }}
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>

        <nav className={styles.nav}>
          <NavLink to="/dashboard" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><LayoutDashboard size={18} /></span>
            {!sidebarCollapsed && <span>{t('nav.dashboard')}</span>}
          </NavLink>
          <NavLink to="/create" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><Sparkles size={18} /></span>
            {!sidebarCollapsed && <span>{t('nav.create')}</span>}
          </NavLink>
          <NavLink to="/profile" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><UserRound size={18} /></span>
            {!sidebarCollapsed && <span>{t('nav.profile')}</span>}
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><Settings size={18} /></span>
            {!sidebarCollapsed && <span>{t('nav.settings')}</span>}
          </NavLink>
          <NavLink to="/reminders" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><Bell size={18} /></span>
            {!sidebarCollapsed && <span>{t('reminders.title')}</span>}
          </NavLink>
          <NavLink to="/support" className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`} onClick={handleNavClick}>
            <span className={styles.navIcon}><CircleHelp size={18} /></span>
            {!sidebarCollapsed && <span>{t('nav.support') || 'Help'}</span>}
          </NavLink>
        </nav>

        <div className={styles.sidebarFooter}>
          <button className={styles.footerBtn} onClick={() => { toggleTheme(); playSound('button'); }} title="Toggle theme">
            <ThemeIcon size={18} />
          </button>
          <button className={styles.footerBtn} onClick={() => { playSound('button'); toggleMute(); }} title="Toggle sound">
            {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button className={styles.footerBtn} onClick={handleLogout} title={t('nav.logout')}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <main className={styles.main}>
        <header className={styles.topBar}>
          <div className={styles.userInfo}>
            <span className={styles.greeting}>
              {user?.isGuest ? t('dashboard.welcomeGuest') : user?.name || user?.email || ''}
            </span>
          </div>
          <div className={styles.topBarActions}>
            <NavLink to="/reminders" className={styles.notifBtn} onClick={() => playSound('click')} aria-label="Notifications">
              <MessageSquare size={18} />
            </NavLink>
          </div>
        </header>
        <div className={styles.content}>{children}</div>
      </main>
    </div>
  );
}

