import React, { useState } from 'react';
import { apiFetch } from '../api.js';
import { t } from '../i18n/index.js';
import { PageHeader } from '../components/PageHeader.jsx';

export default function StaffLoginPage({ onLogin, initialRole }) {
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

  return (
    <div>
      <PageHeader title={t('staff.loginTitle')} subtitle={subtitle} />
      <main className="container-narrow" style={{ marginTop: 28 }}>
        <div className="card">
          <h2 style={{ margin: '0 0 6px' }}>{t('staff.loginTitle')}</h2>
          <p className="muted" style={{ margin: '0 0 16px' }}>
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
            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              {submitting ? t('loading') : t('staff.signIn')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
