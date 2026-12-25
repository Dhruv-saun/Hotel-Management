import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { apiFetch } from '../api.js';

export function StatusBadge({ status, label }) {
  const normalized = String(status || 'neutral').toLowerCase();
  return <span className={`badge badge-${normalized}`}>{label || status}</span>;
}

export function RoleHeader({ title, subtitle, staff, onLogout, token, children }) {
  const [showPinModal, setShowPinModal] = useState(false);

  return (
    <>
      <header className="app-header">
        <div>
          <h1>{title}</h1>
          {subtitle && <div className="subtitle">{subtitle}</div>}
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
      {showPinModal && (
        <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />
      )}
    </>
  );
}

export function Modal({ title, onClose, children, large = false }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className={`modal ${large ? 'modal-lg' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{title}</h2>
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
