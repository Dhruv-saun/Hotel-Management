import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { apiFetch } from '../api.js';

export function StatusBadge({ status, label }) {
  const normalized = String(status || 'neutral').toLowerCase();
  return <span className={`badge badge-${normalized}`}>{label || status}</span>;
}

export function KpiCard({ icon, tone = 'green', value, label }) {
  return (
    <div className="kpi-card">
      <div className={`kpi-icon kpi-icon-${tone}`} aria-hidden="true">{icon}</div>
      <div>
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
      </div>
    </div>
  );
}

/**
 * Glassmorphism sidebar shell used by all staff roles (Admin, Waiter, Chef, Helper).
 * Responsive: full glass sidebar on desktop, slim icon rail on tablet, bottom nav on phone.
 */
export function StaffShell({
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
  const initial = (staff?.name || 'S').trim().charAt(0).toUpperCase();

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
            <div className="avatar-circle">{initial}</div>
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

      {/* Mobile bottom nav */}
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
              <span className="sidebar-badge" style={{ position: 'absolute', top: 0, right: 2, minWidth: 16, height: 16, fontSize: '0.6rem' }}>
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

export function RoleHeader({ title, subtitle, staff, onLogout, token, tableBadge, children }) {
  const [showPinModal, setShowPinModal] = useState(false);

  return (
    <>
      <header className="app-header">
        <div className="app-header-left">
          <Link to="/" className="brand-mark" aria-label="Home">H</Link>
          {tableBadge ? (
            <div className="table-pill-header">
              <span className="table-pill-code">{tableBadge}</span>
              <span>{subtitle || title}</span>
            </div>
          ) : (
            <div>
              <h1>{title}</h1>
              {subtitle && <div className="subtitle">{subtitle}</div>}
            </div>
          )}
        </div>
        <div className="header-actions">
          {children}
          {staff && token && (
            <button type="button" className="btn btn-header" onClick={() => setShowPinModal(true)}>
              {t('changePin')}
            </button>
          )}
          {onLogout ? (
            <button type="button" className="btn btn-header" onClick={onLogout}>
              {t('logout')}
            </button>
          ) : (
            <Link to="/" className="btn btn-header">
              {t('backHome')}
            </Link>
          )}
        </div>
      </header>
      {showPinModal && <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />}
    </>
  );
}

export function Modal({ title, onClose, children, large = false }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className={`modal ${large ? 'modal-lg' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{title}</h2>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ChangePinModal({ token, onClose }) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-pin', {
        method: 'POST',
        token,
        body: { currentPin, newPin },
      });
      setSuccess('PIN updated successfully.');
      setCurrentPin('');
      setNewPin('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={t('changePin')} onClose={onClose}>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="cur-pin">Current PIN</label>
          <input
            id="cur-pin"
            type="password"
            inputMode="numeric"
            className="input"
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="new-pin">New PIN (4–8 digits)</label>
          <input
            id="new-pin"
            type="password"
            inputMode="numeric"
            className="input"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            required
          />
        </div>
        <div className="row-gap">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            Save PIN
          </button>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
