import React from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';

const TABLES = Array.from({ length: 14 }, (_, i) => `T${i + 1}`);

export default function Home() {
  return (
    <div>
      <header className="app-header">
        <div>
          <h1>{t('appName')}</h1>
          <div className="subtitle">{t('tagline')}</div>
        </div>
      </header>
      <main className="container">
        <div style={{ margin: '18px 0 12px' }}>
          <h2 style={{ margin: '0 0 4px' }}>{t('chooseRole')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            Pilot scale: 14 tables · 6 waiters · 2 chefs · 4 kitchen helpers · 1 admin
          </p>
        </div>

        <div className="grid-roles">
          <Link to="/t/T1" className="role-card">
            <h2>{t('guest')}</h2>
            <p>Scan a table QR code (demo: Table T1), enter code, order & pay.</p>
          </Link>
          <Link to="/waiter" className="role-card">
            <h2>{t('waiter')}</h2>
            <p>Seat tables, answer help calls, deliver food, collect cash/card.</p>
          </Link>
          <Link to="/chef" className="role-card">
            <h2>{t('chef')}</h2>
            <p>Station queue (oldest first), stock control, block dishes, report empty.</p>
          </Link>
          <Link to="/helper" className="role-card">
            <h2>{t('helper')}</h2>
            <p>Light screen for ready tickets — hand off food to waiters.</p>
          </Link>
          <Link to="/admin" className="role-card">
            <h2>{t('admin')}</h2>
            <p>Table dashboard, close cash/card, setup, payments, kitchen alerts & export.</p>
          </Link>
        </div>

        <div className="card" style={{ marginTop: 20 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.98rem' }}>Quick Guest Table Links (QR targets)</h3>
          <div className="row-gap">
            {TABLES.map((label) => (
              <Link key={label} to={`/t/${label}`} className="btn btn-sm btn-outline">
                {label}
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
