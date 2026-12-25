import React from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { Icon } from '../components/Shared.jsx';

const TABLES = Array.from({ length: 14 }, (_, i) => `T${i + 1}`);

const ROLES = [
  { to: '/waiter', icon: '🛎️', bg: 'var(--blue-soft)', titleKey: 'waiter', desc: 'Seat tables, answer help calls, deliver food, collect cash/card.', cta: 'Open waiter board' },
  { to: '/chef', icon: '🔥', bg: 'var(--amber-soft)', titleKey: 'chef', desc: 'Station queue (oldest first), stock control, block dishes, call helpers.', cta: 'Open kitchen' },
  { to: '/helper', icon: '🥗', bg: 'var(--green-soft)', titleKey: 'helper', desc: 'Ready-ticket handoffs plus live prep requests from chefs.', cta: 'Open helper desk' },
  { to: '/admin', icon: '📊', bg: 'var(--violet-soft)', titleKey: 'admin', desc: 'Table dashboard, close cash/card, setup, payments, alerts & export.', cta: 'Open admin console' },
];

export default function Home() {
  return (
    <div className="home">
      <section className="split-art">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">H</div>
          <div>
            <div className="brand-name">{t('appName')}</div>
            <div className="brand-sub">{t('tagline')}</div>
          </div>
        </div>
        <div>
          <span className="eyebrow">Dehradun pilot · live dining room</span>
          <h1>Fast QR ordering, <em>calm</em> kitchen flow.</h1>
          <p>
            One bill per table session, instant chef routing with Tandoor protection, waiter call
            escalations and real-time kitchen-helper coordination.
          </p>
        </div>
        <div className="pills">
          <span className="pill">14 tables</span>
          <span className="pill">6 waiters</span>
          <span className="pill">2 chefs</span>
          <span className="pill">4 helpers</span>
          <span className="pill">1 admin</span>
        </div>
      </section>

      <section className="home-main">
        <div>
          <h2 style={{ fontSize: '1.8rem' }}>{t('chooseRole')}</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>Pick a workspace to open its screen.</p>
        </div>

        <div className="roles">
          <Link to="/t/T1" className="role wide">
            <div className="role-ico" style={{ background: 'var(--brand-soft)' }}>🍽️</div>
            <div className="grow">
              <h3>{t('guest')}</h3>
              <p>Phone ordering: scan a table QR code (demo: Table T1), enter the table code, order and pay.</p>
            </div>
            <div className="role-cta">Open Table T1 →</div>
          </Link>
          {ROLES.map((r) => (
            <Link key={r.to} to={r.to} className="role">
              <div className="role-ico" style={{ background: r.bg }} aria-hidden="true">{r.icon}</div>
              <h3>{t(r.titleKey)}</h3>
              <p>{r.desc}</p>
              <div className="role-cta">{r.cta} →</div>
            </Link>
          ))}
        </div>

        <div className="card">
          <div className="card-title">
            <h2>Guest table links (QR targets)</h2>
            <span className="badge badge-neutral">Scan or tap</span>
          </div>
          <div className="chips">
            {TABLES.map((label) => (
              <Link key={label} to={`/t/${label}`} className="chip">{label}</Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
