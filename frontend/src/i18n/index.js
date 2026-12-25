import { en } from './en.js';

const dicts = { en };
let currentLocale = 'en';

export function t(path, vars = {}) {
  const parts = path.split('.');
  let cur = dicts[currentLocale] || en;
  for (const p of parts) {
    cur = cur?.[p];
  }
  let text = typeof cur === 'string' ? cur : path;
  for (const [k, v] of Object.entries(vars)) {
    text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}
