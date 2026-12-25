import React, { useState } from 'react';
import { apiFetch } from '../api.js';
import { t } from '../i18n/index.js';
import { Link } from 'react-router-dom';

export default function StaffLogin({ onLogin, initialRole }) {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { name: name.trim(), pin },
      });
      onLogin(data.token, data.staff);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const subtitle = initialRole
    ? `${t('appName')} · ${initialRole.charAt(0).toUpperCase() + initialRole.slice(1)}`
    : t('appName');

  const roleName = initialRole ? initialRole.charAt(0).toUpperCase() + initialRole.slice(1) : 'Staff';

  return (
    <div className="split">
      <section className="split-art">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">H</div>
          <div>
            <div className="brand-name">{t('appName')}</div>
            <div className="brand-sub">{t('tagline')}</div>
          </div>
        </div>
        <div>
          <span className="eyebrow">{roleName} workspace</span>
          <h2 className="hero-title">Every table, every ticket, <em>one</em> screen.</h2>
          <p>Sign in with your staff name and PIN to see live orders, calls and tables the moment they change.</p>
        </div>
        <div className="pills">
          <span className="pill">Realtime updates</span>
          <span className="pill">Per-tab sign-in</span>
          <span className="pill">PIN protected</span>
        </div>
      </section>

      <section className="split-form">
        <div className="form-card">
          <h1>{t('staff.loginTitle')}</h1>
          <p className="muted" style={{ margin: '0 0 22px' }}>
            Enter your staff name and PIN. Each browser tab keeps its own independent login.
          </p>
          {error && <div className="alert alert-error">{error}</div>}
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="staff-name">Staff name</label>
              <input
                id="staff-name"
                type="text"
                className="input"
                autoComplete="username"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Admin"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="staff-pin">{t('staff.pinLabel')}</label>
              <input
                id="staff-pin"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                className="input"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter PIN"
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
              {submitting ? t('loading') : t('staff.signIn')}
            </button>
          </form>
          <p style={{ marginTop: 18 }}><Link to="/" className="muted">← Back to home</Link></p>
        </div>
      </section>
    </div>
  );
}
