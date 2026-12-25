import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { StaffShell, StatusBadge, Modal, Icon, ageMinutes } from '../components/Shared.jsx';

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

  const queued = orders.filter((o) => o.status === 'queued');
  const cooking = orders.filter((o) => o.status === 'cooking');
  const activeHelp = helperRequests.filter((r) => r.status !== 'done');
  const lowStock = menuItems.filter((i) => !i.blocked && i.stock_quantity > 0 && i.stock_quantity <= 5).length;
  const blockedCount = menuItems.filter((i) => i.blocked).length;
  const nav = [
    { key: 'queue', label: t('chefFlow.queueTab'), short: 'Queue', icon: 'flame', badge: orders.length },
    { key: 'stock', label: t('chefFlow.stockTab'), short: 'Stock', icon: 'box' },
    { key: 'helpers', label: 'Call helpers', short: 'Helpers', icon: 'chef', badge: activeHelp.length },
  ];

  function renderTicket(order) {
    const age = ageMinutes(order.created_at);
    const pct = Math.min(100, Math.round((age / Math.max(1, order.time_quote)) * 100));
    return (
      <div className={`ticket t-${order.status} ${order.has_blocked_item ? 't-danger' : ''}`} key={order.id}>
        <div className="ticket-head">
          <div className="ticket-table"><small>Table</small>{order.table_label}<small>#{order.id}</small></div>
          <StatusBadge status={order.status} />
        </div>
        <div className="ticket-meta">
          <span><Icon name="flame" />{order.station_group}</span>
          <span><Icon name="clock" />{t('chefFlow.ageMinutes', { min: age })} · quote {order.time_quote}m</span>
        </div>
        <div className={`progress ${order.is_late ? 'late' : ''}`}><i style={{ width: `${pct}%` }} /></div>
        {order.is_late && <div className="alert alert-warn" style={{ padding: '6px 10px', fontSize: '0.82rem' }}>Running past quoted time</div>}
        {order.has_blocked_item && <div className="alert alert-error" style={{ padding: '6px 10px', fontSize: '0.82rem' }}>{t('chefFlow.blockedWarning')}</div>}
        <ul className="lines">
          {order.items.map((item) => (
            <li key={item.id}>
              <span className="qty">{item.quantity}×</span>
              <span className="grow">
                <strong>{item.name}</strong>
                {item.locked && <span className="muted"> (locked)</span>}
                {item.blocked && <span className="badge badge-rejected" style={{ marginLeft: 6 }}>Blocked</span>}
                {item.special_note && <span className="line-note">Note: {item.special_note}</span>}
              </span>
            </li>
          ))}
        </ul>
        <div className="ticket-actions">
          {order.status === 'queued' && (
            <>
              <button type="button" className="btn btn-primary" onClick={() => runOrderAction(order.id, 'start')}>{t('chefFlow.startCooking')}</button>
              <button type="button" className="btn btn-danger" style={{ flex: '0 0 auto' }} onClick={() => setRejectOrder(order)}>{t('chefFlow.rejectOrder')}</button>
            </>
          )}
          {order.status === 'cooking' && (
            <button type="button" className="btn btn-success" onClick={() => runOrderAction(order.id, 'ready')}>{t('chefFlow.markReady')}</button>
          )}
        </div>
      </div>
    );
  }

  const helperCompose = (
    <>
      <p className="muted" style={{ margin: '0 0 12px' }}>Tap a quick task or send a custom message to all kitchen helpers.</p>
      <div className="row-gap" style={{ marginBottom: 12 }}>
        {['Chop onions', 'Make dough ready', 'Prep veggies', 'Clean station'].map((preset) => (
          <button key={preset} type="button" className="btn btn-sm btn-outline" onClick={() => sendHelperRequest(preset)}>{preset}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); sendHelperRequest(helpMsg); }} className="inline-form" style={{ marginBottom: 0 }}>
        <input
          className="input"
          placeholder="e.g. Bring 2kg tomatoes, chop coriander..."
          value={helpMsg}
          onChange={(e) => setHelpMsg(e.target.value)}
          required
        />
        <button type="submit" className="btn btn-primary">Send to Helpers</button>
      </form>
    </>
  );

  const helperHistory = helperRequests.length === 0 ? (
    <div className="empty">No helper requests sent yet.</div>
  ) : (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th>Request</th><th>Status</th><th>Accepted by</th><th>Sent</th></tr></thead>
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
  );

  return (
    <StaffShell
      title={t('chefFlow.title')}
      subtitle={`${staff.name} · kitchen display`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      nav={nav}
      active={tab}
      onNav={setTab}
      reconnecting={reconnecting}
    >
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}

      {tab === 'queue' && (
        <>
          <div className="stats">
            <div className="stat"><div className="stat-ico amber"><Icon name="clock" /></div><div><div className="stat-num">{queued.length}</div><div className="stat-lbl">Queued</div></div></div>
            <div className="stat"><div className="stat-ico red"><Icon name="flame" /></div><div><div className="stat-num">{cooking.length}</div><div className="stat-lbl">Cooking now</div></div></div>
            <div className="stat"><div className="stat-ico violet"><Icon name="alert" /></div><div><div className="stat-num">{orders.filter((o) => o.is_late).length}</div><div className="stat-lbl">Running late</div></div></div>
            <div className="stat"><div className="stat-ico blue"><Icon name="chef" /></div><div><div className="stat-num">{activeHelp.length}</div><div className="stat-lbl">Helper requests</div></div></div>
          </div>
          <div className="board cols-3">
            <section className="col">
              <div className="col-head"><h2>Queued <span className="count">{queued.length}</span></h2><span className="muted">oldest first</span></div>
              <div className="col-body">
                {queued.length === 0 ? <div className="empty"><Icon name="check" />{t('chefFlow.noOrders')}</div> : queued.map(renderTicket)}
              </div>
            </section>
            <section className="col">
              <div className="col-head"><h2>Cooking <span className="count hot">{cooking.length}</span></h2></div>
              <div className="col-body">
                {cooking.length === 0 ? <div className="empty"><Icon name="flame" />Nothing on the fire.</div> : cooking.map(renderTicket)}
              </div>
            </section>
            <section className="col">
              <div className="col-head"><h2>Call helpers</h2><span className="count">{activeHelp.length}</span></div>
              <div className="card" style={{ marginBottom: 12 }}>{helperCompose}</div>
              <div className="col-body">
                {activeHelp.slice(0, 4).map((r) => (
                  <div key={r.id} className={`ticket ${r.status === 'accepted' ? 't-cooking' : 't-queued'}`}>
                    <div className="ticket-head">
                      <strong>{r.message}</strong>
                      <StatusBadge status={r.status === 'accepted' ? 'cooking' : 'queued'} label={r.status} />
                    </div>
                    <div className="muted">{r.accepted_by_name ? `Taken by ${r.accepted_by_name}` : 'Waiting for a helper'}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}

      {tab === 'stock' && (
        <>
          <div className="stats">
            <div className="stat"><div className="stat-ico blue"><Icon name="book" /></div><div><div className="stat-num">{menuItems.length}</div><div className="stat-lbl">Dishes on menu</div></div></div>
            <div className="stat"><div className="stat-ico green"><Icon name="check" /></div><div><div className="stat-num">{menuItems.filter((i) => !i.blocked && i.stock_quantity > 0).length}</div><div className="stat-lbl">Available</div></div></div>
            <div className="stat"><div className="stat-ico amber"><Icon name="alert" /></div><div><div className="stat-num">{lowStock}</div><div className="stat-lbl">Low stock (≤5)</div></div></div>
            <div className="stat"><div className="stat-ico red"><Icon name="x" /></div><div><div className="stat-num">{blockedCount}</div><div className="stat-lbl">Blocked</div></div></div>
          </div>
          <div className="card card-flush table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Dish</th><th>Station</th><th>Status</th><th>Qty</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {menuItems.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.name}</strong><div className="muted">{item.category}</div></td>
                    <td><span className="tag">{item.station}</span></td>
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
                        style={{ maxWidth: 90, padding: '6px 8px', minHeight: 36 }}
                        value={stockDrafts[item.id] ?? item.stock_quantity}
                        onChange={(e) => setStockDrafts((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))}
                      />
                    </td>
                    <td>
                      <div className="row-gap">
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => saveStock(item.id, { stock_quantity: Number(stockDrafts[item.id] ?? 0) })}>{t('chefFlow.saveStock')}</button>
                        <button type="button" className={`btn btn-sm ${item.blocked ? 'btn-success' : 'btn-danger'}`} onClick={() => saveStock(item.id, { blocked: !item.blocked })}>
                          {item.blocked ? t('chefFlow.unblockDish') : t('chefFlow.blockDish')}
                        </button>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => reportEmpty(item)}>{t('chefFlow.reportEmpty')}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'helpers' && (
        <div className="board cols-side-main">
          <div className="card">
            <div className="card-title"><h2>Ask kitchen helpers for prep help</h2></div>
            {helperCompose}
          </div>
          <div className="card card-flush">
            <div className="card-title" style={{ padding: '16px 18px 0' }}><h2>Request history</h2><span className="count">{helperRequests.length}</span></div>
            {helperHistory}
          </div>
        </div>
      )}

      {rejectOrder && (
        <Modal title={`Reject order #${rejectOrder.id}`} onClose={() => setRejectOrder(null)}>
          <form onSubmit={confirmReject}>
            <div className="field">
              <label htmlFor="reject-reason">Reason shown to guest</label>
              <input id="reject-reason" className="input" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} required />
            </div>
            <div className="row-gap">
              <button type="submit" className="btn btn-danger">Confirm reject</button>
              <button type="button" className="btn btn-outline" onClick={() => setRejectOrder(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </StaffShell>
  );
}
