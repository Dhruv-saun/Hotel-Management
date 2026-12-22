import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

export async function api(method, path, { body, token, guest } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (guest) { headers['x-session-id'] = guest.session_id; headers['x-session-code'] = guest.code; }
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Calls onUpdate whenever the server pushes an update; reconnects automatically. */
export function useLive(auth, onUpdate) {
  const cb = useRef(onUpdate);
  cb.current = onUpdate;
  useEffect(() => {
    if (!auth) return;
    const s = io({ auth });
    s.on('update', () => cb.current());
    s.on('connect', () => cb.current()); // resync after (re)connect
    return () => s.close();
  }, [JSON.stringify(auth)]);
}

export const rupees = (n) => `₹${Number(n).toFixed(0)}`;
