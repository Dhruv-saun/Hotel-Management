import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { StaffShell, StatusBadge, Icon } from '../components/Shared.jsx';

export default function Helper({ token, staff, onLogout }) {
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [reconnecting, setReconnecting] = useState(false);
  const [view, setView] = useState('overview');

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
      await apiFetch(`/api/helper/orders/${orderId}/handoff`, {
        method: 'POST',
        token,
      });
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

  const activeRequests = requests.filter((r) => r.status !== 'done');
  const doneRequests = requests.filter((r) => r.status === 'done');

  const nav = [
    { key: 'overview', label: 'Overview', short: 'Overview', icon: 'grid' },
    { key: 'prep', label: 'Prep requests', short: 'Prep', icon: 'chef', badge: activeRequests.length },
    { key: 'handoff', label: 'Ready tickets', short: 'Handoff', icon: 'bag', badge: orders.filter((o) => !o.handed_off_at).length },
  ];

  const prepPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="chef" /> Kitchen help requests <span className={`count ${activeRequests.length ? 'hot' : ''}`}>{activeRequests.length}</span></h2>
      </div>
      <div className={`col-body ${view === 'prep' ? 'grid-auto' : ''}`}>
        {activeRequests.length === 0 ? (
          <div className="empty"><Icon name="check" />No open prep requests from chefs.</div>
        ) : (
          activeRequests.map((r) => (
            <div className={`ticket ${r.status === 'accepted' ? 't-cooking' : 't-queued'}`} key={r.id}>
              <div className="ticket-head">
                <strong style={{ fontSize: '1.05rem' }}>{r.message}</strong>
                <StatusBadge status={r.status === 'accepted' ? 'cooking' : 'queued'} label={r.status} />
              </div>
              <div className="ticket-meta">
                <span><Icon name="user" />From {r.requested_by_name}</span>
                {r.accepted_by_name && <span><Icon name="check" />Accepted by {r.accepted_by_name}</span>}
              </div>
              {r.status === 'open' && (
                <button type="button" className="btn btn-primary btn-block" onClick={() => acceptRequest(r.id)}>Accept Task</button>
              )}
              {r.status === 'accepted' && (
                <button type="button" className="btn btn-success btn-block" onClick={() => doneRequest(r.id)}>Mark Done</button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );

  const handoffPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="bag" /> Ready tickets <span className={`count ${orders.length ? 'hot' : ''}`}>{orders.length}</span></h2>
      </div>
      <div className={`col-body ${view === 'handoff' ? 'grid-auto' : ''}`}>
        {orders.length === 0 ? (
          <div className="empty"><Icon name="bag" />{t('helperFlow.noReady')}</div>
        ) : (
          orders.map((order) => (
            <div className="ticket t-ready" key={order.id}>
              <div className="ticket-head">
                <div className="ticket-table"><small>Table</small>{order.table_label}<small>#{order.id}</small></div>
                <StatusBadge status={order.status} />
              </div>
              <div className="ticket-meta"><span><Icon name="flame" />Station: {order.station_group}</span></div>
              <ul className="lines">
                {order.items.map((item) => (
                  <li key={item.id}>
                    <span className="qty">{item.quantity}×</span>
                    <span>{item.name}{item.special_note && <span className="line-note">“{item.special_note}”</span>}</span>
                  </li>
                ))}
              </ul>
              {order.handed_off_at ? (
                <div className="alert alert-success" style={{ marginBottom: 0 }}>
                  {t('helperFlow.alreadyHanded')}
                  {order.handed_off_by_name ? ` (${order.handed_off_by_name})` : ''}
                </div>
              ) : (
                <button type="button" className="btn btn-success btn-block" onClick={() => handleHandoff(order.id)}>
                  {t('helperFlow.handoff')}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );

  const historyPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="check" /> Done &amp; handed off <span className="count">{doneRequests.length + orders.filter((o) => o.handed_off_at).length}</span></h2>
      </div>
      <div className="col-body">
        {doneRequests.length + orders.filter((o) => o.handed_off_at).length === 0 ? (
          <div className="empty"><Icon name="clock" />Finished tasks and handoffs appear here.</div>
        ) : (
          <>
            {doneRequests.map((r) => (
              <div className="ticket t-green" key={`r${r.id}`} style={{ padding: 11 }}>
                <div className="ticket-head" style={{ marginBottom: 2 }}><strong>{r.message}</strong><StatusBadge status="done" label="done" /></div>
                <div className="muted">{r.accepted_by_name ? `By ${r.accepted_by_name}` : `From ${r.requested_by_name}`}</div>
              </div>
            ))}
            {orders.filter((o) => o.handed_off_at).map((o) => (
              <div className="ticket t-green" key={`o${o.id}`} style={{ padding: 11 }}>
                <div className="ticket-head" style={{ marginBottom: 2 }}><strong>Table {o.table_label} · #{o.id}</strong><StatusBadge status="delivered" label="handed off" /></div>
                <div className="muted">{o.handed_off_by_name ? `By ${o.handed_off_by_name}` : 'Waiting for waiter pickup'}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );

  return (
    <StaffShell
      title={t('helperFlow.title')}
      subtitle={`${staff.name} · ready tickets & chef prep requests`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      nav={nav}
      active={view}
      onNav={setView}
      reconnecting={reconnecting}
    >
      {error && <div className="alert alert-error">{error}</div>}
      {view === 'overview' && (
        <div className="stats">
          <div className="stat"><div className="stat-ico amber"><Icon name="chef" /></div><div><div className="stat-num">{requests.filter((r) => r.status === 'open').length}</div><div className="stat-lbl">Open prep requests</div></div></div>
          <div className="stat"><div className="stat-ico blue"><Icon name="clock" /></div><div><div className="stat-num">{requests.filter((r) => r.status === 'accepted').length}</div><div className="stat-lbl">In progress</div></div></div>
          <div className="stat"><div className="stat-ico green"><Icon name="bag" /></div><div><div className="stat-num">{orders.filter((o) => !o.handed_off_at).length}</div><div className="stat-lbl">Awaiting handoff</div></div></div>
          <div className="stat"><div className="stat-ico violet"><Icon name="check" /></div><div><div className="stat-num">{orders.filter((o) => o.handed_off_at).length}</div><div className="stat-lbl">Handed to waiter</div></div></div>
        </div>
      )}
      {view === 'overview' ? (
        <div className="board cols-3 helper">{prepPanel}{handoffPanel}{historyPanel}</div>
      ) : view === 'prep' ? prepPanel : handoffPanel}
    </StaffShell>
  );
}
