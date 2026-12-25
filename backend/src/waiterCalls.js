/**
 * Restart-safe waiter call escalation scheduler (Rule 7.11).
 * On server startup, call `rescheduleOpenCalls()` so any call that was still `open`
 * before a restart still escalates at the right time (or immediately if overdue).
 */

export class WaiterCallEscalator {
  /**
   * @param {{ pool: import('pg').Pool, escalateAfterSeconds: number, onEscalate: (callRow: any) => void }} opts
   */
  constructor({ pool, escalateAfterSeconds, onEscalate }) {
    this.pool = pool;
    this.escalateAfterMs = Math.max(1000, Number(escalateAfterSeconds) * 1000);
    this.onEscalate = onEscalate;
    this.timers = new Map();
  }

  scheduleCall(callId, createdAt) {
    this.cancelCall(callId);
    const createdMs = new Date(createdAt).getTime();
    const dueMs = createdMs + this.escalateAfterMs;
    const delayMs = Math.max(0, dueMs - Date.now());

    const timer = setTimeout(() => {
      this.timers.delete(callId);
      this._escalate(callId).catch((err) => {
        console.error(`Failed to escalate waiter call ${callId}:`, err);
      });
    }, delayMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.timers.set(callId, timer);
  }

  cancelCall(callId) {
    const existing = this.timers.get(callId);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(callId);
    }
  }

  async _escalate(callId) {
    const res = await this.pool.query(
      `UPDATE waiter_calls wc
       SET escalated = TRUE, escalated_at = NOW()
       FROM table_sessions ts
       JOIN restaurant_tables rt ON rt.id = ts.table_id
       WHERE wc.id = $1
         AND wc.session_id = ts.id
         AND wc.status = 'open'
         AND wc.escalated = FALSE
       RETURNING wc.*, rt.label AS table_label, ts.table_id`,
      [callId]
    );
    if (res.rows.length > 0 && this.onEscalate) {
      this.onEscalate(res.rows[0]);
    }
  }

  async rescheduleOpenCalls() {
    const res = await this.pool.query(
      `SELECT id, created_at FROM waiter_calls WHERE status = 'open' AND escalated = FALSE`
    );
    for (const row of res.rows) {
      this.scheduleCall(row.id, row.created_at);
    }
    return res.rows.length;
  }

  stopAll() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
