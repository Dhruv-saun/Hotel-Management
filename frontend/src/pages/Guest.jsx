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
import { Link } from 'react-router-dom';
import { Modal, StatusBadge, Icon } from '../components/Shared.jsx';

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
  const joined = Boolean(guestToken) && !sessionClosed;
  const cartCount = cart.reduce((n, c) => n + c.quantity, 0);
  const orders = guestState?.orders || [];
  const STEPS = ['queued', 'cooking', 'ready', 'delivered'];
  const stepIndex = (st) => (st === 'served' ? 3 : STEPS.indexOf(st));
  const billable = orders.filter((o) => !['cancelled', 'rejected', 'voided'].includes(o.status));
  const EMOJI = { starters: '🍢', mains: '🍛', breads: '🫓', drinks: '🥤', desserts: '🍮' };
  const artClass = (c) => (EMOJI[c] ? `art-${c}` : 'art-default');
  const activeOrders = orders.filter((o) => ['queued', 'cooking', 'ready'].includes(o.status)).length;

  const cartPanel = (
    <>
      <div className="basket-body">
        {cart.length === 0 ? (
          <div className="empty"><Icon name="bag" />Your basket is empty. Tap + on a dish to add it.</div>
        ) : (
          cart.map((c) => (
            <div className="basket-line" key={c.key}>
              <div className="qty-box">{c.quantity}×</div>
              <div className="grow">
                <strong>{c.item.name}</strong>
                <div className="muted">
                  {c.item.station} · {t('currency')}{(Number(c.item.price) * c.quantity).toFixed(2)}
                  {c.special_note ? ` · "${c.special_note}"` : ''}
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => removeCartItem(c.key)} aria-label="Remove"><Icon name="trash" /></button>
            </div>
          ))
        )}
      </div>
      <div className="basket-foot">
        {distinctCartStations.size > 1 && (
          <div className="muted">All items placed together go as 1 single order on your table&apos;s bill.</div>
        )}
        <div className="total-row"><span className="muted">Total</span><strong>{t('currency')}{cartTotal.toFixed(2)}</strong></div>
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={cart.length === 0 || !guestToken || billPaid} onClick={placeOrder}>
          {t('guestFlow.placeOrder')}
        </button>
      </div>
    </>
  );

  return (
    <div className="guest">
      <header className="g-top">
        <Link to="/" className="brand" aria-label="Home">
          <div className="brand-mark">H</div>
          <div>
            <div className="brand-name">Hotel Table Manager</div>
            <div className="brand-sub">Dehradun Pilot</div>
          </div>
        </Link>
        <div className="g-table-chip">
          <b>{tableLabel}</b>
          <span>{guestState?.session ? `Session #${guestState.session.id}` : t('guestFlow.menuTitle')}</span>
        </div>
        <div className="spacer" />
        {joined && (
          <button type="button" className="btn btn-glass" onClick={callWaiter}>
            <Icon name="hand" />{t('guestFlow.callWaiter')}
          </button>
        )}
      </header>

      <div className={`g-wrap ${joined ? '' : 'no-aside'}`}>
        <main className="g-main">
          {reconnecting && <div className="alert alert-warn">{t('reconnecting')}</div>}
          {error && <div className="alert alert-error">{error}</div>}
          {notice && <div className="alert alert-success">{notice}</div>}

          {sessionClosed && (
            <div className="card" style={{ textAlign: 'center', marginBottom: 14, padding: 32 }}>
              <h2 style={{ marginBottom: 6 }}>{t('guestFlow.thankYou')}</h2>
              <p className="muted" style={{ margin: '0 0 14px' }}>{t('guestFlow.sessionClosed')}</p>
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
          {guestState?.paid_waiting_for_food && <div className="alert alert-success">{t('guestFlow.paidWaiting')}</div>}

          {/* Table Code Gate */}
          {!guestToken && (
            <div className="gate">
              <div className="gate-art">
                <div className="big">{tableLabel}</div>
                <div>
                  <h2 style={{ color: '#fff', fontSize: '1.4rem' }}>Welcome</h2>
                  <p>Browse the menu now, order once you&apos;re seated.</p>
                </div>
              </div>
              <div className="gate-form">
                <h2 style={{ fontSize: '1.3rem', marginBottom: 4 }}>{t('guestFlow.enterCodeTitle')}</h2>
                {tableInfo && !tableInfo.seated ? (
                  <div className="alert alert-warn" style={{ margin: '10px 0 0' }}>{t('guestFlow.tableNotSeated')}</div>
                ) : (
                  <form onSubmit={handleJoin}>
                    <p className="muted" style={{ margin: '0 0 12px' }}>{t('guestFlow.enterCodeHint')}</p>
                    <input
                      className="input code-input"
                      style={{ marginBottom: 12 }}
                      inputMode="numeric"
                      placeholder="• • • •"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      required
                    />
                    <button type="submit" className="btn btn-primary btn-lg btn-block">{t('guestFlow.joinTable')}</button>
                  </form>
                )}
              </div>
            </div>
          )}

          {joined && (
            <div className="g-nav seg no-print">
              <button type="button" className={`seg-btn ${view === 'menu' ? 'active' : ''}`} onClick={() => setView('menu')}>
                <Icon name="book" />{t('guestFlow.menuTitle')}
              </button>
              <button type="button" className={`seg-btn ${view === 'orders' ? 'active' : ''}`} onClick={() => setView('orders')}>
                <Icon name="flame" />{t('guestFlow.ordersTitle')} ({orders.length})
              </button>
              <button type="button" className={`seg-btn ${view === 'bill' ? 'active' : ''}`} onClick={() => setView('bill')}>
                <Icon name="receipt" />Bill ({t('currency')}{guestState?.running_total || '0.00'})
              </button>
            </div>
          )}

          {/* Menu View */}
          {(!guestToken || view === 'menu') && !sessionClosed && (
            <>
              {joined && (
                <div className="g-hero">
                  <div>
                    <h1>What are you craving?</h1>
                    <p>Everything you add goes on one bill for table {tableLabel}. Orders can be edited until the chef starts cooking.</p>
                  </div>
                  <div className="pills">
                    <span className="pill">{menu.length} dishes</span>
                    <span className="pill">{activeOrders} in kitchen</span>
                  </div>
                </div>
              )}
              <div className="toolbar">
                <div className="searchbox">
                  <Icon name="search" />
                  <input className="input" placeholder={t('guestFlow.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <div className="cat-row">
                  {categories.map((cat) => (
                    <button key={cat} type="button" className={`cat ${category === cat ? 'active' : ''}`} onClick={() => setCategory(cat)}>
                      {cat === 'all' ? t('guestFlow.allCategories') : `${EMOJI[cat] || ''} ${cat}`.trim()}
                    </button>
                  ))}
                </div>
              </div>

              {filteredMenu.length === 0 ? (
                <div className="empty">No available dishes match your filter.</div>
              ) : (
                <div className="menu-grid">
                  {filteredMenu.map((item) => (
                    <div className="dish" key={item.id}>
                      <div className={`dish-art ${artClass(item.category)}`} aria-hidden="true">{EMOJI[item.category] || '🍽️'}</div>
                      <div className="dish-body">
                        <h3>{item.name}</h3>
                        <div className="dish-desc">{item.description}</div>
                        <div className="dish-foot">
                          <div>
                            <div className="dish-price">{t('currency')}{Number(item.price).toFixed(2)}</div>
                            <span className="tag">{item.station}</span>
                          </div>
                          <button
                            type="button"
                            className="add-btn"
                            aria-label={t('guestFlow.addToCart')}
                            title={`${t('guestFlow.addToCart')} ${item.name}`}
                            disabled={!guestToken || billPaid}
                            onClick={() => { setSelectedItem(item); setItemQty(1); setItemNote(''); }}
                          >
                            <Icon name="plus" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Orders View */}
          {joined && view === 'orders' && (
            <>
              {orders.length === 0 ? (
                <div className="empty">You have not placed an order yet.</div>
              ) : (
                <div className="orders-grid">
                  {orders.map((order) => {
                    const idx = stepIndex(order.status);
                    const dead = order.status === 'cancelled' || order.status === 'rejected';
                    return (
                      <div className="order-card" key={order.id}>
                        <div className="row">
                          <strong style={{ fontSize: '1.05rem' }}>Order #{order.id} <span className="muted">({order.station_group})</span></strong>
                          <StatusBadge status={order.status} />
                        </div>
                        {!dead && (
                          <div className="steps">
                            {['Queued', 'Cooking', 'Ready', 'Delivered'].map((lbl, i) => (
                              <div key={lbl} className={`step ${i < idx ? 'done' : i === idx ? (idx === 3 ? 'done' : 'now') : ''}`}>{lbl}</div>
                            ))}
                          </div>
                        )}
                        <div className="muted">
                          {t('guestFlow.fixedQuote', { min: order.time_quote })}
                          {order.status !== 'queued' && !dead && <span> · {t('guestFlow.locked')}</span>}
                        </div>
                        {order.is_late && <div className="alert alert-warn" style={{ margin: 0, padding: '6px 10px', fontSize: '0.84rem' }}>{t('guestFlow.runningLate')}</div>}
                        {order.status === 'rejected' && (
                          <div className="alert alert-error" style={{ margin: 0, padding: '6px 10px', fontSize: '0.84rem' }}>
                            <strong>{t('guestFlow.rejectedTitle')}:</strong> {order.reject_reason}
                          </div>
                        )}
                        <ul className="lines" style={{ margin: 0 }}>
                          {order.items.map((line) => (
                            <li key={line.id}>
                              <span className="qty">{line.quantity}×</span>
                              <span className="grow">
                                {line.name} <span className="muted">({t('currency')}{Number(line.unit_price).toFixed(2)})</span>
                                {line.special_note && <span className="line-note">“{line.special_note}”</span>}
                              </span>
                              {order.status === 'queued' && !billPaid && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => { setEditingLine({ orderId: order.id, item: line }); setEditQty(line.quantity); setEditNote(line.special_note || ''); }}
                                >
                                  {t('guestFlow.edit')}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                        {order.status === 'queued' && !billPaid && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => cancelOrder(order.id)}>{t('guestFlow.cancel')}</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {!billPaid && (
                <button type="button" className="btn btn-outline btn-block" style={{ marginTop: 14 }} onClick={() => setView('menu')}>
                  + {t('guestFlow.addMoreItems')}
                </button>
              )}
            </>
          )}

          {/* Bill View */}
          {joined && view === 'bill' && (
            <div className="bill-grid">
              <div className="receipt">
                <h2>Your bill · Table {tableLabel}</h2>
                {billable.length === 0 ? (
                  <p className="muted" style={{ textAlign: 'center' }}>No items yet.</p>
                ) : (
                  billable.flatMap((o) => o.items).map((line) => (
                    <div className="row" key={line.id} style={{ flexWrap: 'nowrap', padding: '4px 0' }}>
                      <span>{line.quantity}× {line.name}</span>
                      <span className="price">{t('currency')}{(Number(line.unit_price) * line.quantity).toFixed(2)}</span>
                    </div>
                  ))
                )}
                <div className="dash" />
                <div className="total-row">
                  <span className="muted">Total due</span>
                  <strong>{t('currency')}{guestState?.bill ? Number(guestState.bill.total).toFixed(2) : guestState?.running_total}</strong>
                </div>
                <div className="muted" style={{ marginTop: 10 }}>{t('guestFlow.simulatedNotice')}</div>
              </div>

              <div className="card">
                <div className="card-title"><h2>Payment</h2></div>
                {!guestState?.bill ? (
                  <>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label id="pay-mode-label">{t('guestFlow.choosePayment')}</label>
                    </div>
                    <div className="pay-options" role="radiogroup" aria-labelledby="pay-mode-label">
                      {[
                        ['upi', '📱', 'UPI', 'Pay online from your phone'],
                        ['cash', '💵', 'Cash', 'Pay at the table'],
                        ['card', '💳', 'Card', 'Pay at the table'],
                      ].map(([val, ico, name, hint]) => (
                        <button key={val} type="button" role="radio" aria-checked={paymentMode === val} className={`pay-opt ${paymentMode === val ? 'active' : ''}`} onClick={() => setPaymentMode(val)}>
                          <span className="pay-ico">{ico}</span>
                          <span><strong>{name}</strong><small>{hint}</small></span>
                        </button>
                      ))}
                    </div>
                    <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => requestBill(paymentMode)}>
                      {t('guestFlow.requestBill')}
                    </button>
                  </>
                ) : guestState.bill.payment_status === 'paid' ? (
                  <div className="alert alert-success" style={{ marginBottom: 0 }}>
                    Paid via {guestState.bill.payment_mode.toUpperCase()}.
                    {guestState.paid_waiting_for_food && ` ${t('guestFlow.paidWaiting')}`}
                  </div>
                ) : guestState.bill.payment_mode === 'upi' ? (
                  <button type="button" className="btn btn-success btn-lg btn-block" onClick={payUpi}>{t('guestFlow.payUpi')}</button>
                ) : (
                  <div className="alert alert-warn" style={{ marginBottom: 0 }}>
                    {t('guestFlow.payAtTable', { mode: guestState.bill.payment_mode.toUpperCase() })}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {joined && (
          <aside className="g-aside no-print">
            {(view === 'menu' || cart.length > 0) && (
              <div className="basket">
                <div className="basket-head">
                  <h2>{t('guestFlow.cartTitle')}</h2>
                  <span className={`count ${cartCount ? 'hot' : ''}`}>{cartCount}</span>
                </div>
                {cartPanel}
              </div>
            )}
            <div className="card">
              <div className="card-title">
                <h2>Your table</h2>
                <span className="badge badge-occupied">{tableLabel}</span>
              </div>
              {orders.length === 0 ? (
                <div className="muted" style={{ marginBottom: 10 }}>No orders yet. Add dishes from the menu.</div>
              ) : (
                <div style={{ marginBottom: 8 }}>
                  {orders.map((o) => (
                    <div className="mini-order" key={o.id}>
                      <span><strong>#{o.id}</strong> <span className="muted">{o.items.map((l) => `${l.quantity}× ${l.name}`).join(', ').slice(0, 38)}</span></span>
                      <StatusBadge status={o.status} />
                    </div>
                  ))}
                </div>
              )}
              <div className="row" style={{ marginBottom: 12 }}>
                <span className="muted">Running bill</span>
                <strong className="tile-total">{t('currency')}{guestState?.running_total || '0.00'}</strong>
              </div>
              <div className="row-gap">
                {view !== 'orders' && <button type="button" className="btn btn-sm btn-outline grow" onClick={() => setView('orders')}>Track orders</button>}
                {view !== 'bill' && <button type="button" className="btn btn-sm btn-outline grow" onClick={() => setView('bill')}>View bill</button>}
                {view !== 'menu' && <button type="button" className="btn btn-sm btn-primary grow" onClick={() => setView('menu')}>Order more</button>}
                <button type="button" className="btn btn-sm btn-outline grow" onClick={callWaiter}><Icon name="hand" />Call waiter</button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Phone: cart bar + bottom nav */}
      {joined && cart.length > 0 && (
        <div className="cart-bar no-print">
          <div><strong>{cartCount} item(s)</strong> · {t('currency')}{cartTotal.toFixed(2)}</div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCart(true)}>{t('guestFlow.viewCart')}</button>
        </div>
      )}
      {joined && (
        <nav className="bottom-nav n4 no-print" aria-label="Guest sections">
          <button type="button" className={`bn-item ${view === 'menu' ? 'active' : ''}`} onClick={() => setView('menu')}><Icon name="book" /><span>Menu</span></button>
          <button type="button" className={`bn-item ${view === 'orders' ? 'active' : ''}`} onClick={() => setView('orders')}>
            <Icon name="flame" /><span>Orders</span>{orders.length > 0 && <i className="bn-badge">{orders.length}</i>}
          </button>
          <button type="button" className={`bn-item ${view === 'bill' ? 'active' : ''}`} onClick={() => setView('bill')}><Icon name="receipt" /><span>Bill</span></button>
          <button type="button" className="bn-item" onClick={callWaiter}><Icon name="hand" /><span>Waiter</span></button>
        </nav>
      )}

      {/* Item Detail Modal */}
      {selectedItem && (
        <Modal title={selectedItem.name} onClose={() => setSelectedItem(null)} sheet>
          <p className="muted" style={{ marginTop: 0 }}>{selectedItem.description}</p>
          <div className="row" style={{ marginBottom: 12 }}>
            <span className="dish-price">{t('currency')}{Number(selectedItem.price).toFixed(2)}</span>
            <span className="tag">{selectedItem.station}</span>
          </div>
          <div className="field">
            <label htmlFor="item-qty">Quantity</label>
            <input id="item-qty" type="number" min="1" max={selectedItem.stock_quantity} className="input" value={itemQty} onChange={(e) => setItemQty(Math.max(1, Number(e.target.value)))} />
          </div>
          <div className="field">
            <label htmlFor="item-note">Special note</label>
            <input id="item-note" className="input" placeholder={t('guestFlow.specialNotePlaceholder')} value={itemNote} onChange={(e) => setItemNote(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={addToCart}>
            Add to basket · {t('currency')}{(Number(selectedItem.price) * itemQty).toFixed(2)}
          </button>
        </Modal>
      )}

      {/* Cart Modal (phone) */}
      {showCart && (
        <Modal title={t('guestFlow.cartTitle')} onClose={() => setShowCart(false)} sheet>
          <div className="basket" style={{ border: 0, boxShadow: 'none' }}>{cartPanel}</div>
        </Modal>
      )}

      {/* Edit Order Line Modal */}
      {editingLine && (
        <Modal title={`Edit ${editingLine.item.name}`} onClose={() => setEditingLine(null)} sheet>
          <form onSubmit={saveEditLine}>
            <div className="field">
              <label htmlFor="edit-qty">Quantity</label>
              <input id="edit-qty" type="number" min="1" className="input" value={editQty} onChange={(e) => setEditQty(Math.max(1, Number(e.target.value)))} />
            </div>
            <div className="field">
              <label htmlFor="edit-note">Special note</label>
              <input id="edit-note" className="input" value={editNote} onChange={(e) => setEditNote(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary btn-block">Save changes</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
