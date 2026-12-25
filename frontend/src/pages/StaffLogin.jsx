import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { t } from '../i18n/index.js';
import { RoleHeader } from '../components/Shared.jsx';

export default function StaffLogin({ onLogin, initialRole }) {
  const [staffList, setStaffList] = useState([]);
  const [selectedName, setSelectedName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch('/api/staff')
      .then((data) => {
        const list = data.staff || [];
        setStaffList(list);
        const preferred = initialRole ? list.find((s) => s.role === initialRole) : list[0];
        if (preferred) setSelectedName(preferred.name);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [initialRole]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { name: selectedName, pin },
      });
      onLogin(data.token, data.staff);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <RoleHeader title={t('staff.loginTitle')} subtitle={t('appName')} />
      <main className="container-narrow" style={{ marginTop: 24 }}>
        <div className="card">
          <h2 style={{ margin: '0 0 12px' }}>{t('staff.loginTitle')}</h2>
          {error && <div className="alert alert-error">{error}</div>}
          {loading ? (
            <p className="muted">{t('loading')}</p>
          ) : (
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="staff-name">{t('staff.selectName')}</label>
                <select
                  id="staff-name"
                  className="select"
                  value={selectedName}
                  onChange={(e) => setSelectedName(e.target.value)}
                  required
                >
                  {staffList.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.role}) {s.on_duty ? '' : '· Off duty'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="staff-pin">{t('staff.pinLabel')}</label>
                <input
                  id="staff-pin"
                  type="password"
                  inputMode="numeric"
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
          )}
        </div>
      </main>
    </div>
  );
}
