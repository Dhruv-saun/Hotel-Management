/**
 * KpiStatCard
 * Compact dashboard summary card showing a tinted icon square, numeric metric value,
 * and short descriptive label (used at the top of Admin, Waiter, Chef, and Helper screens).
 */
import React from 'react';

export function KpiStatCard({ icon, tone = 'green', value, label }) {
  return (
    <div className="kpi-card">
      <div className={`kpi-icon kpi-icon-${tone}`} aria-hidden="true">{icon}</div>
      <div>
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
      </div>
    </div>
  );
}
