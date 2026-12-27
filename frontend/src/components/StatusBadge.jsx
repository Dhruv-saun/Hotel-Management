/**
 * StatusBadge
 * Displays a colored pill badge representing a table, order, bill, or request status
 * (e.g. free, occupied, running, queued, cooking, ready, served, paid, escalated).
 */
import React from 'react';

export function StatusBadge({ status, label }) {
  const normalized = String(status || 'neutral').toLowerCase();
  return <span className={`badge badge-${normalized}`}>{label || status}</span>;
}
