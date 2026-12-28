import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch, createSocket, downloadFile } from '../api.js';
import { t } from '../i18n/index.js';
import { KpiStatCard } from '../components/KpiStatCard.jsx';
import { StaffSidebarLayout } from '../components/StaffSidebarLayout.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function AdminConsolePage({ token, staff, onLogout }) {
  const [nav, setNav] = useState('tables');
  const [tables, setTables] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [payments, setPayments] = useState([]);
  const [alerts, setAlerts] = useState({ empty_items: [], escalated_calls: [] });
  const [staffList, setStaffList] = useState([]);
  const [stationsData, setStationsData] = useState({ stations: [], assignments: [] });
  const [menuItems, setMenuItems] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Setup forms
  const [newTableLabel, setNewTableLabel] = useState('');
  const [qrBaseUrl, setQrBaseUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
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
      const list = data.tables || [];
      setTables(list);
      setSelectedTableId((prev) => prev || list[0]?.id || null);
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
    loadPayments();
    const socket = createSocket(token);
    socket.on('table:updated', loadTables);
    socket.on('call:escalated', loadAlerts);
    socket.on('call:open', loadAlerts);
    socket.on('call:accepted', loadAlerts);
    socket.on('empty_item:reported', loadAlerts);
    socket.on('stock:updated', loadSetup);
    return () => socket.disconnect();
  }, [token, loadTables, loadAlerts, loadPayments, loadSetup]);

  useEffect(() => {
    if (nav === 'payments') loadPayments();
    if (nav === 'alerts') loadAlerts();
    if (nav === 'setup') loadSetup();
  }, [nav, loadPayments, loadAlerts, loadSetup]);

  async function closeTableSession(sessionId) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/admin/sessions/${sessionId}/close`, { method: 'POST', token });
      setNotice('Table closed and returned to free.');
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
      await loadPayments();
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

  // KPI calculations
  const freeTables = tables.filter((x) => !x.open_session).length;
  const occupiedTables = tables.length - freeTables;
  const awaitingPayment = tables.filter((x) => x.bill && x.bill.payment_status === 'pending');
  const openBillsTotal = tables.reduce((s, x) => s + Number(x.running_total || 0), 0);
  const openAlertCount =
    (alerts.escalated_calls?.length || 0) +
    (alerts.empty_items?.filter((e) => !e.acknowledged).length || 0);

  const selectedTable = tables.find((x) => x.id === selectedTableId) || tables[0] || null;

  // Payments metrics
  const collectedTotal = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const upiTotal = payments.filter((p) => p.mode === 'upi').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cashTotal = payments.filter((p) => p.mode === 'cash').reduce((s, p) => s + Number(p.amount || 0), 0);
  const cardTotal = payments.filter((p) => p.mode === 'card').reduce((s, p) => s + Number(p.amount || 0), 0);
  const modeDenom = Math.max(1, collectedTotal);

  // Per-staff cash collection tally for end-of-shift handover
  const cashByStaff = Object.values(
    payments
      .filter((p) => p.mode === 'cash')
      .reduce((acc, p) => {
        const key = p.collected_by_name || 'Unknown staff';
        if (!acc[key]) acc[key] = { name: key, role: p.collected_by_role || '', total: 0, count: 0 };
        acc[key].total += Number(p.amount || 0);
        acc[key].count += 1;
        return acc;
      }, {})
  ).sort((a, b) => b.total - a.total);

  const navItems = [
    { id: 'tables', icon: '⊞', label: t('adminFlow.tablesTab'), shortLabel: 'Tables' },
    { id: 'setup', icon: '⚙️', label: t('adminFlow.setupTab'), shortLabel: 'Setup' },
    { id: 'payments', icon: '💳', label: t('adminFlow.paymentsTab'), shortLabel: 'Payments' },
    { id: 'alerts', icon: '⚠️', label: t('adminFlow.alertsTab'), shortLabel: 'Alerts', badge: openAlertCount },
  ];

  return (
    <StaffSidebarLayout
      title={t('adminFlow.title')}
      subtitle={`${staff.name} · restaurant overview`}
      staff={staff}
      token={token}
      onLogout={onLogout}
      navItems={navItems}
      activeNav={nav}
      onSelectNav={setNav}
      headerRight={
        <>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => handleExport('csv')}>
            ↓ {t('adminFlow.exportCsv')}
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => handleExport('xlsx')}>
            ↓ {t('adminFlow.exportXlsx')}
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {/* Tables Dashboard */}
      {nav === 'tables' && (
        <>
          <div className="kpi-grid">
            <KpiStatCard icon="✓" tone="green" value={freeTables} label="Free tables" />
            <KpiStatCard icon="👥" tone="blue" value={occupiedTables} label="Occupied" />
            <KpiStatCard icon="💳" tone="amber" value={awaitingPayment.length} label="Awaiting payment" />
            <KpiStatCard icon="🔔" tone="red" value={alerts.escalated_calls?.length || 0} label="Escalated calls" />
            <KpiStatCard icon="🧾" tone="purple" value={`${t('currency')}${Math.round(openBillsTotal)}`} label="Open bills total" />
          </div>

          <div className="admin-floor-split">
            <section className="card">
              <div className="row" style={{ marginBottom: 12 }}>
                <strong>Floor</strong>
                <span className="muted">Tap a table for orders, bill &amp; actions</span>
              </div>
              <div className="grid-tables">
                {tables.map((tbl) => (
                  <button
                    type="button"
                    key={tbl.id}
                    className={`table-tile status-${tbl.dashboard_status} ${tbl.has_escalated_call ? 'escalated' : ''} ${selectedTable?.id === tbl.id ? 'selected' : ''}`}
                    onClick={() => setSelectedTableId(tbl.id)}
                  >
                    <div className="row" style={{ width: '100%' }}>
                      <strong className="display-font" style={{ fontSize: '1.12rem' }}>{tbl.label}</strong>
                      <StatusBadge status={tbl.dashboard_status} />
                    </div>
                    {tbl.has_escalated_call && <StatusBadge status="escalated" label="Escalated call" />}
                    {tbl.open_session ? (
                      <>
                        <div className="row">
                          <span className="muted">Code</span>
                          <span className="code-display">{tbl.open_session.code}</span>
                        </div>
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
            </section>

            {selectedTable && (
              <aside className="table-detail-panel">
                <div className="table-detail-header">
                  <h2>Table {selectedTable.label}</h2>
                  <StatusBadge status={selectedTable.dashboard_status} />
                </div>
                <div className="table-detail-body">
                  {!selectedTable.open_session ? (
                    <div className="empty-dashed">This table is currently free.</div>
                  ) : (
                    <>
                      <div className="row" style={{ marginBottom: 14 }}>
                        <span className="muted">Table code</span>
                        <span className="code-display">{selectedTable.open_session.code}</span>
                      </div>

                      <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 8 }}>Orders</div>
                      {selectedTable.orders.length === 0 ? (
                        <p className="muted">No orders yet.</p>
                      ) : (
                        <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
                          {selectedTable.orders.map((o) => (
                            <div key={o.id} style={{ background: 'var(--surface-warm)', padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}>
                              <div className="row" style={{ marginBottom: 4 }}>
                                <span style={{ fontSize: '0.84rem' }}>
                                  <strong>#{o.id}</strong> {o.station_group} · {o.chef_name}
                                </span>
                                {o.status === 'queued' && (
                                  <button type="button" className="btn btn-sm btn-danger" onClick={() => voidOrder(o.id)}>
                                    Void
                                  </button>
                                )}
                              </div>
                              <StatusBadge status={o.status} />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="row" style={{ padding: '10px 0', borderTop: '1px solid var(--border)', marginBottom: 12 }}>
                        <span className="muted">Bill total</span>
                        <strong className="display-font" style={{ fontSize: '1.3rem' }}>
                          {t('currency')}{selectedTable.running_total}
                        </strong>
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
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      {/* Payments History */}
      {nav === 'payments' && (
        <>
          <div className="kpi-grid">
            <KpiStatCard icon="💵" tone="green" value={`${t('currency')}${Math.round(collectedTotal)}`} label="Collected" />
            <KpiStatCard icon="🧾" tone="blue" value={payments.length} label="Payments" />
            <KpiStatCard icon="📱" tone="purple" value={payments.filter((p) => p.mode === 'upi').length} label="UPI" />
            <KpiStatCard icon="👤" tone="amber" value={payments.filter((p) => p.mode !== 'upi').length} label="Cash / card" />
          </div>

          <div className="payments-split">
            <div className="card data-table-wrap">
              {payments.length === 0 ? (
                <div className="empty-dashed">{t('adminFlow.noPayments')}</div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr><th>ID</th><th>Table</th><th>Amount</th><th>Mode</th><th>Collected By</th><th>Reference</th><th>Paid At</th></tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>#{p.id}</td>
                        <td><strong>{p.table_label}</strong></td>
                        <td className="price">{t('currency')}{Number(p.amount).toFixed(2)}</td>
                        <td><StatusBadge status="neutral" label={p.mode.toUpperCase()} /></td>
                        <td>
                          {p.mode === 'upi' ? (
                            <span className="muted">Online (Direct)</span>
                          ) : p.collected_by_name ? (
                            <>
                              <strong>{p.collected_by_name}</strong>
                              {p.collected_by_role && <div className="muted" style={{ fontSize: '0.72rem' }}>{p.collected_by_role}</div>}
                            </>
                          ) : (
                            <span className="muted">Not recorded</span>
                          )}
                        </td>
                        <td className="muted">{p.reference} {p.simulated ? '(simulated)' : ''}</td>
                        <td className="muted">{new Date(p.paid_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ display: 'grid', gap: 14 }}>
              <div className="card">
                <strong style={{ display: 'block', marginBottom: 12 }}>By payment mode</strong>
                {[
                  ['UPI', upiTotal],
                  ['CASH', cashTotal],
                  ['CARD', cardTotal],
                ].map(([label, val]) => (
                  <div key={label} className="row" style={{ marginBottom: 10 }}>
                    <span style={{ width: 46, fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>{label}</span>
                    <div className="mode-bar-track">
                      <div className="mode-bar-fill" style={{ width: `${Math.round((val / modeDenom) * 100)}%` }} />
                    </div>
                    <strong style={{ fontSize: '0.84rem', minWidth: 52, textAlign: 'right' }}>{t('currency')}{Math.round(val)}</strong>
                  </div>
                ))}
              </div>
              <div className="card">
                <div className="row" style={{ marginBottom: 10 }}>
                  <strong>Cash held by staff</strong>
                  <span className="sidebar-badge" style={{ background: 'var(--primary)' }}>{cashByStaff.length}</span>
                </div>
                {cashByStaff.length === 0 ? (
                  <div className="muted">No cash payments collected yet.</div>
                ) : (
                  cashByStaff.map((s) => (
                    <div key={s.name} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                      <span>
                        <strong>{s.name}</strong>
                        <span className="muted"> · {s.count} {s.count === 1 ? 'bill' : 'bills'}</span>
                      </span>
                      <span className="price">{t('currency')}{s.total.toFixed(2)}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="card">
                <div className="row" style={{ marginBottom: 10 }}>
                  <strong>Still to collect</strong>
                  <span className="sidebar-badge" style={{ background: 'var(--forest)' }}>{awaitingPayment.length}</span>
                </div>
                {awaitingPayment.length === 0 ? (
                  <div className="muted">All requested bills are settled.</div>
                ) : (
                  awaitingPayment.map((tbl) => (
                    <div key={tbl.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                      <span><strong>{tbl.label}</strong> <span className="muted">{tbl.bill.payment_mode.toUpperCase()}</span></span>
                      <span className="price">{t('currency')}{tbl.running_total}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Kitchen Alerts */}
      {nav === 'alerts' && (
        <>
          <div className="card">
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Escalated Waiter Calls (&gt;60s)</h2>
            {alerts.escalated_calls?.length === 0 ? (
              <div className="empty-dashed">No escalated waiter calls.</div>
            ) : (
              alerts.escalated_calls.map((c) => (
                <div className="alert alert-error" key={c.id}>
                  Table {c.table_label} call #{c.id} has not been accepted since {new Date(c.created_at).toLocaleTimeString()}.
                </div>
              ))
            )}
          </div>
          <div className="card">
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Empty-Items Reports</h2>
            {alerts.empty_items?.length === 0 ? (
              <div className="empty-dashed">{t('adminFlow.noAlerts')}</div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr><th>Dish</th><th>Reported by</th><th>Note</th><th>Time</th><th>Action</th></tr>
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
      {nav === 'setup' && (
        <>
          <div className="card">
            <div className="row" style={{ marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Tables &amp; Printable QR Codes</h2>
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
              <input
                className="input"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="QR base URL (defaults to current server)"
                value={qrBaseUrl}
                onChange={(e) => setQrBaseUrl(e.target.value)}
                title="Every QR code points to <QR base URL>/t/<TableLabel>"
              />
            </form>
            <div className="qr-grid">
              {tables.map((tbl) => {
                const cleanBase = (qrBaseUrl || window.location.origin).replace(/\/$/, '');
                const liveQrUrl = `${cleanBase}/t/${tbl.label}`;
                return (
                  <div className="qr-card" key={tbl.id}>
                    <QRCodeSVG value={liveQrUrl} size={128} />
                    <div style={{ fontWeight: 700, marginTop: 6 }}>{tbl.label}</div>
                    <div className="muted" style={{ fontSize: '0.7rem', wordBreak: 'break-all', marginBottom: 8 }}>
                      {liveQrUrl}
                    </div>
                    <button type="button" className="btn btn-sm btn-danger no-print" onClick={() => removeTable(tbl)}>
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card no-print">
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Staff &amp; On-Duty Status</h2>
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
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Kitchen Stations</h2>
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
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Menu Editor</h2>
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
    </StaffSidebarLayout>
  );
}
