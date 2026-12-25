import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { RoleHeader, StatusBadge } from '../components/Shared.jsx';

export default function Helper({ token, staff, onLogout }) {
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

  return (
    <div>
      <RoleHeader
        title={t('helperFlow.title')}
        subtitle={`${staff.name} · Ready tickets & chef prep requests`}
        staff={staff}
        token={token}
        onLogout={onLogout}
      />
      <main className="container">
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        <section className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>
            Kitchen Help Requests ({activeRequests.length})
          </h2>
          {activeRequests.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No open prep requests from chefs.</p>
          ) : (
            <div className="grid-2">
              {activeRequests.map((r) => (
                <div className="card" key={r.id}>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong>{r.message}</strong>
                    <StatusBadge status={r.status === 'accepted' ? 'cooking' : 'queued'} label={r.status} />
                  </div>
                  <div className="muted" style={{ marginBottom: 10 }}>
                    From {r.requested_by_name}
                    {r.accepted_by_name ? ` · Accepted by ${r.accepted_by_name}` : ''}
                  </div>
                  <div className="row-gap">
                    {r.status === 'open' && (
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        onClick={() => acceptRequest(r.id)}
                      >
                        Accept Task
                      </button>
                    )}
                    {r.status === 'accepted' && (
                      <button
                        type="button"
                        className="btn btn-success btn-block"
                        onClick={() => doneRequest(r.id)}
                      >
                        Mark Done
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>
            Ready Tickets ({orders.length})
          </h2>
          {orders.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{t('helperFlow.noReady')}</p>
          ) : (
            <div className="grid-2">
              {orders.map((order) => (
                <div className="card" key={order.id}>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong>Table {order.table_label} · #{order.id}</strong>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="muted" style={{ marginBottom: 8 }}>Station: {order.station_group}</div>
                  <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>
                    {order.items.map((item) => (
                      <li key={item.id}>
                        {item.quantity}× {item.name}
                        {item.special_note ? ` — "${item.special_note}"` : ''}
                      </li>
                    ))}
                  </ul>
                  {order.handed_off_at ? (
                    <div className="alert alert-success" style={{ marginBottom: 0 }}>
                      {t('helperFlow.alreadyHanded')}
                      {order.handed_off_by_name ? ` (${order.handed_off_by_name})` : ''}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-success btn-block"
                      onClick={() => handleHandoff(order.id)}
                    >
                      {t('helperFlow.handoff')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
