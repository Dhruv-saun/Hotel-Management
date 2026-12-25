import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { RoleHeader, StatusBadge } from '../components/Shared.jsx';

export default function Helper({ token, staff, onLogout }) {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const loadReady = useCallback(async () => {
    try {
      const data = await apiFetch('/api/helper/ready', { token });
      setOrders(data.orders || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  useEffect(() => {
    loadReady();
    const socket = createSocket(token);
    socket.on('connect', () => {
      setReconnecting(false);
      loadReady();
    });
    socket.on('disconnect', () => setReconnecting(true));
    socket.on('order:ready', loadReady);
    socket.on('order:handed_off', loadReady);
    socket.on('order:updated', loadReady);
    return () => socket.disconnect();
  }, [token, loadReady]);

  async function handleHandoff(orderId) {
    try {
      await apiFetch(`/api/helper/orders/${orderId}/handoff`, {
        method: 'POST',
        token,
      });
      await loadReady();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <RoleHeader
        title={t('helperFlow.title')}
        subtitle={`${staff.name} · ${t('helperFlow.subtitle')}`}
        staff={staff}
        token={token}
        onLogout={onLogout}
      />
      <main className="container">
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        {orders.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>{t('helperFlow.noReady')}</p>
          </div>
        ) : (
          <div className="grid-2">
            {orders.map((order) => (
              <div className="card" key={order.id}>
                <div className="row" style={{ marginBottom: 8 }}>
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
      </main>
    </div>
  );
}
