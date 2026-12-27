import { io } from 'socket.io-client';

const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const API_URL = isLocalHost
  ? (import.meta.env.VITE_API_URL || 'http://localhost:4000')
  : '';

const STAFF_TOKEN_KEY = 'htm_staff_token';
const STAFF_USER_KEY = 'htm_staff_user';
const guestTokenKey = (label) => `htm_guest_token_${String(label).toUpperCase()}`;

export function getStaffToken() {
  return sessionStorage.getItem(STAFF_TOKEN_KEY);
}
export function getStaffUser() {
  try {
    return JSON.parse(sessionStorage.getItem(STAFF_USER_KEY) || 'null');
  } catch {
    return null;
  }
}
export function saveStaffSession(token, staff) {
  sessionStorage.setItem(STAFF_TOKEN_KEY, token);
  sessionStorage.setItem(STAFF_USER_KEY, JSON.stringify(staff));
}
export function clearStaffSession() {
  sessionStorage.removeItem(STAFF_TOKEN_KEY);
  sessionStorage.removeItem(STAFF_USER_KEY);
}

export function getGuestToken(label) {
  return sessionStorage.getItem(guestTokenKey(label));
}
export function saveGuestToken(label, token) {
  sessionStorage.setItem(guestTokenKey(label), token);
}
export function clearGuestToken(label) {
  sessionStorage.removeItem(guestTokenKey(label));
}

export async function apiFetch(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function downloadFile(path, token, filename) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Download failed.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createSocket(token) {
  return io(API_URL, {
    auth: token ? { token } : {},
    transports: ['websocket', 'polling'],
    reconnection: true,
  });
}
