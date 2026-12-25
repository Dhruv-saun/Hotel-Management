import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { RoleHeader, StatusBadge, Modal } from '../components/Shared.jsx';

export default function Chef({ token, staff, onLogout }) {
  const [tab, setTab] = useState('queue');
  const [orders, setOrders] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [helperRequests, setHelperRequests] = useState([]);
  const [helpMsg, setHelpMsg] = useState('');
  const [stockDrafts, setStockDrafts] = useState({});
  const [rejectOrder, setRejectOrder] = useState(null);
  const [rejectReason, setRejectReason] = useState('Dish unavailable');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const loadQueue = useCallback(async () => {
    try {
      const data = await apiFetch('/api/chef/queue', { token });
      setOrders(data.orders || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  const loadMenu = useCallback(async () => {
    try {
      const data = await apiFetch('/api/menu?all=1', { token });
      const items = data.items || [];
      setMenuItems(items);
      const drafts = {};
      for (const i of items) drafts[i.id] = i.stock_quantity;
      setStockDrafts(drafts);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  const loadHelperRequests = useCallback(async () => {
    try {
      const data = await apiFetch('/api/helper/requests', { token });
      setHelperRequests(data.requests || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  useEffect(() => {
    loadQueue();
    loadMenu();
    loadHelperRequests();
    const socket = createSocket(token);
    socket.on('connect', () => {
      setReconnecting(false);
      loadQueue();
      loadMenu();
      loadHelperRequests();
    });
    socket.on('disconnect', () => setReconnecting(true));
    socket.on('order:new', loadQueue);
    socket.on('order:updated', loadQueue);
    socket.on('order:rebalanced_in', loadQueue);
    socket.on('order:rebalanced_out', loadQueue);
    socket.on('order:blocked_item', () => {
      setNotice('A queued order contains a newly blocked dish.');
      loadQueue();
    });
    socket.on('menu:updated', loadMenu);
    socket.on('helper_request:open', loadHelperRequests);
    socket.on('helper_request:updated', loadHelperRequests);
    return () => socket.disconnect();
  }, [token, loadQueue, loadMenu, loadHelperRequests]);

  async function runOrderAction(orderId, action) {
    setError('');
    try {
      await apiFetch(`/api/chef/orders/${orderId}/${action}`, { method: 'POST', token });
      await loadQueue();
    } catch (err) {
      setError(err.message);
    }
  }

  async function confirmReject(e) {
    e.preventDefault();
    if (!rejectOrder) return;
    setError('');
    try {
      await apiFetch(`/api/chef/orders/${rejectOrder.id}/reject`, {
        method: 'POST',
        token,
        body: { reason: rejectReason },
      });
      setRejectOrder(null);
      setRejectReason('Dish unavailable');
      await loadQueue();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveStock(itemId, updates) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/chef/menu/${itemId}/stock`, {
        method: 'PATCH',
        token,
        body: updates,
      });
      if (res.affectedOrders?.length > 0) {
        setNotice(`Blocked item affects ${res.affectedOrders.length} queued order(s). Reject button enabled on queue.`);
      } else {
        setNotice('Stock updated.');
      }
      await loadMenu();
      await loadQueue();
    } catch (err) {
      setError(err.message);
    }
  }

  async function reportEmpty(item) {
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/chef/empty-items', {
        method: 'POST',
        token,
        body: { menu_item_id: item.id, note: `Reported empty by ${staff.name}` },
      });
      setNotice(`Sent empty-item report for "${item.name}" to Admin.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendHelperRequest(message) {
    const clean = String(message || '').trim();
    if (!clean) return;
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/chef/helper-requests', {
        method: 'POST',
        token,
        body: { message: clean },
      });
      setHelpMsg('');
      setNotice(`Sent request to helpers: "${clean}"`);
      await loadHelperRequests();
    } catch (err) {
      setError(err.message);
    }
  }

  function ageMinutes(createdAt) {
    return Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  }

  return (
    <div>
      <RoleHeader
        title={t('chefFlow.title')}
        subtitle={staff.name}
        staff={staff}
        token={token}
        onLogout={onLogout}
      />
      <main className="container">
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-info">{notice}</div>}

        <div className="tabs">
          <button
            type="button"
            className={`tab ${tab === 'queue' ? 'active' : ''}`}
            onClick={() => setTab('queue')}
          >
            {t('chefFlow.queueTab')} ({orders.length})
          </button>
          <button
            type="button"
            className={`tab ${tab === 'stock' ? 'active' : ''}`}
            onClick={() => setTab('stock')}
          >
            {t('chefFlow.stockTab')}
          </button>
          <button
            type="button"
            className={`tab ${tab === 'helpers' ? 'active' : ''}`}
            onClick={() => setTab('helpers')}
          >
            Call Helper ({helperRequests.filter((r) => r.status !== 'done').length})
          </button>
        </div>

        {tab === 'queue' && (
          orders.length === 0 ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>{t('chefFlow.noOrders')}</p>
            </div>
          ) : (
            <div className="grid-2">
              {orders.map((order) => (
                <div className="card" key={order.id} style={order.has_blocked_item ? { borderColor: 'var(--red)' } : undefined}>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong>Table {order.table_label} · #{order.id}</strong>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="row muted" style={{ marginBottom: 8 }}>
                    <span>Station: {order.station_group}</span>
                    <span>
                      {t('chefFlow.ageMinutes', { min: ageMinutes(order.created_at) })} · Quote {order.time_quote}m
                    </span>
                  </div>
                  {order.is_late && (
                    <div className="alert alert-warn" style={{ padding: '6px 10px', fontSize: '0.82rem' }}>
                      Running past quoted time
                    </div>
                  )}
                  {order.has_blocked_item && (
                    <div className="alert alert-error" style={{ padding: '6px 10px', fontSize: '0.82rem' }}>
                      {t('chefFlow.blockedWarning')}
                    </div>
                  )}
                  <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>
                    {order.items.map((item) => (
                      <li key={item.id}>
                        <strong>{item.quantity}× {item.name}</strong>
                        {item.locked && <span className="muted"> (locked)</span>}
                        {item.blocked && <span className="badge badge-rejected" style={{ marginLeft: 6 }}>Blocked</span>}
                        {item.special_note && <div className="muted">Note: {item.special_note}</div>}
                      </li>
                    ))}
                  </ul>
                  <div className="row-gap">
                    {order.status === 'queued' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => runOrderAction(order.id, 'start')}
                        >
                          {t('chefFlow.startCooking')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => setRejectOrder(order)}
                        >
                          {t('chefFlow.rejectOrder')}
                        </button>
                      </>
                    )}
                    {order.status === 'cooking' && (
                      <button
                        type="button"
                        className="btn btn-success btn-block"
                        onClick={() => runOrderAction(order.id, 'ready')}
                      >
                        {t('chefFlow.markReady')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'stock' && (
          <div className="card data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Dish</th>
                  <th>Station</th>
                  <th>Status</th>
                  <th>Qty</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {menuItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                      <div className="muted">{item.category}</div>
                    </td>
                    <td>{item.station}</td>
                    <td>
                      {item.blocked ? (
                        <StatusBadge status="rejected" label="Blocked" />
                      ) : item.stock_quantity <= 0 ? (
                        <StatusBadge status="cancelled" label="Out of stock" />
                      ) : (
                        <StatusBadge status="free" label="Available" />
                      )}
                    </td>
                    <td style={{ minWidth: 110 }}>
                      <input
                        type="number"
                        min="0"
                        className="input"
                        style={{ maxWidth: 90, padding: '6px 8px', minHeight: 34 }}
                        value={stockDrafts[item.id] ?? item.stock_quantity}
                        onChange={(e) =>
                          setStockDrafts((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))
                        }
                      />
                    </td>
                    <td>
                      <div className="row-gap">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => saveStock(item.id, { stock_quantity: Number(stockDrafts[item.id] ?? 0) })}
                        >
                          {t('chefFlow.saveStock')}
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${item.blocked ? 'btn-success' : 'btn-danger'}`}
                          onClick={() => saveStock(item.id, { blocked: !item.blocked })}
                        >
                          {item.blocked ? t('chefFlow.unblockDish') : t('chefFlow.blockDish')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => reportEmpty(item)}
                        >
                          {t('chefFlow.reportEmpty')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'helpers' && (
          <div className="card">
            <h2 style={{ margin: '0 0 8px', fontSize: '1.05rem' }}>Ask Kitchen Helpers for Prep Help</h2>
            <p className="muted" style={{ margin: '0 0 12px' }}>
              Tap a quick task or send a custom message to all kitchen helpers.
            </p>
            <div className="row-gap" style={{ marginBottom: 12 }}>
              {['Chop onions', 'Make dough ready', 'Prep veggies', 'Clean station'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => sendHelperRequest(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendHelperRequest(helpMsg);
              }}
              className="row-gap"
              style={{ marginBottom: 16 }}
            >
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="e.g. Bring 2kg tomatoes, chop coriander..."
                value={helpMsg}
                onChange={(e) => setHelpMsg(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary">Send to Helpers</button>
            </form>
            {helperRequests.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No helper requests sent yet.</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Request</th><th>Status</th><th>Accepted by</th><th>Sent</th></tr>
                  </thead>
                  <tbody>
                    {helperRequests.map((r) => (
                      <tr key={r.id}>
                        <td><strong>{r.message}</strong></td>
                        <td><StatusBadge status={r.status === 'done' ? 'served' : r.status === 'accepted' ? 'cooking' : 'queued'} label={r.status} /></td>
                        <td>{r.accepted_by_name || '—'}</td>
                        <td className="muted">{new Date(r.created_at).toLocaleTimeString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {rejectOrder && (
          <Modal title={`Reject order #${rejectOrder.id}`} onClose={() => setRejectOrder(null)}>
            <form onSubmit={confirmReject}>
              <div className="field">
                <label htmlFor="reject-reason">Reason shown to guest</label>
                <input
                  id="reject-reason"
                  className="input"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  required
                />
              </div>
              <div className="row-gap">
                <button type="submit" className="btn btn-danger">Confirm reject</button>
                <button type="button" className="btn btn-outline" onClick={() => setRejectOrder(null)}>Cancel</button>
              </div>
            </form>
          </Modal>
        )}
      </main>
    </div>
  );
}
