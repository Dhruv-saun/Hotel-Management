import { shouldRebalanceOrder } from './rules.js';
import { withTx } from './db.js';

/**
 * Rule 7.4: Periodic aging-priority rebalancer.
 * Moves only `queued` orders that have waited >= `rebalanceAfterMinutes`
 * to a strictly freer eligible on-duty chef, atomically (`WHERE status = 'queued'`).
 */
export async function rebalanceQueuedOrders(pool, rebalanceAfterMinutes, onRebalanced) {
  const moved = await withTx(async (client) => {
    const chefsRes = await client.query(
      `SELECT s.id, s.on_duty, COALESCE(array_agg(sa.station) FILTER (WHERE sa.station IS NOT NULL), '{}') AS stations
       FROM staff s
       LEFT JOIN station_assignments sa ON sa.chef_id = s.id
       WHERE s.role = 'chef'
       GROUP BY s.id
       ORDER BY s.id`
    );
    const chefs = chefsRes.rows;

    const loadsRes = await client.query(
      `SELECT assigned_chef_id, COUNT(*)::int AS cnt
       FROM orders
       WHERE status IN ('queued', 'cooking')
       GROUP BY assigned_chef_id`
    );
    const loadByChefId = {};
    for (const row of loadsRes.rows) {
      loadByChefId[row.assigned_chef_id] = row.cnt;
    }

    const queuedRes = await client.query(
      `SELECT id, session_id, assigned_chef_id, station_group, status, created_at
       FROM orders
       WHERE status = 'queued'
       ORDER BY created_at ASC`
    );

    const results = [];
    const nowMs = Date.now();
    for (const order of queuedRes.rows) {
      const targetChefId = shouldRebalanceOrder(order, chefs, loadByChefId, rebalanceAfterMinutes, nowMs);
      if (!targetChefId) continue;

      const upd = await client.query(
        `UPDATE orders
         SET assigned_chef_id = $1
         WHERE id = $2 AND status = 'queued' AND assigned_chef_id = $3
         RETURNING id, session_id, assigned_chef_id, station_group, status`,
        [targetChefId, order.id, order.assigned_chef_id]
      );

      if (upd.rows.length > 0) {
        loadByChefId[order.assigned_chef_id] = Math.max(0, (loadByChefId[order.assigned_chef_id] || 0) - 1);
        loadByChefId[targetChefId] = (loadByChefId[targetChefId] || 0) + 1;
        results.push({
          orderId: order.id,
          sessionId: order.session_id,
          fromChefId: order.assigned_chef_id,
          toChefId: targetChefId,
        });
      }
    }
    return results;
  }, pool);

  if (onRebalanced) {
    for (const item of moved) {
      onRebalanced(item);
    }
  }
  return moved;
}
