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

const CATEGORY_ICONS = {
  breads: '🫓',
  starters: '🍢',
  mains: '🍛',
  drinks: '🥤',
  desserts: '🍮',
};

const DISH_IMAGES = {
  'Paneer Tikka': '/dishes/paneer-tikka.jpg',
  'Chicken Tandoori (Half)': '/dishes/chicken-tandoori.jpg',
  'Garlic Naan': '/dishes/garlic-naan.jpg',
  'Butter Roti': '/dishes/butter-roti.jpg',
  'Veg Seekh Kebab': '/dishes/veg-seekh-kebab.jpg',
  'Grilled Chicken Skewers': '/dishes/grilled-chicken-skewers.jpg',
  'Dal Makhani': '/dishes/dal-makhani.jpg',
  'Paneer Butter Masala': '/dishes/paneer-butter-masala.jpg',
  'Veg Biryani': '/dishes/veg-biryani.jpg',
  'Chicken Curry': '/dishes/chicken-curry.jpg',
  'Jeera Rice': '/dishes/jeera-rice.jpg',
  'Masala Chai': '/dishes/masala-chai.jpg',
  'Fresh Lime Soda': '/dishes/fresh-lime-soda.jpg',
  'Gulab Jamun': '/dishes/gulab-jamun.jpg',
};

function DishCardMedia({ item }) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = item.image_url || DISH_IMAGES[item.name];
  return (
    <div className={`menu-card-media dish-thumb-${item.category}`}>
      {src && !imgFailed ? (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="media-fallback-emoji" aria-hidden="true">
          {CATEGORY_ICONS[item.category] || '🍽️'}
        </span>
      )}
      <span className="menu-card-station">{item.station}</span>
    </div>
  );
}

const ORDER_STEPS = ['queued', 'cooking', 'ready', 'served'];
const STEP_LABELS = { queued: 'Queued', cooking: 'Cooking', ready: 'Ready', served: 'Delivered' };

function OrderStepper({ status }) {
  const idx = ORDER_STEPS.indexOf(status);
  if (idx === -1) return null;
  return (
    <div className="order-stepper" aria-label={`Order progress: ${status}`}>
      {ORDER_STEPS.map((st, i) => (
        <div key={st} className={`order-step ${i < idx ? 'done' : i === idx ? 'active' : ''}`}>
          <div className="order-step-bar" />
          <span>{STEP_LABELS[st]}</span>
        </div>
      ))}
    </div>
  );
}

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
  const [itemQty, setItemQty] = useState('1');
  const [itemNote, setItemNote] = useState('');
  const [showCart, setShowCart] = useState(false);
  const [editingLine, setEditingLine] = useState(null);
  const [editQty, setEditQty] = useState('1');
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
    socket.on('table:status_changed', loadTable);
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

  function parseQty(raw, maxStock) {
    const n = parseInt(String(raw), 10);
    if (Number.isNaN(n) || n < 1) return 1;
    if (maxStock && n > maxStock) return maxStock;
    return n;
  }

  function addToCart() {
    if (!selectedItem) return;
    const qty = parseQty(itemQty, selectedItem.stock_quantity);
    setCart((prev) => [
      ...prev,
      {
        key: `${selectedItem.id}-${Date.now()}`,
        item: selectedItem,
        quantity: qty,
        special_note: itemNote.trim(),
      },
    ]);
    setSelectedItem(null);
    setItemQty('1');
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
      const qty = parseQty(editQty);
      await apiFetch(`/api/guest/orders/${editingLine.orderId}/items/${editingLine.item.id}`, {
        method: 'PATCH',
        token: guestToken,
        body: { quantity: qty, special_note: editNote },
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
        tableBadge={tableLabel}
        subtitle={guestState?.session ? `Session #${guestState.session.id}` : 'Guest menu'}
      >
        {guestToken && !sessionClosed && (
          <button type="button" className="btn btn-header" onClick={callWaiter}>
            🛎️ {t('guestFlow.callWaiter')}
          </button>
        )}
      </RoleHeader>

      <main className={!guestToken || view === 'menu' ? 'guest-menu-container' : 'container-narrow'}>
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
              <div className="row" style={{ gap: 10 }}>
                <p className="muted" style={{ margin: 0, flex: 1 }}>{t('guestFlow.tableNotSeated')}</p>
                <button type="button" className="btn btn-sm btn-outline" onClick={loadTable}>
                  Refresh
                </button>
              </div>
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
            <div className="hero-banner" style={{ padding: '20px 22px', marginBottom: 14 }}>
              <h2 style={{ fontSize: '1.55rem', marginBottom: 6 }}>What are you craving?</h2>
              <p style={{ marginBottom: 12 }}>
                Everything you add goes on one bill for table {tableLabel}. Orders can be edited until the chef starts cooking.
              </p>
              <div className="hero-pills">
                <span className="hero-pill">{menu.length} dishes</span>
                {guestState?.orders?.length > 0 && (
                  <span className="hero-pill">{guestState.orders.length} in kitchen</span>
                )}
              </div>
            </div>
            <div className="field">
              <input
                className="input"
                placeholder={`🔍 ${t('guestFlow.searchPlaceholder')}`}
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
                  {cat === 'all' ? t('guestFlow.allCategories') : `${CATEGORY_ICONS[cat] || '🍽️'} ${cat}`}
                </button>
              ))}
            </div>

            {filteredMenu.length === 0 ? (
              <div className="card"><p className="muted" style={{ margin: 0 }}>No available dishes match your filter.</p></div>
            ) : (
              <div className="menu-grid">
                {filteredMenu.map((item) => (
                  <article className="menu-card" key={item.id}>
                    <DishCardMedia item={item} />
                    <div className="menu-card-body">
                      <h3>{item.name}</h3>
                      <div className="menu-card-desc">{item.description}</div>
                      <div className="menu-card-footer">
                        <span className="price">{t('currency')}{Number(item.price).toFixed(2)}</span>
                        <button
                          type="button"
                          className="btn btn-primary dish-add-btn"
                          aria-label={t('guestFlow.addToCart')}
                          disabled={!guestToken || billPaid}
                          onClick={() => {
                            setSelectedItem(item);
                            setItemQty('1');
                            setItemNote('');
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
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
                  <div className="row" style={{ marginBottom: 4 }}>
                    <strong>Order #{order.id} <span className="muted">({order.station_group})</span></strong>
                    <StatusBadge status={order.status} />
                  </div>
                  <OrderStepper status={order.status} />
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
                                setEditQty(String(line.quantity));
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
            <div className="qty-stepper">
              <button
                type="button"
                className="btn btn-outline btn-qty"
                onClick={() => setItemQty(String(Math.max(1, parseQty(itemQty, selectedItem.stock_quantity) - 1)))}
              >
                −
              </button>
              <input
                id="item-qty"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="input qty-input"
                value={itemQty}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, '');
                  setItemQty(digits);
                }}
                onBlur={() => setItemQty(String(parseQty(itemQty, selectedItem.stock_quantity)))}
              />
              <button
                type="button"
                className="btn btn-outline btn-qty"
                onClick={() => setItemQty(String(Math.min(selectedItem.stock_quantity || 99, parseQty(itemQty, selectedItem.stock_quantity) + 1)))}
              >
                +
              </button>
              <span className="muted" style={{ marginLeft: 4 }}>Max {selectedItem.stock_quantity}</span>
            </div>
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
            Add to basket · {t('currency')}{(Number(selectedItem.price) * parseQty(itemQty, selectedItem.stock_quantity)).toFixed(2)}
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
              <div className="qty-stepper">
                <button
                  type="button"
                  className="btn btn-outline btn-qty"
                  onClick={() => setEditQty(String(Math.max(1, parseQty(editQty) - 1)))}
                >
                  −
                </button>
                <input
                  id="edit-qty"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  className="input qty-input"
                  value={editQty}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setEditQty(e.target.value.replace(/[^0-9]/g, ''))}
                  onBlur={() => setEditQty(String(parseQty(editQty)))}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-qty"
                  onClick={() => setEditQty(String(parseQty(editQty) + 1))}
                >
                  +
                </button>
              </div>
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
