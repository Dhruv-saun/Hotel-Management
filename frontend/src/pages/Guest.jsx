import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  apiFetch,
  createSocket,
  getGuestToken,
  saveGuestToken,
  clearGuestToken,
} from '../api.js';
import { t } from '../i18n/index.js';
import { Modal, RoleHeader, StatusBadge } from '../components/Shared.jsx';

export default function Guest() {
  const { label } = useParams();
  const tableLabel = String(label || 'T1').toUpperCase();

  const [tableInfo, setTableInfo] = useState(null);
  const [guestToken, setGuestToken] = useState(() => getGuestToken(tableLabel));
  const [guestState, setGuestState] = useState(null);
  const [menu, setMenu] = useState([]);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]);
  const [view, setView] = useState('menu'); // menu | orders | bill
  const [codeInput, setCodeInput] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemQty, setItemQty] = useState(1);
  const [itemNote, setItemNote] = useState('');
  const [showCart, setShowCart] = useState(false);
  const [editingLine, setEditingLine] = useState(null);
  const [editQty, setEditQty] = useState(1);
  const [editNote, setEditNote] = useState('');
  const [paymentMode, setPaymentMode] = useState('upi');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const loadMenu = useCallback(async () => {
    try {
      const data = await apiFetch('/api/menu');
      setMenu(data.items || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const loadTable = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/tables/${encodeURIComponent(tableLabel)}`);
      setTableInfo(data.table);
    } catch (err) {
      setError(err.message);
    }
  }, [tableLabel]);

  const loadGuestState = useCallback(async (tok) => {
    const activeToken = tok ?? guestToken;
    if (!activeToken) return;
    try {
      const data = await apiFetch('/api/guest/state', { token: activeToken });
      setGuestState(data);
    } catch (err) {
      if (err.status === 401 || err.status === 404) {
        clearGuestToken(tableLabel);
        setGuestToken(null);
        setGuestState(null);
      } else {
        setError(err.message);
      }
    }
  }, [guestToken, tableLabel]);

  useEffect(() => {
    loadTable();
    loadMenu();
    if (guestToken) loadGuestState(guestToken);
  }, [loadTable, loadMenu, loadGuestState, guestToken]);

  useEffect(() => {
    const socket = createSocket(guestToken);
    socket.on('connect', () => {
      setReconnecting(false);
      loadMenu();
      if (guestToken) loadGuestState(guestToken);
    });
    socket.on('disconnect', () => setReconnecting(true));
    socket.on('menu:updated', loadMenu);
    socket.on('order:updated', () => loadGuestState(guestToken));
    socket.on('order:rejected', (ord) => {
      setNotice(`Order #${ord.id} was rejected: ${ord.reject_reason || 'Dish unavailable'}`);
      loadGuestState(guestToken);
    });
    socket.on('call:updated', () => loadGuestState(guestToken));
    socket.on('bill:updated', () => loadGuestState(guestToken));
    socket.on('session:closed', () => {
      loadGuestState(guestToken);
      loadTable();
    });
    return () => socket.disconnect();
  }, [guestToken, loadMenu, loadGuestState, loadTable]);

  const categories = useMemo(() => {
    const set = new Set(menu.map((m) => m.category));
    return ['all', ...Array.from(set)];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menu, category, search]);

  const distinctCartStations = useMemo(() => {
    return new Set(cart.map((c) => c.item.station));
  }, [cart]);

  const cartTotal = useMemo(() => {
    return cart.reduce((sum, c) => sum + Number(c.item.price) * c.quantity, 0);
  }, [cart]);

  async function handleJoin(e) {
    e.preventDefault();
    setError('');
    try {
      const data = await apiFetch('/api/guest/join', {
        method: 'POST',
        body: { tableLabel, code: codeInput },
      });
      saveGuestToken(tableLabel, data.token);
      setGuestToken(data.token);
      setCodeInput('');
      setNotice(`Welcome to Table ${tableLabel}!`);
      await loadGuestState(data.token);
    } catch (err) {
      setError(err.message);
    }
  }

  function addToCart() {
    if (!selectedItem) return;
    setCart((prev) => [
      ...prev,
      {
        key: `${selectedItem.id}-${Date.now()}`,
        item: selectedItem,
        quantity: itemQty,
        special_note: itemNote.trim(),
      },
    ]);
    setSelectedItem(null);
    setItemQty(1);
    setItemNote('');
  }

  function removeCartItem(key) {
    setCart((prev) => prev.filter((c) => c.key !== key));
  }

  async function placeOrder() {
    if (!guestToken || cart.length === 0) return;
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/guest/orders', {
        method: 'POST',
        token: guestToken,
        body: {
          items: cart.map((c) => ({
            menu_item_id: c.item.id,
            quantity: c.quantity,
            special_note: c.special_note || undefined,
          })),
        },
      });
      setCart([]);
      setShowCart(false);
      setView('orders');
      setNotice(
        res.orders.length > 1
          ? `Placed ${res.orders.length} kitchen orders on your bill.`
          : `Order #${res.orders[0].id} sent to kitchen!`
      );
      await loadGuestState(guestToken);
      await loadMenu();
    } catch (err) {
      setError(err.message);
    }
  }

  async function cancelOrder(orderId) {
    setError('');
    try {
      await apiFetch(`/api/guest/orders/${orderId}/cancel`, {
        method: 'POST',
        token: guestToken,
      });
      setNotice(`Order #${orderId} cancelled.`);
      await loadGuestState(guestToken);
      await loadMenu();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveEditLine(e) {
    e.preventDefault();
    if (!editingLine) return;
    setError('');
    try {
      await apiFetch(`/api/guest/orders/${editingLine.orderId}/items/${editingLine.item.id}`, {
        method: 'PATCH',
        token: guestToken,
        body: { quantity: editQty, special_note: editNote },
      });
      setEditingLine(null);
      await loadGuestState(guestToken);
      await loadMenu();
    } catch (err) {
      setError(err.message);
    }
  }

  async function callWaiter() {
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/guest/call', { method: 'POST', token: guestToken });
      setNotice(t('guestFlow.waiterCalled'));
      await loadGuestState(guestToken);
    } catch (err) {
      setError(err.message);
    }
  }

  async function requestBill(mode) {
    setError('');
    try {
      await apiFetch('/api/guest/bill', {
        method: 'POST',
        token: guestToken,
        body: { payment_mode: mode },
      });
      await loadGuestState(guestToken);
    } catch (err) {
      setError(err.message);
    }
  }

  async function payUpi() {
    setError('');
    try {
      const res = await apiFetch('/api/guest/bill/pay', {
        method: 'POST',
        token: guestToken,
      });
      setNotice(res.autoClosed ? 'Payment complete! Table closed.' : t('guestFlow.paidWaiting'));
      await loadGuestState(guestToken);
    } catch (err) {
      setError(err.message);
    }
  }

  const sessionClosed = guestState?.session?.closed;
  const billPaid = guestState?.bill?.payment_status === 'paid';

  return (
    <div>
      <RoleHeader
        title={`Table ${tableLabel}`}
        subtitle={guestState?.session ? `Session #${guestState.session.id}` : t('guestFlow.menuTitle')}
      >
        {guestToken && !sessionClosed && (
          <button type="button" className="btn btn-header" onClick={callWaiter}>
            {t('guestFlow.callWaiter')}
          </button>
        )}
      </RoleHeader>

      <main className="container-narrow">
        {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        {sessionClosed && (
          <div className="card" style={{ textAlign: 'center', marginBottom: 14 }}>
            <h2 style={{ margin: '0 0 6px' }}>{t('guestFlow.thankYou')}</h2>
            <p className="muted" style={{ margin: '0 0 12px' }}>{t('guestFlow.sessionClosed')}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                clearGuestToken(tableLabel);
                setGuestToken(null);
                setGuestState(null);
                loadTable();
              }}
            >
              Start fresh
            </button>
          </div>
        )}

        {guestState?.latest_call && guestState.latest_call.status === 'accepted' && !sessionClosed && (
          <div className="alert alert-info">
            {t('guestFlow.waiterOnWay', { name: guestState.latest_call.accepted_by_name || 'Waiter' })}
          </div>
        )}

        {guestState?.paid_waiting_for_food && (
          <div className="alert alert-success">{t('guestFlow.paidWaiting')}</div>
        )}

        {/* Table Code Gate */}
        {!guestToken && (
          <div className="card" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: '0 0 4px', fontSize: '1.1rem' }}>{t('guestFlow.enterCodeTitle')}</h2>
            {tableInfo && !tableInfo.seated ? (
              <p className="muted" style={{ margin: 0 }}>{t('guestFlow.tableNotSeated')}</p>
            ) : (
              <form onSubmit={handleJoin}>
                <p className="muted" style={{ margin: '0 0 10px' }}>{t('guestFlow.enterCodeHint')}</p>
                <div className="row-gap">
                  <input
                    className="input"
                    style={{ flex: 1, letterSpacing: '0.18em', fontWeight: 700 }}
                    inputMode="numeric"
                    placeholder="4-digit code"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    required
                  />
                  <button type="submit" className="btn btn-primary">
                    {t('guestFlow.joinTable')}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Navigation Tabs when joined */}
        {guestToken && !sessionClosed && (
          <div className="tabs">
            <button type="button" className={`tab ${view === 'menu' ? 'active' : ''}`} onClick={() => setView('menu')}>
              {t('guestFlow.menuTitle')}
            </button>
            <button type="button" className={`tab ${view === 'orders' ? 'active' : ''}`} onClick={() => setView('orders')}>
              {t('guestFlow.ordersTitle')} ({guestState?.orders?.length || 0})
            </button>
            <button type="button" className={`tab ${view === 'bill' ? 'active' : ''}`} onClick={() => setView('bill')}>
              Bill ({t('currency')}{guestState?.running_total || '0.00'})
            </button>
          </div>
        )}

        {/* Menu View */}
        {(!guestToken || view === 'menu') && !sessionClosed && (
          <>
            <div className="field">
              <input
                className="input"
                placeholder={t('guestFlow.searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="tabs">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`tab ${category === cat ? 'active' : ''}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat === 'all' ? t('guestFlow.allCategories') : cat}
                </button>
              ))}
            </div>

            {filteredMenu.length === 0 ? (
              <div className="card"><p className="muted" style={{ margin: 0 }}>No available dishes match your filter.</p></div>
            ) : (
              filteredMenu.map((item) => (
                <div className="card menu-item" key={item.id}>
                  <div>
                    <h3>{item.name}</h3>
                    <div className="muted" style={{ marginBottom: 4 }}>{item.description}</div>
                    <div className="row-gap">
                      <span className="price">{t('currency')}{Number(item.price).toFixed(2)}</span>
                      <span className="badge badge-neutral">{item.station}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!guestToken || billPaid}
                    onClick={() => {
                      setSelectedItem(item);
                      setItemQty(1);
                      setItemNote('');
                    }}
                  >
                    {t('guestFlow.addToCart')}
                  </button>
                </div>
              ))
            )}
          </>
        )}

        {/* Orders View */}
        {guestToken && view === 'orders' && !sessionClosed && (
          <>
            {(!guestState?.orders || guestState.orders.length === 0) ? (
              <div className="card"><p className="muted" style={{ margin: 0 }}>You have not placed an order yet.</p></div>
            ) : (
              guestState.orders.map((order) => (
                <div className="card" key={order.id}>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <strong>Order #{order.id} ({order.station_group})</strong>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    {t('guestFlow.fixedQuote', { min: order.time_quote })}
                    {order.status !== 'queued' && order.status !== 'cancelled' && order.status !== 'rejected' && (
                      <span> · {t('guestFlow.locked')}</span>
                    )}
                  </div>
                  {order.is_late && (
                    <div className="alert alert-warn" style={{ padding: '6px 10px', fontSize: '0.84rem' }}>
                      {t('guestFlow.runningLate')}
                    </div>
                  )}
                  {order.status === 'rejected' && (
                    <div className="alert alert-error" style={{ padding: '6px 10px', fontSize: '0.84rem' }}>
                      <strong>{t('guestFlow.rejectedTitle')}:</strong> {order.reject_reason}
                    </div>
                  )}
                  <ul style={{ margin: '0 0 10px', paddingLeft: 18 }}>
                    {order.items.map((line) => (
                      <li key={line.id} style={{ marginBottom: 6 }}>
                        <div className="row">
                          <span>
                            {line.quantity}× {line.name} ({t('currency')}{Number(line.unit_price).toFixed(2)})
                            {line.special_note && <span className="muted"> — "{line.special_note}"</span>}
                          </span>
                          {order.status === 'queued' && !billPaid && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => {
                                setEditingLine({ orderId: order.id, item: line });
                                setEditQty(line.quantity);
                                setEditNote(line.special_note || '');
                              }}
                            >
                              {t('guestFlow.edit')}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {order.status === 'queued' && !billPaid && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => cancelOrder(order.id)}
                    >
                      {t('guestFlow.cancel')}
                    </button>
                  )}
                </div>
              ))
            )}
            {!billPaid && (
              <button
                type="button"
                className="btn btn-outline btn-block"
                style={{ marginTop: 12 }}
                onClick={() => setView('menu')}
              >
                + {t('guestFlow.addMoreItems')}
              </button>
            )}
          </>
        )}

        {/* Bill View */}
        {guestToken && view === 'bill' && !sessionClosed && (
          <div className="card">
            <h2 style={{ margin: '0 0 8px' }}>Your Bill</h2>
            <div className="row" style={{ marginBottom: 12 }}>
              <span className="muted">Total due</span>
              <strong style={{ fontSize: '1.35rem' }}>
                {t('currency')}{guestState?.bill ? Number(guestState.bill.total).toFixed(2) : guestState?.running_total}
              </strong>
            </div>
            <div className="alert alert-info" style={{ fontSize: '0.84rem' }}>
              {t('guestFlow.simulatedNotice')}
            </div>

            {!guestState?.bill ? (
              <>
                <div className="field">
                  <label htmlFor="pay-mode">{t('guestFlow.choosePayment')}</label>
                  <select
                    id="pay-mode"
                    className="select"
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                  >
                    <option value="upi">UPI (Pay online)</option>
                    <option value="cash">Cash (Pay at table)</option>
                    <option value="card">Card (Pay at table)</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => requestBill(paymentMode)}
                >
                  {t('guestFlow.requestBill')}
                </button>
              </>
            ) : guestState.bill.payment_status === 'paid' ? (
              <div className="alert alert-success">
                Paid via {guestState.bill.payment_mode.toUpperCase()}.
                {guestState.paid_waiting_for_food && ` ${t('guestFlow.paidWaiting')}`}
              </div>
            ) : guestState.bill.payment_mode === 'upi' ? (
              <button type="button" className="btn btn-success btn-block" onClick={payUpi}>
                {t('guestFlow.payUpi')}
              </button>
            ) : (
              <div className="alert alert-warn">
                {t('guestFlow.payAtTable', { mode: guestState.bill.payment_mode.toUpperCase() })}
              </div>
            )}
          </div>
        )}

        <div className="spacer-bottom" />
      </main>

      {/* Sticky Cart Bar */}
      {cart.length > 0 && guestToken && !sessionClosed && (
        <div className="sticky-cart-bar">
          <div>
            <strong>{cart.reduce((s, c) => s + c.quantity, 0)} item(s)</strong> · {t('currency')}{cartTotal.toFixed(2)}
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowCart(true)}>
            {t('guestFlow.viewCart')}
          </button>
        </div>
      )}

      {/* Item Detail Modal */}
      {selectedItem && (
        <Modal title={selectedItem.name} onClose={() => setSelectedItem(null)}>
          <p className="muted" style={{ marginTop: 0 }}>{selectedItem.description}</p>
          <div className="row" style={{ marginBottom: 12 }}>
            <span className="price">{t('currency')}{Number(selectedItem.price).toFixed(2)}</span>
            <span className="badge badge-neutral">{selectedItem.station}</span>
          </div>
          <div className="field">
            <label htmlFor="item-qty">Quantity</label>
            <input
              id="item-qty"
              type="number"
              min="1"
              max={selectedItem.stock_quantity}
              className="input"
              value={itemQty}
              onChange={(e) => setItemQty(Math.max(1, Number(e.target.value)))}
            />
          </div>
          <div className="field">
            <label htmlFor="item-note">Special note</label>
            <input
              id="item-note"
              className="input"
              placeholder={t('guestFlow.specialNotePlaceholder')}
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={addToCart}>
            Add to basket · {t('currency')}{(Number(selectedItem.price) * itemQty).toFixed(2)}
          </button>
        </Modal>
      )}

      {/* Cart Modal */}
      {showCart && (
        <Modal title={t('guestFlow.cartTitle')} onClose={() => setShowCart(false)}>
          {distinctCartStations.size > 1 && (
            <div className="alert alert-info">
              All items placed together go as 1 single order on your table&apos;s bill.
            </div>
          )}
          <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>
            {cart.map((c) => (
              <li key={c.key} style={{ marginBottom: 8 }}>
                <div className="row">
                  <div>
                    <strong>{c.quantity}× {c.item.name}</strong>
                    <div className="muted">
                      {c.item.station} · {t('currency')}{(Number(c.item.price) * c.quantity).toFixed(2)}
                      {c.special_note ? ` · "${c.special_note}"` : ''}
                    </div>
                  </div>
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => removeCartItem(c.key)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="row" style={{ marginBottom: 14 }}>
            <strong>Total</strong>
            <strong>{t('currency')}{cartTotal.toFixed(2)}</strong>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={placeOrder}>
            {t('guestFlow.placeOrder')}
          </button>
        </Modal>
      )}

      {/* Edit Order Line Modal */}
      {editingLine && (
        <Modal title={`Edit ${editingLine.item.name}`} onClose={() => setEditingLine(null)}>
          <form onSubmit={saveEditLine}>
            <div className="field">
              <label htmlFor="edit-qty">Quantity</label>
              <input
                id="edit-qty"
                type="number"
                min="1"
                className="input"
                value={editQty}
                onChange={(e) => setEditQty(Math.max(1, Number(e.target.value)))}
              />
            </div>
            <div className="field">
              <label htmlFor="edit-note">Special note</label>
              <input
                id="edit-note"
                className="input"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-block">Save changes</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
