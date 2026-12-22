import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api, useLive, rupees } from './api.js';

export default function Staff() {
  const [me, setMe] = useState(() => JSON.parse(sessionStorage.getItem('htm-staff') || 'null'));
  const logout = () => { sessionStorage.removeItem('htm-staff'); setMe(null); };
  if (!me) return <Login onLogin={(m) => { sessionStorage.setItem('htm-staff', JSON.stringify(m)); setMe(m); }} />;
  return (
    <main className="page wide">
      <div className="row"><h1>{me.staff.name}</h1><button onClick={logout}>Log out</button></div>
      {me.staff.role === 'chef' && <Chef me={me} onAuthError={logout} />}
      {me.staff.role === 'waiter' && <Floor me={me} onAuthError={logout} admin={false} />}
      {me.staff.role === 'admin' && <Floor me={me} onAuthError={logout} admin />}
    </main>
  );
}

function Login({ onLogin }) {
  const [staff, setStaff] = useState([]);
  const [id, setId] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { api('GET', '/api/staff').then((s) => { setStaff(s); setId(String(s[0]?.id ?? '')); }); }, []);
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    try { onLogin(await api('POST', '/api/auth/login', { body: { staff_id: Number(id), pin } })); } catch (x) { setErr(x.message); }
  };
  return (
    <main className="page">
      <h1>Staff login</h1>
      <form onSubmit={submit}>
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Staff member">
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}
        </select>
        <input type="password" inputMode="numeric" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button className="primary">Log in</button>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
    </main>
  );
}

function useFetch(path, me, onAuthError) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try { setData(await api('GET', path, { token: me.token })); setErr(''); }
    catch (e) { if (/login/i.test(e.message)) onAuthError(); else setErr(e.message); }
  }, [path, me.token]);
  useLive({ token: me.token }, load);
  return { data, err, load };
}

function Chef({ me, onAuthError }) {
  const { data: queue, err, load } = useFetch('/api/chef/queue', me, onAuthError);
  const [msg, setMsg] = useState('');
  const go = async (id, what) => { setMsg(''); try { await api('POST', `/api/chef/orders/${id}/${what}`, { token: me.token }); } catch (e) { setMsg(e.message); } load(); };
  return (
    <section>
      <h2>My queue (live)</h2>
      {(err || msg) && <p className="error" role="alert">{err || msg}</p>}
      {queue?.length === 0 && <p>No orders right now.</p>}
      <div className="grid">
        {queue?.map((o) => (
          <div key={o.id} className={`card status-${o.status}`}>
            <div className="row"><strong>{o.table} · #{o.id}</strong><span className="badge">{o.status}</span></div>
            <small>Quoted {o.time_quote} min · {new Date(o.created_at).toLocaleTimeString()}</small>
            <ul>{o.items.map((i) => <li key={i.id}>{i.quantity} × {i.name}{i.special_note ? ` — ${i.special_note}` : ''}</li>)}</ul>
            {o.status === 'queued' && <button className="primary" onClick={() => go(o.id, 'start')}>Start cooking</button>}
            {o.status === 'cooking' && <button className="primary" onClick={() => go(o.id, 'ready')}>Mark ready</button>}
            {o.status === 'ready' && <small>Waiting for the waiter to deliver.</small>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Floor({ me, onAuthError, admin }) {
  const { data: tables, err, load } = useFetch('/api/tables', me, onAuthError);
  const [msg, setMsg] = useState('');
  const run = async (method, path) => { setMsg(''); try { await api(method, path, { token: me.token }); } catch (e) { setMsg(e.message); } load(); };
  return (
    <section>
      <h2>{admin ? 'Table dashboard' : 'Tables'} (live)</h2>
      {(err || msg) && <p className="error" role="alert">{err || msg}</p>}
      <div className="grid">
        {tables?.map((t) => (
          <div key={t.id} className={`card table-${t.status}`}>
            <div className="row"><strong>{t.label}</strong><span className="badge">{t.status}</span></div>
            {t.status === 'free' && (
              <>
                <button className="primary" onClick={() => run('POST', `/api/waiter/tables/${t.id}/seat`)}>Seat guests (new code)</button>
                {admin && <details><summary>QR</summary><QRCodeSVG value={t.qr_link} size={140} /><small>{t.qr_link}</small></details>}
              </>
            )}
            {t.session_id && <p>Code for guests: <strong className="code-show">{t.code}</strong></p>}
            {t.orders.map((o) => (
              <div key={o.id} className="sub">
                <span>#{o.id} {o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} <span className="badge">{o.status}</span></span>
                {o.status === 'ready' && <button onClick={() => run('POST', `/api/waiter/orders/${o.id}/served`)}>Mark delivered</button>}
              </div>
            ))}
            {t.bill && (
              <div className="sub">
                Bill {rupees(t.bill.total)} · {t.bill.payment_mode} · {t.bill.payment_status}
                {t.bill.payment_status === 'pending' && t.bill.payment_mode !== 'upi' && (
                  <button onClick={() => run('POST', `/api/waiter/sessions/${t.session_id}/collect`)}>Payment collected</button>
                )}
                {admin && t.bill.payment_mode !== 'upi' && t.bill.payment_status === 'paid' && (
                  <button className="primary" onClick={() => run('POST', `/api/admin/sessions/${t.session_id}/close`)}>Close table</button>
                )}
                {t.bill.payment_mode === 'upi' && <small> (UPI tables close automatically)</small>}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
