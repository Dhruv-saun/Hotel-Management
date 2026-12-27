/**
 * StaffSidebarLayout
 * Shared frosted glassmorphism sidebar layout for all staff dashboards
 * (Admin, Waiter, Kitchen Chef, and Kitchen Helper).
 * Adapts automatically: full glass sidebar on desktop, icon rail on tablet, bottom nav on phone.
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { ChangePinModal } from './ChangePinModal.jsx';

export function StaffSidebarLayout({
  title,
  subtitle,
  staff,
  token,
  onLogout,
  navItems = [],
  activeNav,
  onSelectNav,
  headerRight,
  reconnecting = false,
  children,
}) {
  const [showPinModal, setShowPinModal] = useState(false);
  const avatarInitial = (staff?.name || 'S').trim().charAt(0).toUpperCase();

  return (
    <div className="staff-shell">
      <aside className="glass-sidebar no-print" aria-label="Workspace navigation">
        <Link to="/" className="sidebar-brand">
          <span className="brand-mark">H</span>
          <div className="sidebar-brand-text">
            <strong>Hotel Table Manager</strong>
            <span>Dehradun Pilot</span>
          </div>
        </Link>

        <div className="sidebar-section-label">Workspace</div>
        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`sidebar-link ${activeNav === item.id ? 'active' : ''}`}
              onClick={() => onSelectNav(item.id)}
              title={item.label}
            >
              <span className="sidebar-link-main">
                <span className="sidebar-icon" aria-hidden="true">{item.icon}</span>
                <span className="sidebar-link-label">{item.label}</span>
              </span>
              {item.badge > 0 && <span className="sidebar-badge">{item.badge}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="live-indicator">
            <span className="live-dot" style={reconnecting ? { background: '#f59e0b' } : undefined} />
            <span className="live-indicator-text">
              {reconnecting ? 'Reconnecting…' : 'Live updates on'}
            </span>
          </div>

          <div className="sidebar-user">
            <div className="avatar-circle">{avatarInitial}</div>
            <div className="sidebar-user-meta">
              <strong>{staff?.name || 'Staff'}</strong>
              <span>{staff?.role || 'staff'}</span>
            </div>
          </div>

          {token && (
            <button type="button" className="sidebar-btn" onClick={() => setShowPinModal(true)} title={t('changePin')}>
              <span aria-hidden="true">🔑</span>
              <span className="sidebar-btn-label">{t('changePin')}</span>
            </button>
          )}
          <button type="button" className="sidebar-btn" onClick={onLogout} title={t('logout')}>
            <span aria-hidden="true">↪</span>
            <span className="sidebar-btn-label">{t('logout')}</span>
          </button>
        </div>
      </aside>

      <main className="staff-main">
        <div className="page-topbar no-print">
          <div>
            <h1>{title}</h1>
            {subtitle && <div className="subtitle">{subtitle}</div>}
          </div>
          {headerRight && <div className="row-gap">{headerRight}</div>}
        </div>
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {children}
      </main>

      <nav className="mobile-bottom-nav no-print" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-btn ${activeNav === item.id ? 'active' : ''}`}
            onClick={() => onSelectNav(item.id)}
          >
            <span style={{ fontSize: '1.15rem' }} aria-hidden="true">{item.icon}</span>
            <span>{item.shortLabel || item.label}</span>
            {item.badge > 0 && (
              <span
                className="sidebar-badge"
                style={{ position: 'absolute', top: 0, right: 2, minWidth: 16, height: 16, fontSize: '0.6rem' }}
              >
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {showPinModal && <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />}
    </div>
  );
}
