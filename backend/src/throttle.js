/**
 * Wrong table-code throttling (Rule 7.12).
 * Limits failed attempts to 5 per minute per table AND 5 per minute per IP.
 * In-memory sliding window (sufficient for single-instance 14-table pilot).
 */

const WINDOW_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

export class CodeThrottle {
  constructor(maxAttempts = MAX_ATTEMPTS, windowMs = WINDOW_MS) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.byTable = new Map();
    this.byIp = new Map();
  }

  _prune(list, now) {
    const cutoff = now - this.windowMs;
    return list.filter((ts) => ts > cutoff);
  }

  isBlocked(tableKey, ipKey, now = Date.now()) {
    const tableHits = this._prune(this.byTable.get(tableKey) || [], now);
    this.byTable.set(tableKey, tableHits);
    if (tableHits.length >= this.maxAttempts) {
      return { blocked: true, scope: 'table', retryAfterSeconds: Math.ceil((tableHits[0] + this.windowMs - now) / 1000) };
    }

    if (ipKey) {
      const ipHits = this._prune(this.byIp.get(ipKey) || [], now);
      this.byIp.set(ipKey, ipHits);
      if (ipHits.length >= this.maxAttempts) {
        return { blocked: true, scope: 'ip', retryAfterSeconds: Math.ceil((ipHits[0] + this.windowMs - now) / 1000) };
      }
    }

    return { blocked: false };
  }

  recordFailure(tableKey, ipKey, now = Date.now()) {
    const tableHits = this._prune(this.byTable.get(tableKey) || [], now);
    tableHits.push(now);
    this.byTable.set(tableKey, tableHits);

    if (ipKey) {
      const ipHits = this._prune(this.byIp.get(ipKey) || [], now);
      ipHits.push(now);
      this.byIp.set(ipKey, ipHits);
    }
  }

  clear(tableKey) {
    this.byTable.delete(tableKey);
  }

  resetAll() {
    this.byTable.clear();
    this.byIp.clear();
  }
}
