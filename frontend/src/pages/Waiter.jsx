import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { RoleHeader, StatusBadge } from '../components/Shared.jsx';

export default function Waiter({ token, staff, onLogout }) {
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
      const res = await apiFetch(`/api/waiter/tables/${tableId}/seat`, {
        method: 'POST',
        token,
      });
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
      if (res.autoClosed) {
        setNotice('Order delivered and UPI table auto-closed!');
      }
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

  return (
    <div>
      <RoleHeader
        title={t('waiterFlow.title')}
        subtitle={staff.name}
        staff={staff}
        token={token}
        onLogout={onLogout}
      />
      <main className="container">
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <section className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>
            {t('waiterFlow.callsTitle')} ({calls.length})
          </h2>
          {calls.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{t('waiterFlow.noCalls')}</p>
          ) : (
            <div className="grid-2">
              {calls.map((c) => (
                <div
                  key={c.id}
                  className="card"
                  style={c.escalated ? { borderColor: 'var(--red)', background: 'var(--red-soft)' } : undefined}
                >
                  <div className="row" style={{ marginBottom: 8 }}>
                    <strong>Table {c.table_label}</strong>
                    {c.escalated && <StatusBadge status="escalated" label={t('waiterFlow.escalated')} />}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => acceptCall(c.id)}
                  >
                    {t('waiterFlow.accept')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>
            {t('waiterFlow.readyTitle')} ({readyOrders.length})
          </h2>
          {readyOrders.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{t('waiterFlow.noReady')}</p>
          ) : (
            <div className="grid-2">
              {readyOrders.map((order) => (
                <div key={order.id} className="card">
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong>Table {order.table_label} · #{order.id}</strong>
                    <StatusBadge status="ready" />
                  </div>
                  {order.handed_off_at && (
                    <div className="muted" style={{ marginBottom: 6, color: 'var(--green)' }}>
                      ✓ {t('waiterFlow.handedOff')}
                    </div>
                  )}
                  <ul style={{ margin: '0 0 10px', paddingLeft: 18 }}>
                    {order.items.map((item) => (
                      <li key={item.id}>{item.quantity}× {item.name}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="btn btn-success btn-block"
                    onClick={() => markServed(order.id)}
                  >
                    {t('waiterFlow.delivered')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>{t('waiterFlow.tablesTitle')}</h2>
          <div className="grid-tables">
            {tables.map((tbl) => (
              <div
                key={tbl.id}
                className={`table-tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''}`}
              >
                <div className="row">
                  <strong>{tbl.label}</strong>
                  <StatusBadge status={tbl.dashboard_status} />
                </div>
                {!tbl.open_session ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => seatTable(tbl.id)}
                  >
                    {t('waiterFlow.seatTable')}
                  </button>
                ) : (
                  <>
                    <div>
                      <span className="muted">{t('waiterFlow.tableCode')}: </span>
                      <span className="code-display" style={{ fontSize: '1.05rem', padding: '2px 8px' }}>
                        {tbl.open_session.code}
                      </span>
                    </div>
                    <div className="muted">Total: {t('currency')}{tbl.running_total}</div>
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
      </main>
    </div>
  );
}
