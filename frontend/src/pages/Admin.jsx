import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, createSocket, downloadFile } from '../api.js';
import { t } from '../i18n/index.js';
import { Modal, RoleHeader, StatusBadge } from '../components/Shared.jsx';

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

  return (
    <div>
      <RoleHeader
        title={t('adminFlow.title')}
        subtitle={staff.name}
        staff={staff}
        token={token}
        onLogout={onLogout}
      >
        <button type="button" className="btn btn-header" onClick={() => handleExport('csv')}>
          {t('adminFlow.exportCsv')}
        </button>
        <button type="button" className="btn btn-header" onClick={() => handleExport('xlsx')}>
          {t('adminFlow.exportXlsx')}
        </button>
      </RoleHeader>

      <main className="container">
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <div className="tabs no-print">
          <button type="button" className={`tab ${tab === 'tables' ? 'active' : ''}`} onClick={() => setTab('tables')}>
            {t('adminFlow.tablesTab')}
          </button>
          <button type="button" className={`tab ${tab === 'setup' ? 'active' : ''}`} onClick={() => setTab('setup')}>
            {t('adminFlow.setupTab')}
          </button>
          <button type="button" className={`tab ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>
            {t('adminFlow.paymentsTab')}
          </button>
          <button type="button" className={`tab ${tab === 'alerts' ? 'active' : ''}`} onClick={() => setTab('alerts')}>
            {t('adminFlow.alertsTab')} ({openAlertCount})
          </button>
        </div>

        {/* Tables Dashboard */}
        {tab === 'tables' && (
          <div className="grid-tables">
            {tables.map((tbl) => (
              <button
                type="button"
                key={tbl.id}
                className={`table-tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''}`}
                onClick={() => setSelectedTable(tbl)}
              >
                <div className="row" style={{ width: '100%' }}>
                  <strong>{tbl.label}</strong>
                  <StatusBadge status={tbl.dashboard_status} />
                </div>
                {tbl.has_escalated_call && (
                  <StatusBadge status="escalated" label="Escalated call" />
                )}
                {tbl.open_session ? (
                  <>
                    <div className="muted">Code: {tbl.open_session.code}</div>
                    <div className="price">{t('currency')}{tbl.running_total}</div>
                    {tbl.bill && (
                      <div className="muted">
                        {tbl.bill.payment_mode.toUpperCase()} · {tbl.bill.payment_status}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="muted">Available</div>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Payments History */}
        {tab === 'payments' && (
          <div className="card data-table-wrap">
            {payments.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>{t('adminFlow.noPayments')}</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Table</th>
                    <th>Amount</th>
                    <th>Mode</th>
                    <th>Reference</th>
                    <th>Paid At</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td>#{p.id}</td>
                      <td>{p.table_label}</td>
                      <td className="price">{t('currency')}{Number(p.amount).toFixed(2)}</td>
                      <td>{p.mode.toUpperCase()}</td>
                      <td className="muted">{p.reference} {p.simulated ? '(simulated)' : ''}</td>
                      <td>{new Date(p.paid_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Kitchen Alerts */}
        {tab === 'alerts' && (
          <>
            <div className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Escalated Waiter Calls (&gt;60s)</h2>
              {alerts.escalated_calls?.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No escalated waiter calls.</p>
              ) : (
                alerts.escalated_calls.map((c) => (
                  <div className="alert alert-error" key={c.id}>
                    Table {c.table_label} call #{c.id} has not been accepted since {new Date(c.created_at).toLocaleTimeString()}.
                  </div>
                ))
              )}
            </div>
            <div className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Empty-Items Reports</h2>
              {alerts.empty_items?.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>{t('adminFlow.noAlerts')}</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Dish</th>
                      <th>Reported by</th>
                      <th>Note</th>
                      <th>Time</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.empty_items.map((r) => (
                      <tr key={r.id}>
                        <td><strong>{r.menu_item_name}</strong></td>
                        <td>{r.reported_by_name}</td>
                        <td className="muted">{r.note}</td>
                        <td>{new Date(r.reported_at).toLocaleString()}</td>
                        <td>
                          {r.acknowledged ? (
                            <StatusBadge status="free" label="Ack" />
                          ) : (
                            <button type="button" className="btn btn-sm btn-primary" onClick={() => ackAlert(r.id)}>
                              {t('adminFlow.acknowledge')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}

        {/* Setup Tab */}
        {tab === 'setup' && (
          <>
            <div className="card">
              <div className="row" style={{ marginBottom: 10 }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Tables & Printable QR Codes</h2>
                <button type="button" className="btn btn-sm btn-outline no-print" onClick={() => window.print()}>
                  Print QR Sheet
                </button>
              </div>
              <form onSubmit={addTable} className="row-gap no-print" style={{ marginBottom: 14 }}>
                <input
                  className="input"
                  style={{ maxWidth: 200 }}
                  placeholder="New table label (e.g. T15)"
                  value={newTableLabel}
                  onChange={(e) => setNewTableLabel(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-primary">Add Table</button>
              </form>
              <div className="qr-grid">
                {tables.map((tbl) => (
                  <div className="qr-card" key={tbl.id}>
                    <QRCodeSVG value={tbl.qr_link} size={110} />
                    <div style={{ fontWeight: 700, marginTop: 6 }}>{tbl.label}</div>
                    <div className="muted" style={{ fontSize: '0.72rem', wordBreak: 'break-all', marginBottom: 8 }}>
                      {tbl.qr_link}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger no-print"
                      onClick={() => removeTable(tbl)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="card no-print">
              <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Staff & On-Duty Status</h2>
              <form onSubmit={addStaff} className="row-gap" style={{ marginBottom: 14 }}>
                <input
                  className="input"
                  style={{ maxWidth: 200 }}
                  placeholder="Staff name"
                  value={newStaff.name}
                  onChange={(e) => setNewStaff((p) => ({ ...p, name: e.target.value }))}
                  required
                />
                <select
                  className="select"
                  style={{ maxWidth: 140 }}
                  value={newStaff.role}
                  onChange={(e) => setNewStaff((p) => ({ ...p, role: e.target.value }))}
                >
                  <option value="waiter">Waiter</option>
                  <option value="chef">Chef</option>
                  <option value="helper">Helper</option>
                  <option value="admin">Admin</option>
                </select>
                <input
                  className="input"
                  style={{ maxWidth: 140 }}
                  placeholder="PIN (4-8 digits)"
                  value={newStaff.pin}
                  onChange={(e) => setNewStaff((p) => ({ ...p, pin: e.target.value }))}
                  required
                />
                <button type="submit" className="btn btn-primary">Add Staff</button>
              </form>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Name</th><th>Role</th><th>Duty</th><th>Stations (Chefs)</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {staffList.map((member) => (
                      <tr key={member.id}>
                        <td><strong>{member.name}</strong></td>
                        <td>{member.role}</td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-sm ${member.on_duty ? 'btn-success' : 'btn-outline'}`}
                            onClick={() => toggleDuty(member)}
                          >
                            {member.on_duty ? t('staff.onDuty') : t('staff.offDuty')}
                          </button>
                        </td>
                        <td>
                          {member.role === 'chef' ? (
                            <div className="row-gap">
                              {stationsData.stations.map((st) => {
                                const assigned = (member.stations || []).includes(st.name);
                                return (
                                  <button
                                    type="button"
                                    key={st.name}
                                    className={`btn btn-sm ${assigned ? 'btn-primary' : 'btn-outline'}`}
                                    onClick={() => toggleChefStation(member, st.name)}
                                  >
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
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={member.id === staff.id}
                            onClick={() => removeStaff(member)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card no-print">
              <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Kitchen Stations</h2>
              <form onSubmit={addStation} className="row-gap">
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  placeholder="slug (e.g. dessert)"
                  value={newStation.name}
                  onChange={(e) => setNewStation((p) => ({ ...p, name: e.target.value }))}
                  required
                />
                <input
                  className="input"
                  style={{ maxWidth: 200 }}
                  placeholder="Display label"
                  value={newStation.label}
                  onChange={(e) => setNewStation((p) => ({ ...p, label: e.target.value }))}
                />
                <button type="submit" className="btn btn-primary">Add Station</button>
              </form>
            </div>

            <div className="card no-print">
              <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Menu Editor</h2>
              <form onSubmit={addDish} className="row-gap" style={{ marginBottom: 14 }}>
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  placeholder="Dish name"
                  value={newDish.name}
                  onChange={(e) => setNewDish((p) => ({ ...p, name: e.target.value }))}
                  required
                />
                <input
                  className="input"
                  style={{ maxWidth: 110 }}
                  type="number"
                  step="0.01"
                  placeholder="Price"
                  value={newDish.price}
                  onChange={(e) => setNewDish((p) => ({ ...p, price: e.target.value }))}
                  required
                />
                <input
                  className="input"
                  style={{ maxWidth: 130 }}
                  placeholder="Category"
                  value={newDish.category}
                  onChange={(e) => setNewDish((p) => ({ ...p, category: e.target.value }))}
                />
                <select
                  className="select"
                  style={{ maxWidth: 130 }}
                  value={newDish.station}
                  onChange={(e) => setNewDish((p) => ({ ...p, station: e.target.value }))}
                >
                  {stationsData.stations.map((s) => (
                    <option key={s.name} value={s.name}>{s.name}</option>
                  ))}
                </select>
                <input
                  className="input"
                  style={{ maxWidth: 90 }}
                  type="number"
                  placeholder="Stock"
                  value={newDish.stock_quantity}
                  onChange={(e) => setNewDish((p) => ({ ...p, stock_quantity: e.target.value }))}
                />
                <button type="submit" className="btn btn-primary">Add Dish</button>
              </form>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Dish</th><th>Category</th><th>Station</th><th>Price</th><th>Stock</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {menuItems.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.name}</strong></td>
                        <td>{item.category}</td>
                        <td>{item.station}</td>
                        <td>{t('currency')}{Number(item.price).toFixed(2)}</td>
                        <td>{item.stock_quantity}</td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-sm ${item.blocked ? 'btn-danger' : 'btn-success'}`}
                            onClick={() => toggleDishBlocked(item)}
                          >
                            {item.blocked ? 'Blocked' : 'Active'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Table Detail Modal */}
        {selectedTable && (
          <Modal
            title={`Table ${selectedTable.label}`}
            onClose={() => setSelectedTable(null)}
            large
          >
            <div className="row" style={{ marginBottom: 10 }}>
              <StatusBadge status={selectedTable.dashboard_status} />
              {selectedTable.open_session && (
                <span>Code: <strong>{selectedTable.open_session.code}</strong></span>
              )}
            </div>
            {!selectedTable.open_session ? (
              <p className="muted">This table is currently free.</p>
            ) : (
              <>
                <h3 style={{ margin: '10px 0 6px', fontSize: '0.95rem' }}>Orders</h3>
                {selectedTable.orders.length === 0 ? (
                  <p className="muted">No orders yet.</p>
                ) : (
                  <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>
                    {selectedTable.orders.map((o) => (
                      <li key={o.id} style={{ marginBottom: 6 }}>
                        <div className="row">
                          <span>
                            <strong>#{o.id} ({o.station_group})</strong> — <StatusBadge status={o.status} /> · {o.chef_name}
                          </span>
                          {o.status === 'queued' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => voidOrder(o.id)}
                            >
                              Void
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="row" style={{ marginBottom: 12 }}>
                  <span>Bill total</span>
                  <strong>{t('currency')}{selectedTable.running_total}</strong>
                </div>
                {selectedTable.bill && selectedTable.bill.payment_status === 'pending' && selectedTable.bill.payment_mode !== 'upi' && (
                  <button
                    type="button"
                    className="btn btn-success btn-block"
                    style={{ marginBottom: 8 }}
                    onClick={() => collectPayment(selectedTable.open_session.id, selectedTable.bill.payment_mode)}
                  >
                    Mark {selectedTable.bill.payment_mode.toUpperCase()} collected
                  </button>
                )}
                {selectedTable.can_admin_close ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => closeTableSession(selectedTable.open_session.id)}
                  >
                    {t('adminFlow.closeTable')}
                  </button>
                ) : (
                  <div className="alert alert-warn" style={{ marginBottom: 0 }}>
                    {selectedTable.close_blocked_reason}
                  </div>
                )}
              </>
            )}
          </Modal>
        )}
      </main>
    </div>
  );
}
