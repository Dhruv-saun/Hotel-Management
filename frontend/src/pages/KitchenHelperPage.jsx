import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { KpiStatCard } from '../components/KpiStatCard.jsx';
import { StaffSidebarLayout } from '../components/StaffSidebarLayout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function KitchenHelperPage({ token, staff, onLogout }) {
  const [nav, setNav] = useState('overview');
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [readyData, reqData] = await Promise.all([
        apiFetch('/api/helper/ready', { token }),
        apiFetch('/api/helper/requests', { token }),
      ]);
      setOrders(readyData.orders || []);
      setRequests(reqData.requests || []);
      setError('');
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
    socket.on('order:ready', loadAll);
    socket.on('order:handed_off', loadAll);
    socket.on('order:updated', loadAll);
    socket.on('helper_request:open', loadAll);
    socket.on('helper_request:updated', loadAll);
    return () => socket.disconnect();
  }, [token, loadAll]);

  async function handleHandoff(orderId) {
    try {
      await apiFetch(`/api/helper/orders/${orderId}/handoff`, { method: 'POST', token });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function acceptRequest(reqId) {
    try {
      await apiFetch(`/api/helper/requests/${reqId}/accept`, { method: 'POST', token });
      await loadAll();
    } catch (err) {
      setError(err.message);
      await loadAll();
    }
  }

  async function doneRequest(reqId) {
    try {
      await apiFetch(`/api/helper/requests/${reqId}/done`, { method: 'POST', token });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  const openRequests = requests.filter((r) => r.status === 'open');
  const inProgressRequests = requests.filter((r) => r.status === 'accepted');
  const activeRequests = requests.filter((r) => r.status !== 'done');
  const doneRequests = requests.filter((r) => r.status === 'done');
  const awaitingHandoff = orders.filter((o) => !o.handed_off_at);
  const handedOffOrders = orders.filter((o) => o.handed_off_at);

  const navItems = [
    { id: 'overview', icon: '⊞', label: 'Overview', shortLabel: 'Home' },
    { id: 'requests', icon: '🧑‍🍳', label: 'Prep requests', shortLabel: 'Prep', badge: activeRequests.length },
    { id: 'ready', icon: '🛍️', label: 'Ready tickets', shortLabel: 'Ready', badge: awaitingHandoff.length },
  ];

  const renderRequestsPanel = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: '0.98rem' }}>🧑‍🍳 Kitchen help requests</strong>
        <span className="sidebar-badge" style={{ background: 'var(--primary)' }}>{activeRequests.length}</span>
      </div>
      {activeRequests.length === 0 ? (
        <div className="empty-dashed">No open prep requests from chefs.</div>
      ) : (
        activeRequests.map((r) => (
          <div
            className="card ticket-card-left"
            key={r.id}
            style={{ marginTop: 10, padding: 14, boxShadow: 'none' }}
          >
            <div className="row" style={{ marginBottom: 6 }}>
              <strong>{r.message}</strong>
              <StatusBadge status={r.status === 'accepted' ? 'cooking' : 'queued'} label={r.status} />
            </div>
            <div className="muted" style={{ marginBottom: 10 }}>
              From {r.requested_by_name}
              {r.accepted_by_name ? ` · Accepted by ${r.accepted_by_name}` : ''}
            </div>
            {r.status === 'open' && (
              <button type="button" className="btn btn-primary btn-block" onClick={() => acceptRequest(r.id)}>
                Accept Task
              </button>
            )}
            {r.status === 'accepted' && (
              <button type="button" className="btn btn-success btn-block" onClick={() => doneRequest(r.id)}>
                Mark Done
              </button>
            )}
          </div>
        ))
      )}
    </section>
  );

  const renderReadyPanel = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: '0.98rem' }}>🛍️ Ready tickets</strong>
        <span className="sidebar-badge" style={{ background: 'var(--primary)' }}>{awaitingHandoff.length}</span>
      </div>
      {awaitingHandoff.length === 0 ? (
        <div className="empty-dashed">{t('helperFlow.noReady')}</div>
      ) : (
        awaitingHandoff.map((order) => (
          <div
            className="card ticket-card-ready"
            key={order.id}
            style={{ marginTop: 10, padding: 14, boxShadow: 'none' }}
          >
            <div className="row" style={{ marginBottom: 4 }}>
              <strong style={{ fontSize: '1.05rem' }}>
                Table <span className="display-font">{order.table_label}</span>{' '}
                <span className="muted">#{order.id}</span>
              </strong>
              <StatusBadge status="ready" />
            </div>
            <div className="muted" style={{ marginBottom: 10 }}>Station: {order.station_group}</div>
            <ul style={{ margin: '0 0 12px', padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
              {order.items.map((item) => (
                <li key={item.id} style={{ background: 'var(--surface-warm)', padding: '7px 10px', borderRadius: 8, fontSize: '0.88rem' }}>
                  <strong style={{ color: 'var(--primary)' }}>{item.quantity}×</strong> {item.name}
                  {item.special_note ? <div className="muted">"{item.special_note}"</div> : null}
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-success btn-block" onClick={() => handleHandoff(order.id)}>
              {t('helperFlow.handoff')}
            </button>
          </div>
        ))
      )}
    </section>
  );

  const renderDonePanel = () => (
    <section className="card">
      <div className="row" style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: '0.98rem' }}>✓ Done &amp; handed off</strong>
        <span className="badge badge-neutral">{doneRequests.length + handedOffOrders.length}</span>
      </div>
      {doneRequests.length === 0 && handedOffOrders.length === 0 ? (
        <div className="empty-dashed">Finished tasks and handoffs appear here.</div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {handedOffOrders.map((o) => (
            <div key={`ho-${o.id}`} style={{ background: 'var(--surface-warm)', padding: 10, borderRadius: 10, fontSize: '0.86rem' }}>
              <strong>Table {o.table_label} #{o.id}</strong> — Handed to waiter
              {o.handed_off_by_name ? ` (${o.handed_off_by_name})` : ''}
            </div>
          ))}
          {doneRequests.map((r) => (
            <div key={`dr-${r.id}`} style={{ background: 'var(--surface-warm)', padding: 10, borderRadius: 10, fontSize: '0.86rem' }}>
              <strong>{r.message}</strong> — Done ({r.accepted_by_name || 'Helper'})
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <StaffSidebarLayout
      title={t('helperFlow.title')}
      subtitle={`${staff.name} · ready tickets & chef prep requests`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      navItems={navItems}
      activeNav={nav}
      onSelectNav={setNav}
      reconnecting={reconnecting}
    >
      {error && <div className="alert alert-error">{error}</div>}

      <div className="kpi-grid">
        <KpiStatCard icon="🧑‍🍳" tone="amber" value={openRequests.length} label="Open prep requests" />
        <KpiStatCard icon="⏳" tone="blue" value={inProgressRequests.length} label="In progress" />
        <KpiStatCard icon="🛍️" tone="green" value={awaitingHandoff.length} label="Awaiting handoff" />
        <KpiStatCard icon="✓" tone="purple" value={handedOffOrders.length} label="Handed to waiter" />
      </div>

      {nav === 'overview' && (
        <div className="grid-3">
          {renderRequestsPanel()}
          {renderReadyPanel()}
          {renderDonePanel()}
        </div>
      )}
      {nav === 'requests' && renderRequestsPanel()}
      {nav === 'ready' && renderReadyPanel()}
    </StaffSidebarLayout>
  );
}
