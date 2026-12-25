import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { apiFetch } from '../api.js';

export function StatusBadge({ status, label }) {
  const normalized = String(status || 'neutral').toLowerCase();
  return <span className={`badge badge-${normalized}`}>{label || status}</span>;
}

export function ageMinutes(createdAt) {
  return Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
}

const ICONS = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.9 1.9 0 0 0 3.4 0',
  check: 'M20 6 9 17l-5-5',
  flame: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  card: 'M2 5h20v14H2z M2 10h20',
  alert: 'M12 3 2 20h20z M12 10v4 M12 17.5v.01',
  book: 'M4 4a2 2 0 0 1 2-2h14v18H6a2 2 0 0 0-2 2z M4 20V4',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z M9 8h6 M9 12h6',
  user: 'M20 21a8 8 0 0 0-16 0 M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  trash: 'M3 6h18 M8 6V4h8v2 M6 6l1 14h10l1-14',
  home: 'M3 11 12 3l9 8 M5 10v10h14V10',
  chef: 'M6 14a4 4 0 0 1 1-7.9A5 5 0 0 1 17 6a4 4 0 0 1 1 8v6H6z M6 17h12',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M23 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  x: 'M18 6 6 18 M6 6l12 12',
  dl: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
  bag: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z M3 6h18 M16 10a4 4 0 0 1-8 0',
  hand: 'M18 11V6a2 2 0 0 0-4 0 M14 10V4a2 2 0 0 0-4 0v6 M10 10.5V6a2 2 0 0 0-4 0v8 M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.4 16a2 2 0 0 1 3-2.7L8 15',
};

export function Icon({ name, ...rest }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" {...rest}>
      {(ICONS[name] || '').split(' M').map((d, i) => (
        <path key={i} d={i === 0 ? d : `M${d}`} />
      ))}
    </svg>
  );
}

const ROLE_LABEL = { waiter: 'Waiter', chef: 'Chef', helper: 'Kitchen helper', admin: 'Administrator' };

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">H</div>
      <div>
        <div className="brand-name">Hotel Table Manager</div>
        <div className="brand-sub">Dehradun Pilot</div>
      </div>
    </div>
  );
}

/**
 * Full-width staff layout: left sidebar on desktop, icon rail on tablet,
 * top bar + bottom tab bar on phones. `nav` drives both the sidebar and bottom bar.
 */
export function StaffShell({
  title, subtitle, staff, token, onLogout, nav = [], active, onNav, actions, reconnecting, children,
}) {
  const [showPinModal, setShowPinModal] = useState(false);
  const initials = (staff?.name || '?').replace(/^(Chef|Waiter|Helper)\s+/i, '').slice(0, 1).toUpperCase();

  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <Brand />
        <nav className="nav" aria-label="Sections">
          <div className="nav-label">Workspace</div>
          {nav.map((n) => (
            <button
              key={n.key}
              type="button"
              className={`nav-item ${active === n.key ? 'active' : ''}`}
              onClick={() => onNav && onNav(n.key)}
              title={n.label}
            >
              <Icon name={n.icon} />
              <span className="nav-text">{n.label}</span>
              {n.badge > 0 && <span className="nav-badge">{n.badge}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className={`live-dot ${reconnecting ? 'off' : ''}`}>
            <span>{reconnecting ? 'Reconnecting…' : 'Live updates on'}</span>
          </div>
          <div className="me">
            <div className="avatar">{initials}</div>
            <div style={{ minWidth: 0 }}>
              <div className="me-name">{staff?.name}</div>
              <div className="me-role">{ROLE_LABEL[staff?.role] || staff?.role}</div>
            </div>
          </div>
          {staff && token && (
            <button type="button" className="side-btn" onClick={() => setShowPinModal(true)} title={t('changePin')}>
              <Icon name="key" /><span>{t('changePin')}</span>
            </button>
          )}
          {onLogout && (
            <button type="button" className="side-btn" onClick={onLogout} title={t('logout')}>
              <Icon name="out" /><span>{t('logout')}</span>
            </button>
          )}
        </div>
      </aside>

      <div style={{ minWidth: 0 }}>
        <div className="topbar no-print">
          <Brand />
          {staff && token && (
            <button type="button" className="btn btn-glass" onClick={() => setShowPinModal(true)} aria-label={t('changePin')}>
              <Icon name="key" />
            </button>
          )}
          {onLogout && (
            <button type="button" className="btn btn-glass" onClick={onLogout}>{t('logout')}</button>
          )}
        </div>

        <main className="main">
          <div className="page-head">
            <div>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {actions && <div className="page-actions no-print">{actions}</div>}
          </div>
          {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
          {children}
        </main>

        {nav.length > 1 && (
          <nav className={`bottom-nav n${Math.min(nav.length, 5)} no-print`} aria-label="Sections">
            {nav.map((n) => (
              <button key={n.key} type="button" className={`bn-item ${active === n.key ? 'active' : ''}`} onClick={() => onNav && onNav(n.key)}>
                <Icon name={n.icon} />
                <span>{n.short || n.label}</span>
                {n.badge > 0 && <i className="bn-badge">{n.badge}</i>}
              </button>
            ))}
          </nav>
        )}
      </div>
      {showPinModal && <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />}
    </div>
  );
}

/** Slim header kept for public screens (home / guest). */
export function RoleHeader({ title, subtitle, children, onLogout, staff, token }) {
  const [showPinModal, setShowPinModal] = useState(false);
  return (
    <>
      <header className="g-top">
        <Brand />
        <div className="g-table-chip"><b>{title}</b>{subtitle && <span>{subtitle}</span>}</div>
        <div className="spacer" />
        {children}
        {staff && token && (
          <button type="button" className="btn btn-glass" onClick={() => setShowPinModal(true)}>{t('changePin')}</button>
        )}
        {onLogout ? (
          <button type="button" className="btn btn-glass" onClick={onLogout}>{t('logout')}</button>
        ) : (
          <Link to="/" className="btn btn-glass">{t('backHome')}</Link>
        )}
      </header>
      {showPinModal && <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />}
    </>
  );
}

export function Modal({ title, onClose, children, large = false, sheet = false }) {
  return (
    <div className={`modal-backdrop ${sheet ? 'sheet-backdrop' : ''}`} role="dialog" aria-modal="true" onClick={onClose}>
      <div className={`modal ${large ? 'modal-lg' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose} aria-label="Close">
            <Icon name="x" />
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
