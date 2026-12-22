import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, useLive, rupees } from './api.js';

const key = (label) => `htm-guest-${label}`;

export default function Guest() {
  const { label } = useParams();
  const [guest, setGuest] = useState(() => JSON.parse(sessionStorage.getItem(key(label)) || 'null'));
  const [known, setKnown] = useState(null);

  useEffect(() => { api('GET', `/api/tables/${label}`).then(() => setKnown(true), () => setKnown(false)); }, [label]);
  if (known === false) return <main className="page"><h1>Unknown table</h1><p>This QR code is not recognised. Please ask staff.</p></main>;
  if (!guest) return <Join label={label} onJoined={(g) => { sessionStorage.setItem(key(label), JSON.stringify(g)); setGuest(g); }} />;
  return <Ordering label={label} guest={guest} onExpired={() => { sessionStorage.removeItem(key(label)); setGuest(null); }} />;
}

function Join({ label, onJoined }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    try { const r = await api('POST', '/api/guest/join', { body: { label, code } }); onJoined({ session_id: r.session_id, code }); }
    catch (x) { setErr(x.message); }
  };
  return (
    <main className="page">
      <h1>Table {label}</h1>
      <p>Enter the 4-digit table code your waiter gave you.</p>
      <form onSubmit={submit}>
        <input className="code" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Table code" autoFocus />
        <button className="primary" disabled={code.length !== 4}>Start ordering</button>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
    </main>
  );
}

function Ordering({ label, guest, onExpired }) {
  const [menu, setMenu] = useState([]);
  const [state, setState] = useState(null);
  const [cart, setCart] = useState({}); // id -> {quantity, note}
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    try { setState(await api('GET', '/api/guest/state', { guest })); }
    catch (e) { if (/code/i.test(e.message)) onExpired(); }
  }, [guest]);
  useEffect(() => { api('GET', '/api/menu').then(setMenu); }, []);
  useLive({ sessionId: guest.session_id, code: guest.code }, refresh);

  const act = async (fn) => { setMsg(''); try { await fn(); await refresh(); } catch (e) { setMsg(e.message); } };
  const lines = Object.entries(cart).filter(([, v]) => v.quantity > 0);
  const cartTotal = lines.reduce((s, [id, v]) => s + v.quantity * menu.find((m) => m.id === Number(id)).price, 0);
  const setQty = (id, d) => setCart((c) => ({ ...c, [id]: { note: '', ...c[id], quantity: Math.max(0, (c[id]?.quantity || 0) + d) } }));
  const place = () => act(async () => {
    await api('POST', '/api/guest/orders', { guest, body: { items: lines.map(([id, v]) => ({ menu_item_id: Number(id), quantity: v.quantity, note: v.note })) } });
    setCart({});
  });

  if (!state) return <main className="page"><p>Loading…</p></main>;
  if (state.session.close_time) return <Thanks />;
  const bill = state.bill;
  const categories = [...new Set(menu.map((m) => m.category))];

  return (
    <main className="page">
      <h1>Table {label}</h1>
      {msg && <p className="error" role="alert">{msg}</p>}

      {state.orders.length > 0 && (
        <section>
          <h2>Your orders</h2>
          {state.orders.map((o) => (
            <div key={o.id} className={`card status-${o.status}`}>
              <div className="row"><strong>Order #{o.id}</strong><span className="badge">{o.status}</span></div>
              {o.status !== 'cancelled' && <small>Quoted time: about {o.time_quote} min (fixed)</small>}
              <ul>
                {o.items.map((i) => (
                  <li key={i.id}>
                    {i.quantity} × {i.name}{i.special_note ? ` (${i.special_note})` : ''}
                    {o.status === 'queued' && !bill && (
                      <span className="inline">
                        <button onClick={() => act(() => api('PATCH', `/api/guest/orders/${o.id}/items/${i.id}`, { guest, body: { quantity: i.quantity - 1 } }))}>−</button>
                        <button onClick={() => act(() => api('PATCH', `/api/guest/orders/${o.id}/items/${i.id}`, { guest, body: { quantity: i.quantity + 1 } }))}>+</button>
                      </span>
                    )}
                    {i.locked && <small> 🔒</small>}
                  </li>
                ))}
              </ul>
              {o.status === 'queued' && !bill && <button onClick={() => act(() => api('POST', `/api/guest/orders/${o.id}/cancel`, { guest }))}>Cancel order</button>}
              {o.status === 'cooking' && <small>Cooking has started, so this order can no longer be changed.</small>}
            </div>
          ))}
        </section>
      )}

      {!bill && (
        <section>
          <h2>Menu</h2>
          {categories.map((c) => (
            <div key={c}>
              <h3>{c}</h3>
              {menu.filter((m) => m.category === c).map((m) => (
                <div className="card" key={m.id}>
                  <div className="row"><strong>{m.name}</strong><span>{rupees(m.price)}</span></div>
                  <small>{m.description}</small>
                  <div className="row">
                    <span className="inline">
                      <button onClick={() => setQty(m.id, -1)} aria-label={`Remove ${m.name}`}>−</button>
                      <span className="qty">{cart[m.id]?.quantity || 0}</span>
                      <button onClick={() => setQty(m.id, 1)} aria-label={`Add ${m.name}`}>+</button>
                    </span>
                    {cart[m.id]?.quantity > 0 && (
                      <input placeholder="Note (e.g. extra spicy)" maxLength={200} value={cart[m.id].note}
                        onChange={(e) => setCart((x) => ({ ...x, [m.id]: { ...x[m.id], note: e.target.value } }))} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))}
          {lines.length > 0 && (
            <div className="sticky"><button className="primary" onClick={place}>Place order · {rupees(cartTotal)}</button></div>
          )}
        </section>
      )}

      <BillSection state={state} guest={guest} act={act} />
    </main>
  );
}

function BillSection({ state, guest, act }) {
  const [mode, setMode] = useState('upi');
  const { bill, orders } = state;
  if (!bill) {
    if (!orders.some((o) => o.status !== 'cancelled')) return null;
    return (
      <section>
        <h2>Ready to pay?</h2>
        <p><small>Asking for the bill ends ordering for this table.</small></p>
        <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Payment mode">
          <option value="upi">UPI (simulated)</option><option value="cash">Cash</option><option value="card">Card</option>
        </select>
        <button className="primary" onClick={() => act(() => api('POST', '/api/guest/bill', { guest, body: { payment_mode: mode } }))}>Get bill</button>
      </section>
    );
  }
  const live = orders.filter((o) => o.status !== 'cancelled');
  return (
    <section>
      <h2>Bill</h2>
      <div className="card">
        {live.flatMap((o) => o.items).map((i) => (
          <div className="row" key={i.id}><span>{i.quantity} × {i.name}</span><span>{rupees(i.quantity * i.unit_price)}</span></div>
        ))}
        <hr />
        <div className="row"><strong>Total</strong><strong>{rupees(bill.total)}</strong></div>
        <small>Payment: {bill.payment_mode.toUpperCase()} · {bill.payment_status}. This is a simulated payment, not a tax invoice.</small>
      </div>
      {bill.payment_status === 'pending' && bill.payment_mode === 'upi' && (
        <button className="primary" onClick={() => act(() => api('POST', '/api/guest/bill/pay', { guest }))}>Pay {rupees(bill.total)} (simulated UPI)</button>
      )}
      {bill.payment_status === 'pending' && bill.payment_mode !== 'upi' && <p>Please pay your waiter by {bill.payment_mode}.</p>}
      {bill.payment_status === 'paid' && <p>Paid. Thank you!</p>}
    </section>
  );
}

function Thanks() {
  return <main className="page"><h1>Thank you!</h1><p>This table has been closed. Scan again with a new code for a new visit.</p></main>;
}
