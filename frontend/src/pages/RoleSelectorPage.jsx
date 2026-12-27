import React from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';

const TABLES = Array.from({ length: 14 }, (_, i) => `T${i + 1}`);

const ROLES = [
  {
    to: '/t/T1',
    icon: '🍽️',
    iconClass: 'role-icon-guest',
    titleKey: 'guest',
    desc: 'Scan a table QR code (demo: Table T1), enter code, order & pay.',
    cta: 'Open Table T1 →',
  },
  {
    to: '/waiter',
    icon: '🛎️',
    iconClass: 'role-icon-waiter',
    titleKey: 'waiter',
    desc: 'Seat tables, answer help calls, deliver food, collect cash/card.',
    cta: 'Open Waiter →',
  },
  {
    to: '/chef',
    icon: '🔥',
    iconClass: 'role-icon-chef',
    titleKey: 'chef',
    desc: 'Station queue (oldest first), stock control, block dishes, call helpers.',
    cta: 'Open Kitchen →',
  },
  {
    to: '/helper',
    icon: '🥗',
    iconClass: 'role-icon-helper',
    titleKey: 'helper',
    desc: 'Ready ticket handoffs plus live prep requests from chefs.',
    cta: 'Open Helper →',
  },
  {
    to: '/admin',
    icon: '📊',
    iconClass: 'role-icon-admin',
    titleKey: 'admin',
    desc: 'Table dashboard, close cash/card, setup, payments, alerts & export.',
    cta: 'Open Admin →',
  },
];

export default function RoleSelectorPage() {
  return (
    <div>
      <header className="app-header">
        <div>
          <h1>{t('appName')}</h1>
          <div className="subtitle">{t('tagline')}</div>
        </div>
      </header>
      <main className="container">
        <section className="hero-banner">
          <div className="hero-eyebrow">Dehradun Pilot · Live Dining Room</div>
          <h2>Fast, accurate QR ordering &amp; live kitchen flow.</h2>
          <p>
            One bill per table session, instant chef routing with Tandoor protection,
            waiter call escalations, and real-time kitchen helper coordination.
          </p>
          <div className="hero-pills">
            <span className="hero-pill">14 Tables</span>
            <span className="hero-pill">6 Waiters</span>
            <span className="hero-pill">2 Chefs</span>
            <span className="hero-pill">4 Kitchen Helpers</span>
            <span className="hero-pill">1 Admin</span>
          </div>
        </section>

        <div style={{ margin: '8px 0 14px' }}>
          <h2 style={{ margin: '0 0 2px', fontSize: '1.35rem' }}>{t('chooseRole')}</h2>
          <p className="muted" style={{ margin: 0 }}>Pick a workspace to launch the role screen.</p>
        </div>

        <div className="grid-roles">
          {ROLES.map((r) => (
            <Link key={r.to} to={r.to} className="role-card">
              <div className={`role-icon ${r.iconClass}`} aria-hidden="true">{r.icon}</div>
              <h2>{t(r.titleKey)}</h2>
              <p>{r.desc}</p>
              <div className="role-card-cta">{r.cta}</div>
            </Link>
          ))}
        </div>

        <div className="card" style={{ marginTop: 22 }}>
          <div className="row" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Quick Guest Table Links (QR targets)</h3>
            <span className="badge badge-neutral">Scan or tap</span>
          </div>
          <div className="row-gap">
            {TABLES.map((label) => (
              <Link key={label} to={`/t/${label}`} className="btn btn-sm btn-outline table-chip">
                {label}
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
