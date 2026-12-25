import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, createSocket } from '../api.js';
import { t } from '../i18n/index.js';
import { StaffShell, StatusBadge, Icon } from '../components/Shared.jsx';

export default function Waiter({ token, staff, onLogout }) {
  const [tables, setTables] = useState([]);
  const [calls, setCalls] = useState([]);
  const [readyOrders, setReadyOrders] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reconnecting, setReconnecting] = useState(false);
  const [view, setView] = useState('overview');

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

  const occupied = tables.filter((x) => x.open_session).length;
  const nav = [
    { key: 'overview', label: 'Overview', short: 'Overview', icon: 'grid' },
    { key: 'calls', label: 'Help calls', short: 'Calls', icon: 'bell', badge: calls.length },
    { key: 'deliver', label: 'Deliveries', short: 'Deliver', icon: 'bag', badge: readyOrders.length },
    { key: 'tables', label: 'Tables', short: 'Tables', icon: 'users' },
  ];
  const show = (k) => view === 'overview' || view === k;

  const callsPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="bell" /> {t('waiterFlow.callsTitle')} <span className={`count ${calls.length ? 'hot' : ''}`}>{calls.length}</span></h2>
      </div>
      <div className={`col-body ${view === 'calls' ? 'grid-auto' : ''}`}>
        {calls.length === 0 ? (
          <div className="empty"><Icon name="check" />{t('waiterFlow.noCalls')}</div>
        ) : (
          calls.map((c) => (
            <div key={c.id} className={`ticket ${c.escalated ? 't-danger' : 't-blue'}`}>
              <div className="ticket-head">
                <div className="ticket-table"><small>Table</small>{c.table_label}</div>
                {c.escalated && <StatusBadge status="escalated" label={t('waiterFlow.escalated')} />}
              </div>
              <div className="ticket-meta"><span><Icon name="clock" />Guest is asking for a waiter</span></div>
              <button type="button" className="btn btn-primary btn-block" onClick={() => acceptCall(c.id)}>
                {t('waiterFlow.accept')}
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );

  const deliverPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="bag" /> {t('waiterFlow.readyTitle')} <span className={`count ${readyOrders.length ? 'hot' : ''}`}>{readyOrders.length}</span></h2>
      </div>
      <div className={`col-body ${view === 'deliver' ? 'grid-auto' : ''}`}>
        {readyOrders.length === 0 ? (
          <div className="empty"><Icon name="bag" />{t('waiterFlow.noReady')}</div>
        ) : (
          readyOrders.map((order) => (
            <div key={order.id} className="ticket t-ready">
              <div className="ticket-head">
                <div className="ticket-table"><small>Table</small>{order.table_label}<small>#{order.id}</small></div>
                <StatusBadge status="ready" />
              </div>
              {order.handed_off_at && (
                <div className="ticket-meta" style={{ color: 'var(--green)' }}><span><Icon name="check" />{t('waiterFlow.handedOff')}</span></div>
              )}
              <ul className="lines">
                {order.items.map((item) => (
                  <li key={item.id}><span className="qty">{item.quantity}×</span><span>{item.name}</span></li>
                ))}
              </ul>
              <button type="button" className="btn btn-success btn-block" onClick={() => markServed(order.id)}>
                {t('waiterFlow.delivered')}
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );

  const tablesPanel = (
    <section className="col">
      <div className="col-head">
        <h2><Icon name="users" /> {t('waiterFlow.tablesTitle')} <span className="count">{tables.length}</span></h2>
        <span className="muted">{occupied} occupied · {tables.length - occupied} free</span>
      </div>
      <div className="tiles">
        {tables.map((tbl) => (
          <div
            key={tbl.id}
            className={`tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''}`}
          >
            <div className="tile-top">
              <span className="tile-label">{tbl.label}</span>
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
                <div className="row">
                  <span className="muted">Running total</span>
                  <span className="tile-total">{t('currency')}{tbl.running_total}</span>
                </div>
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
    <StaffShell
      title={t('waiterFlow.title')}
      subtitle={`${staff.name} · floor control`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      nav={nav}
      active={view}
      onNav={setView}
      reconnecting={reconnecting}
    >
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {view === 'overview' && (
        <div className="stats">
          <div className="stat"><div className="stat-ico red"><Icon name="bell" /></div><div><div className="stat-num">{calls.length}</div><div className="stat-lbl">Open help calls</div></div></div>
          <div className="stat"><div className="stat-ico green"><Icon name="bag" /></div><div><div className="stat-num">{readyOrders.length}</div><div className="stat-lbl">Ready to deliver</div></div></div>
          <div className="stat"><div className="stat-ico blue"><Icon name="users" /></div><div><div className="stat-num">{occupied}</div><div className="stat-lbl">Tables occupied</div></div></div>
          <div className="stat"><div className="stat-ico amber"><Icon name="check" /></div><div><div className="stat-num">{tables.length - occupied}</div><div className="stat-lbl">Tables free</div></div></div>
        </div>
      )}

      {view === 'overview' ? (
        <div className="board cols-side-main">
          <div className="stack">{callsPanel}{deliverPanel}</div>
          {tablesPanel}
        </div>
      ) : (
        <>
          {view === 'calls' && callsPanel}
          {view === 'deliver' && deliverPanel}
          {view === 'tables' && tablesPanel}
        </>
      )}
    </StaffShell>
  );
}
