import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { KpiStatCard } from '../components/KpiStatCard.jsx';
import { StaffSidebarLayout } from '../components/StaffSidebarLayout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function WaiterDashboardPage({ token, staff, onLogout }) {
  const [nav, setNav] = useState('overview');
  const [tables, setTables] = useState([]);
  const [calls, setCalls] = useState([]);
  const [readyOrders, setReadyOrders] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [tRes, cRes, rRes] = await Promise.all([
        apiFetch('/api/tables', { token }),
        apiFetch('/api/waiter/calls', { token }),
        apiFetch('/api/helper/ready', { token }),
      ]);
      setTables(tRes.tables || []);
      setCalls(cRes.calls || []);
      setReadyOrders(rRes.orders || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
    const socket = createSocket(token);
    socket.on('connect', () => {
      setReconnecting(false);
      loadAll();
    });
    socket.on('disconnect', () => setReconnecting(true));
    socket.on('table:updated', loadAll);
    socket.on('order:ready', loadAll);
    socket.on('order:handed_off', loadAll);
    socket.on('order:updated', loadAll);
    socket.on('call:open', loadAll);
    socket.on('call:accepted', loadAll);
    socket.on('call:escalated', (c) => {
      setNotice(`Escalated call at Table ${c.table_label}! Nobody accepted in 60s.`);
      loadAll();
    });
    return () => socket.disconnect();
  }, [token, loadAll]);

  async function seatTable(tableId) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/waiter/tables/${tableId}/seat`, { method: 'POST', token });
      setNotice(`Table ${res.session.table_label} seated! Give guest code: ${res.session.code}`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function acceptCall(callId) {
    setError('');
    try {
      await apiFetch(`/api/waiter/calls/${callId}/accept`, { method: 'POST', token });
      await loadAll();
    } catch (err) {
      setError(err.message);
      await loadAll();
    }
  }

  async function markServed(orderId) {
    setError('');
    try {
      const res = await apiFetch(`/api/waiter/orders/${orderId}/served`, { method: 'POST', token });
      if (res.autoClosed) setNotice('Order delivered and UPI table auto-closed!');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function collectPayment(sessionId, mode) {
    setError('');
    try {
      await apiFetch(`/api/waiter/sessions/${sessionId}/collect`, {
        method: 'POST',
        token,
        body: { mode },
      });
      setNotice(`${mode.toUpperCase()} payment collected.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  const occupiedCount = tables.filter((tbl) => tbl.open_session).length;
  const freeCount = tables.length - occupiedCount;

  const navItems = [
    { id: 'overview', icon: '⊞', label: 'Overview', shortLabel: 'Home' },
    { id: 'calls', icon: '🔔', label: 'Help calls', shortLabel: 'Calls', badge: calls.length },
    { id: 'deliver', icon: '🍽️', label: 'Deliver', shortLabel: 'Deliver', badge: readyOrders.length },
    { id: 'tables', icon: '🪑', label: 'Tables', shortLabel: 'Tables' },
  ];

  const renderCalls = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <strong>🔔 {t('waiterFlow.callsTitle')}</strong>
        <span className="sidebar-badge" style={{ background: calls.length ? 'var(--red)' : 'var(--text-muted)' }}>
          {calls.length}
        </span>
      </div>
      {calls.length === 0 ? (
        <div className="empty-dashed">{t('waiterFlow.noCalls')}</div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {calls.map((c) => (
            <div
              key={c.id}
              className="card"
              style={{
                padding: 14,
                boxShadow: 'none',
                borderColor: c.escalated ? 'var(--red)' : 'var(--border)',
                background: c.escalated ? 'var(--red-soft)' : 'var(--surface)',
              }}
            >
              <div className="row" style={{ marginBottom: 8 }}>
                <strong>Table <span className="display-font">{c.table_label}</span></strong>
                {c.escalated && <StatusBadge status="escalated" label={t('waiterFlow.escalated')} />}
              </div>
              <div className="muted" style={{ marginBottom: 10 }}>Guest is asking for a waiter</div>
              <button type="button" className="btn btn-primary btn-block" onClick={() => acceptCall(c.id)}>
                {t('waiterFlow.accept')}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const renderReady = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <strong>🍽️ {t('waiterFlow.readyTitle')}</strong>
        <span className="sidebar-badge" style={{ background: readyOrders.length ? 'var(--primary)' : 'var(--text-muted)' }}>
          {readyOrders.length}
        </span>
      </div>
      {readyOrders.length === 0 ? (
        <div className="empty-dashed">{t('waiterFlow.noReady')}</div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {readyOrders.map((order) => (
            <div key={order.id} className="card ticket-card-ready" style={{ padding: 14, boxShadow: 'none' }}>
              <div className="row" style={{ marginBottom: 6 }}>
                <strong>Table <span className="display-font">{order.table_label}</span> #{order.id}</strong>
                <StatusBadge status="ready" />
              </div>
              {order.handed_off_at && (
                <div className="muted" style={{ marginBottom: 6, color: 'var(--green)', fontWeight: 600 }}>
                  ✓ {t('waiterFlow.handedOff')}
                </div>
              )}
              <ul style={{ margin: '0 0 10px', padding: 0, listStyle: 'none', display: 'grid', gap: 5 }}>
                {order.items.map((item) => (
                  <li key={item.id} style={{ background: 'var(--surface-warm)', padding: '6px 9px', borderRadius: 8, fontSize: '0.86rem' }}>
                    <strong style={{ color: 'var(--primary)' }}>{item.quantity}×</strong> {item.name}
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-success btn-block" onClick={() => markServed(order.id)}>
                {t('waiterFlow.delivered')}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const renderTables = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 12 }}>
        <strong>{t('waiterFlow.tablesTitle')} ({tables.length})</strong>
        <span className="muted">{occupiedCount} occupied · {freeCount} free</span>
      </div>
      <div className="grid-tables">
        {tables.map((tbl) => (
          <div
            key={tbl.id}
            className={`table-tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''}`}
          >
            <div className="row">
              <strong className="display-font" style={{ fontSize: '1.1rem' }}>{tbl.label}</strong>
              <StatusBadge status={tbl.dashboard_status} />
            </div>
            {!tbl.open_session ? (
              <>
                <div className="muted">Ready for guests</div>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => seatTable(tbl.id)}>
                  {t('waiterFlow.seatTable')}
                </button>
              </>
            ) : (
              <>
                <div className="row">
                  <span className="muted">{t('waiterFlow.tableCode')}</span>
                  <span className="code-display">{tbl.open_session.code}</span>
                </div>
                <div className="price">{t('currency')}{tbl.running_total}</div>
                {tbl.bill && tbl.bill.payment_status === 'pending' && tbl.bill.payment_mode !== 'upi' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    onClick={() => collectPayment(tbl.open_session.id, tbl.bill.payment_mode)}
                  >
                    {t('waiterFlow.collect', { mode: tbl.bill.payment_mode.toUpperCase() })}
                  </button>
                )}
                {tbl.bill && tbl.bill.payment_status === 'paid' && (
                  <StatusBadge status="paid" label={`${tbl.bill.payment_mode} paid`} />
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <StaffSidebarLayout
      title={t('waiterFlow.title')}
      subtitle={`${staff.name} · floor control`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      navItems={navItems}
      activeNav={nav}
      onSelectNav={setNav}
      reconnecting={reconnecting}
    >
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="kpi-grid">
        <KpiStatCard icon="🔔" tone="red" value={calls.length} label="Open help calls" />
        <KpiStatCard icon="🍽️" tone="green" value={readyOrders.length} label="Ready to deliver" />
        <KpiStatCard icon="👥" tone="blue" value={occupiedCount} label="Tables occupied" />
        <KpiStatCard icon="✓" tone="amber" value={freeCount} label="Tables free" />
      </div>

      {nav === 'overview' && (
        <div className="payments-split" style={{ gridTemplateColumns: 'minmax(0, 360px) minmax(0, 1fr)' }}>
          <div style={{ display: 'grid', gap: 16 }}>
            {renderCalls()}
            {renderReady()}
          </div>
          {renderTables()}
        </div>
      )}
      {nav === 'calls' && renderCalls()}
      {nav === 'deliver' && renderReady()}
      {nav === 'tables' && renderTables()}
    </StaffSidebarLayout>
  );
}
