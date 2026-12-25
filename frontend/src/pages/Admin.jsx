import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, createSocket, downloadFile } from '../api.js';
import { t } from '../i18n/index.js';
import { StaffShell, StatusBadge, Icon } from '../components/Shared.jsx';

export default function Admin({ token, staff, onLogout }) {
  const [tab, setTab] = useState('tables');
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [payments, setPayments] = useState([]);
  const [alerts, setAlerts] = useState({ empty_items: [], escalated_calls: [] });
  const [staffList, setStaffList] = useState([]);
  const [stationsData, setStationsData] = useState({ stations: [], assignments: [] });
  const [menuItems, setMenuItems] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Setup forms
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newStaff, setNewStaff] = useState({ name: '', role: 'waiter', pin: '' });
  const [newStation, setNewStation] = useState({ name: '', label: '' });
  const [newDish, setNewDish] = useState({
    name: '',
    description: '',
    price: '',
    category: 'mains',
    station: 'general',
    stock_quantity: 10,
  });

  const loadTables = useCallback(async () => {
    try {
      const data = await apiFetch('/api/tables', { token });
      setTables(data.tables || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  const loadPayments = useCallback(async () => {
    try {
      const data = await apiFetch('/api/admin/payments', { token });
      setPayments(data.payments || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  const loadAlerts = useCallback(async () => {
    try {
      const data = await apiFetch('/api/admin/alerts', { token });
      setAlerts(data);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  const loadSetup = useCallback(async () => {
    try {
      const [sRes, stRes, mRes] = await Promise.all([
        apiFetch('/api/staff', { token }),
        apiFetch('/api/admin/stations', { token }),
        apiFetch('/api/menu?all=1', { token }),
      ]);
      setStaffList(sRes.staff || []);
      setStationsData(stRes);
      setMenuItems(mRes.items || []);
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  useEffect(() => {
    loadTables();
    loadAlerts();
    const socket = createSocket(token);
    socket.on('table:updated', loadTables);
    socket.on('call:escalated', loadAlerts);
    socket.on('call:open', loadAlerts);
    socket.on('call:accepted', loadAlerts);
    socket.on('empty_item:reported', loadAlerts);
    socket.on('stock:updated', loadSetup);
    return () => socket.disconnect();
  }, [token, loadTables, loadAlerts, loadSetup]);

  useEffect(() => {
    if (tab === 'payments') loadPayments();
    if (tab === 'alerts') loadAlerts();
    if (tab === 'setup') loadSetup();
  }, [tab, loadPayments, loadAlerts, loadSetup]);

  async function closeTableSession(sessionId) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/sessions/${sessionId}/close`, { method: 'POST', token });
      setNotice('Table closed and returned to free.');
      setSelectedTable(null);
      await loadTables();
    } catch (err) {
      setError(err.message);
    }
  }

  async function voidOrder(orderId) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/staff/orders/${orderId}/void`, {
        method: 'POST',
        token,
        body: { reason: 'Voided by admin' },
      });
      setNotice(`Order #${orderId} voided.`);
      setSelectedTable(null);
      await loadTables();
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
      await loadTables();
      setSelectedTable(null);
      setNotice('Payment marked as collected.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExport(format) {
    setError('');
    try {
      await downloadFile(`/api/admin/export?format=${format}`, token, `orders.${format}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function ackAlert(reportId) {
    try {
      await apiFetch(`/api/admin/alerts/empty-items/${reportId}/ack`, { method: 'POST', token });
      await loadAlerts();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addTable(e) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/admin/tables', { method: 'POST', token, body: { label: newTableLabel } });
      setNewTableLabel('');
      await loadTables();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeTable(tbl) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/tables/${tbl.id}`, { method: 'DELETE', token });
      setNotice(`Removed table ${tbl.label}.`);
      await loadTables();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addStaff(e) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/admin/staff', { method: 'POST', token, body: newStaff });
      setNewStaff({ name: '', role: 'waiter', pin: '' });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeStaff(member) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/staff/${member.id}`, { method: 'DELETE', token });
      setNotice(`Removed ${member.name} (${member.role}).`);
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleDuty(member) {
    try {
      await apiFetch(`/api/admin/staff/${member.id}`, {
        method: 'PATCH',
        token,
        body: { on_duty: !member.on_duty },
      });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addStation(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/stations', { method: 'POST', token, body: newStation });
      setNewStation({ name: '', label: '' });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleChefStation(chef, stationName) {
    const current = chef.stations || [];
    const next = current.includes(stationName)
      ? current.filter((s) => s !== stationName)
      : [...current, stationName];
    try {
      await apiFetch(`/api/admin/chefs/${chef.id}/stations`, {
        method: 'PUT',
        token,
        body: { stations: next },
      });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addDish(e) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/admin/menu', {
        method: 'POST',
        token,
        body: {
          ...newDish,
          price: Number(newDish.price),
          stock_quantity: Number(newDish.stock_quantity),
        },
      });
      setNewDish({ name: '', description: '', price: '', category: 'mains', station: 'general', stock_quantity: 10 });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleDishBlocked(item) {
    try {
      await apiFetch(`/api/admin/menu/${item.id}`, {
        method: 'PATCH',
        token,
        body: { blocked: !item.blocked },
      });
      await loadSetup();
    } catch (err) {
      setError(err.message);
    }
  }

  const openAlertCount =
    (alerts.escalated_calls?.length || 0) +
    (alerts.empty_items?.filter((e) => !e.acknowledged).length || 0);

  const sel =
    (selectedTable && tables.find((x) => x.id === selectedTable.id)) ||
    tables.find((x) => x.has_escalated_call) ||
    tables.find((x) => x.open_session) ||
    null;
  const occupied = tables.filter((x) => x.open_session).length;
  const awaitingPay = tables.filter((x) => x.bill && x.bill.payment_status === 'pending').length;
  const escalatedCount = tables.filter((x) => x.has_escalated_call).length;
  const openTotal = tables.reduce((sum, x) => sum + (x.open_session ? Number(x.running_total || 0) : 0), 0);
  const nav = [
    { key: 'tables', label: t('adminFlow.tablesTab'), short: 'Tables', icon: 'grid' },
    { key: 'setup', label: t('adminFlow.setupTab'), short: 'Setup', icon: 'cog' },
    { key: 'payments', label: t('adminFlow.paymentsTab'), short: 'Payments', icon: 'card' },
    { key: 'alerts', label: t('adminFlow.alertsTab'), short: 'Alerts', icon: 'alert', badge: openAlertCount },
  ];
  const paymentsTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return (
    <StaffShell
      title={t('adminFlow.title')}
      subtitle={`${staff.name} · restaurant overview`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      nav={nav}
      active={tab}
      onNav={setTab}
      actions={
        <>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => handleExport('csv')}>
            <Icon name="dl" />{t('adminFlow.exportCsv')}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => handleExport('xlsx')}>
            <Icon name="dl" />{t('adminFlow.exportXlsx')}
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {/* Tables Dashboard */}
      {tab === 'tables' && (
        <>
          <div className="stats">
            <div className="stat"><div className="stat-ico green"><Icon name="check" /></div><div><div className="stat-num">{tables.length - occupied}</div><div className="stat-lbl">Free tables</div></div></div>
            <div className="stat"><div className="stat-ico blue"><Icon name="users" /></div><div><div className="stat-num">{occupied}</div><div className="stat-lbl">Occupied</div></div></div>
            <div className="stat"><div className="stat-ico amber"><Icon name="card" /></div><div><div className="stat-num">{awaitingPay}</div><div className="stat-lbl">Awaiting payment</div></div></div>
            <div className="stat"><div className="stat-ico red"><Icon name="bell" /></div><div><div className="stat-num">{escalatedCount}</div><div className="stat-lbl">Escalated calls</div></div></div>
            <div className="stat"><div className="stat-ico violet"><Icon name="receipt" /></div><div><div className="stat-num">{t('currency')}{openTotal.toFixed(0)}</div><div className="stat-lbl">Open bills total</div></div></div>
          </div>
          <div className="board cols-main-side">
            <section className="col">
              <div className="col-head"><h2>Floor</h2><span className="muted">Tap a table for orders, bill & actions</span></div>
              <div className="tiles">
                {tables.map((tbl) => (
                  <button
                    type="button"
                    key={tbl.id}
                    className={`tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''} ${sel?.id === tbl.id ? 'selected' : ''}`}
                    onClick={() => setSelectedTable(tbl)}
                  >
                    <div className="tile-top">
                      <span className="tile-label">{tbl.label}</span>
                      <StatusBadge status={tbl.dashboard_status} />
                    </div>
                    {tbl.has_escalated_call && <StatusBadge status="escalated" label="Escalated call" />}
                    {tbl.open_session ? (
                      <>
                        <div className="row"><span className="muted">Code</span><span className="code-display" style={{ fontSize: '.9rem' }}>{tbl.open_session.code}</span></div>
                        <div className="tile-total">{t('currency')}{tbl.running_total}</div>
                        {tbl.bill && <div className="muted">{tbl.bill.payment_mode.toUpperCase()} · {tbl.bill.payment_status}</div>}
                      </>
                    ) : (
                      <div className="muted">Available</div>
                    )}
                  </button>
                ))}
              </div>
            </section>

            <aside className="panel">
              {!sel ? (
                <div className="panel-empty">
                  <Icon name="grid" />
                  <h3>Select a table</h3>
                  <p className="muted">Orders, bill, void and close actions appear here.</p>
                </div>
              ) : (
                <>
                  <div className="panel-head">
                    <div>
                      <h2>Table {sel.label}</h2>
                      <StatusBadge status={sel.dashboard_status} />
                    </div>
                    <button type="button" className="btn btn-sm btn-glass" onClick={() => setSelectedTable(tables.find((x) => x.open_session && x.id !== sel.id) || null)} aria-label="Next table"><Icon name="users" /></button>
                  </div>
                  <div className="panel-body">
                    {!sel.open_session ? (
                      <p className="muted">This table is currently free.</p>
                    ) : (
                      <>
                        <div className="kv"><span className="muted">Table code</span><span className="code-display">{sel.open_session.code}</span></div>
                        <h3 style={{ fontSize: '1rem' }}>Orders</h3>
                        {sel.orders.length === 0 ? (
                          <p className="muted" style={{ margin: 0 }}>No orders yet.</p>
                        ) : (
                          <div className="stack" style={{ gap: 8 }}>
                            {sel.orders.map((o) => (
                              <div className={`ticket t-${o.status}`} key={o.id} style={{ padding: 10 }}>
                                <div className="row">
                                  <span><strong>#{o.id}</strong> <span className="muted">{o.station_group} · {o.chef_name}</span></span>
                                  <StatusBadge status={o.status} />
                                </div>
                                {o.status === 'queued' && (
                                  <button type="button" className="btn btn-sm btn-danger" style={{ marginTop: 8 }} onClick={() => voidOrder(o.id)}>Void</button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="row" style={{ borderTop: '2px dashed var(--line-strong)', paddingTop: 12 }}>
                          <span>Bill total</span>
                          <strong className="tile-total" style={{ fontSize: '1.6rem' }}>{t('currency')}{sel.running_total}</strong>
                        </div>
                        {sel.bill && sel.bill.payment_status === 'pending' && sel.bill.payment_mode !== 'upi' && (
                          <button type="button" className="btn btn-success btn-block" onClick={() => collectPayment(sel.open_session.id, sel.bill.payment_mode)}>
                            Mark {sel.bill.payment_mode.toUpperCase()} collected
                          </button>
                        )}
                        {sel.can_admin_close ? (
                          <button type="button" className="btn btn-primary btn-block" onClick={() => closeTableSession(sel.open_session.id)}>
                            {t('adminFlow.closeTable')}
                          </button>
                        ) : (
                          <div className="alert alert-warn" style={{ marginBottom: 0 }}>{sel.close_blocked_reason}</div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}

      {/* Payments History */}
      {tab === 'payments' && (
        <>
          <div className="stats">
            <div className="stat"><div className="stat-ico green"><Icon name="card" /></div><div><div className="stat-num">{t('currency')}{paymentsTotal.toFixed(0)}</div><div className="stat-lbl">Collected</div></div></div>
            <div className="stat"><div className="stat-ico blue"><Icon name="receipt" /></div><div><div className="stat-num">{payments.length}</div><div className="stat-lbl">Payments</div></div></div>
            <div className="stat"><div className="stat-ico violet"><Icon name="grid" /></div><div><div className="stat-num">{payments.filter((p) => p.mode === 'upi').length}</div><div className="stat-lbl">UPI</div></div></div>
            <div className="stat"><div className="stat-ico amber"><Icon name="user" /></div><div><div className="stat-num">{payments.filter((p) => p.mode !== 'upi').length}</div><div className="stat-lbl">Cash / card</div></div></div>
          </div>
          <div className="board cols-main-side">
            <div className="card card-flush table-wrap">
              {payments.length === 0 ? (
                <div className="empty" style={{ margin: 16 }}>{t('adminFlow.noPayments')}</div>
              ) : (
                <table className="data-table">
                  <thead><tr><th>ID</th><th>Table</th><th>Amount</th><th>Mode</th><th>Reference</th><th>Paid At</th></tr></thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>#{p.id}</td>
                        <td><strong>{p.table_label}</strong></td>
                        <td className="price">{t('currency')}{Number(p.amount).toFixed(2)}</td>
                        <td><span className="tag">{p.mode}</span></td>
                        <td className="muted">{p.reference} {p.simulated ? '(simulated)' : ''}</td>
                        <td>{new Date(p.paid_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="stack">
              <div className="card">
                <div className="card-title"><h2>By payment mode</h2></div>
                {['upi', 'cash', 'card'].map((m) => {
                  const sum = payments.filter((p) => p.mode === m).reduce((x, p) => x + Number(p.amount || 0), 0);
                  return (
                    <div className="bar-row" key={m}>
                      <strong style={{ textTransform: 'uppercase', fontSize: '.78rem' }}>{m}</strong>
                      <div className="bar"><i style={{ width: `${paymentsTotal ? Math.round((sum / paymentsTotal) * 100) : 0}%` }} /></div>
                      <span className="price">{t('currency')}{sum.toFixed(0)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="card">
                <div className="card-title"><h2>Still to collect</h2><span className="count">{awaitingPay}</span></div>
                {tables.filter((x) => x.bill && x.bill.payment_status === 'pending').length === 0 ? (
                  <div className="muted">All bills settled.</div>
                ) : (
                  tables.filter((x) => x.bill && x.bill.payment_status === 'pending').map((x) => (
                    <div className="mini-order" key={x.id}>
                      <span><strong>{x.label}</strong> <span className="muted">{x.bill.payment_mode.toUpperCase()}</span></span>
                      <span className="price">{t('currency')}{x.running_total}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Kitchen Alerts */}
      {tab === 'alerts' && (
        <div className="board cols-2">
          <section className="col">
            <div className="col-head"><h2><Icon name="bell" /> Escalated waiter calls (&gt;60s)</h2><span className={`count ${alerts.escalated_calls?.length ? 'hot' : ''}`}>{alerts.escalated_calls?.length || 0}</span></div>
            <div className="col-body">
              {alerts.escalated_calls?.length === 0 ? (
                <div className="empty"><Icon name="check" />No escalated waiter calls.</div>
              ) : (
                alerts.escalated_calls.map((c) => (
                  <div className="ticket t-danger" key={c.id}>
                    <div className="ticket-head"><div className="ticket-table"><small>Table</small>{c.table_label}</div><StatusBadge status="escalated" /></div>
                    <div className="muted">Call #{c.id} not accepted since {new Date(c.created_at).toLocaleTimeString()}.</div>
                  </div>
                ))
              )}
            </div>
          </section>
          <section className="col">
            <div className="col-head"><h2><Icon name="box" /> Empty-item reports</h2><span className="count">{alerts.empty_items?.length || 0}</span></div>
            <div className="col-body">
              {alerts.empty_items?.length === 0 ? (
                <div className="empty"><Icon name="check" />{t('adminFlow.noAlerts')}</div>
              ) : (
                alerts.empty_items.map((r) => (
                  <div className="ticket t-queued" key={r.id}>
                    <div className="ticket-head"><strong style={{ fontSize: '1.05rem' }}>{r.menu_item_name}</strong>{r.acknowledged && <StatusBadge status="free" label="Ack" />}</div>
                    <div className="ticket-meta"><span><Icon name="user" />{r.reported_by_name}</span><span><Icon name="clock" />{new Date(r.reported_at).toLocaleString()}</span></div>
                    {r.note && <div className="muted" style={{ marginBottom: 10 }}>{r.note}</div>}
                    {!r.acknowledged && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => ackAlert(r.id)}>{t('adminFlow.acknowledge')}</button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Setup Tab */}
      {tab === 'setup' && (
        <div className="setup-grid">
          <div className="card no-print">
            <div className="card-title"><h2>Staff &amp; on-duty status</h2><span className="count">{staffList.length}</span></div>
            <form onSubmit={addStaff} className="inline-form">
              <input className="input" placeholder="Staff name" value={newStaff.name} onChange={(e) => setNewStaff((p) => ({ ...p, name: e.target.value }))} required />
              <select className="select" value={newStaff.role} onChange={(e) => setNewStaff((p) => ({ ...p, role: e.target.value }))}>
                <option value="waiter">Waiter</option>
                <option value="chef">Chef</option>
                <option value="helper">Helper</option>
                <option value="admin">Admin</option>
              </select>
              <input className="input" placeholder="PIN (4-8 digits)" value={newStaff.pin} onChange={(e) => setNewStaff((p) => ({ ...p, pin: e.target.value }))} required />
              <button type="submit" className="btn btn-primary">Add Staff</button>
            </form>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Role</th><th>Duty</th><th>Stations (Chefs)</th><th /></tr></thead>
                <tbody>
                  {staffList.map((member) => (
                    <tr key={member.id}>
                      <td><strong>{member.name}</strong></td>
                      <td><span className="tag">{member.role}</span></td>
                      <td>
                        <button type="button" className={`btn btn-sm ${member.on_duty ? 'btn-success' : 'btn-outline'}`} onClick={() => toggleDuty(member)}>
                          {member.on_duty ? t('staff.onDuty') : t('staff.offDuty')}
                        </button>
                      </td>
                      <td>
                        {member.role === 'chef' ? (
                          <div className="row-gap">
                            {stationsData.stations.map((st) => {
                              const assigned = (member.stations || []).includes(st.name);
                              return (
                                <button type="button" key={st.name} className={`btn btn-sm ${assigned ? 'btn-primary' : 'btn-outline'}`} onClick={() => toggleChefStation(member, st.name)}>
                                  {st.name}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm btn-outline" disabled={member.id === staff.id} onClick={() => removeStaff(member)}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card no-print">
            <div className="card-title"><h2>Menu editor</h2><span className="count">{menuItems.length}</span></div>
            <form onSubmit={addDish} className="inline-form">
              <input className="input" placeholder="Dish name" value={newDish.name} onChange={(e) => setNewDish((p) => ({ ...p, name: e.target.value }))} required />
              <input className="input" style={{ flex: '0 1 100px' }} type="number" step="0.01" placeholder="Price" value={newDish.price} onChange={(e) => setNewDish((p) => ({ ...p, price: e.target.value }))} required />
              <input className="input" placeholder="Category" value={newDish.category} onChange={(e) => setNewDish((p) => ({ ...p, category: e.target.value }))} />
              <select className="select" value={newDish.station} onChange={(e) => setNewDish((p) => ({ ...p, station: e.target.value }))}>
                {stationsData.stations.map((s) => (<option key={s.name} value={s.name}>{s.name}</option>))}
              </select>
              <input className="input" style={{ flex: '0 1 90px' }} type="number" placeholder="Stock" value={newDish.stock_quantity} onChange={(e) => setNewDish((p) => ({ ...p, stock_quantity: e.target.value }))} />
              <button type="submit" className="btn btn-primary">Add Dish</button>
            </form>
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>Dish</th><th>Category</th><th>Station</th><th>Price</th><th>Stock</th><th>Status</th></tr></thead>
                <tbody>
                  {menuItems.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.category}</td>
                      <td><span className="tag">{item.station}</span></td>
                      <td className="price">{t('currency')}{Number(item.price).toFixed(2)}</td>
                      <td>{item.stock_quantity}</td>
                      <td>
                        <button type="button" className={`btn btn-sm ${item.blocked ? 'btn-danger' : 'btn-success'}`} onClick={() => toggleDishBlocked(item)}>
                          {item.blocked ? 'Blocked' : 'Active'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card span-2 no-print">
            <div className="card-title"><h2>Kitchen stations</h2></div>
            <div className="row-gap" style={{ marginBottom: 14 }}>
              {stationsData.stations.map((st) => (<span key={st.name} className="chip">{st.label || st.name}</span>))}
            </div>
            <form onSubmit={addStation} className="inline-form" style={{ marginBottom: 0 }}>
              <input className="input" style={{ maxWidth: 220 }} placeholder="slug (e.g. dessert)" value={newStation.name} onChange={(e) => setNewStation((p) => ({ ...p, name: e.target.value }))} required />
              <input className="input" style={{ maxWidth: 260 }} placeholder="Display label" value={newStation.label} onChange={(e) => setNewStation((p) => ({ ...p, label: e.target.value }))} />
              <button type="submit" className="btn btn-primary">Add Station</button>
            </form>
          </div>
          <div className="card span-2">
            <div className="card-title">
              <h2>Tables &amp; printable QR codes</h2>
              <button type="button" className="btn btn-sm btn-outline no-print" onClick={() => window.print()}>Print QR sheet</button>
            </div>
            <form onSubmit={addTable} className="inline-form no-print">
              <input className="input" style={{ maxWidth: 260 }} placeholder="New table label (e.g. T15)" value={newTableLabel} onChange={(e) => setNewTableLabel(e.target.value)} required />
              <button type="submit" className="btn btn-primary">Add Table</button>
            </form>
            <div className="qr-grid compact">
              {tables.map((tbl) => (
                <div className="qr-card" key={tbl.id}>
                  <QRCodeSVG value={tbl.qr_link} size={110} />
                  <div className="tile-label">{tbl.label}</div>
                  <div className="muted" style={{ fontSize: '0.7rem', wordBreak: 'break-all', margin: '2px 0 8px' }}>{tbl.qr_link}</div>
                  <button type="button" className="btn btn-sm btn-outline no-print" onClick={() => removeTable(tbl)}>Remove</button>
                </div>
              ))}
            </div>
          </div>

        </div>
      )}
    </StaffShell>
  );
}
