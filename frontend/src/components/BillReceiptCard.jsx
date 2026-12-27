/**
 * BillReceiptCard
 * Displays a full itemized simulated bill/receipt for a guest's table session,
 * including all non-cancelled/non-rejected orders, quantities, unit prices, notes,
 * running/final total, payment status, and a one-click Download Receipt button.
 *
 * NOTE: Simulated receipt only — NOT a valid tax/GST invoice.
 */
import React from 'react';
import { t } from '../i18n/index.js';
import { StatusBadge } from './StatusBadge.jsx';

function buildActiveLineItems(orders = []) {
  const lines = [];
  for (const order of orders) {
    if (order.status === 'cancelled' || order.status === 'rejected') continue;
    for (const item of order.items || []) {
      const unitPrice = Number(item.unit_price || 0);
      const quantity = Number(item.quantity || 1);
      lines.push({
        key: `${order.id}-${item.id}`,
        orderId: order.id,
        orderStatus: order.status,
        name: item.name,
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
        specialNote: item.special_note || '',
      });
    }
  }
  return lines;
}

function downloadHtmlReceipt({ tableLabel, sessionId, lines, grandTotal, bill }) {
  const nowStr = new Date().toLocaleString();
  const statusLabel = bill ? bill.payment_status.toUpperCase() : 'UNPAID';
  const modeLabel = bill ? bill.payment_mode.toUpperCase() : 'NOT SELECTED';
  const rowsHtml = lines
    .map(
      (l) => `
      <tr>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc2;">
          <strong>${l.name}</strong>
          <div style="font-size:12px;color:#666;">Order #${l.orderId}${l.specialNote ? ` · "${l.specialNote}"` : ''}</div>
        </td>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc2;text-align:center;">${l.quantity}</td>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc2;text-align:right;">₹${l.unitPrice.toFixed(2)}</td>
        <td style="padding:8px 6px;border-bottom:1px dashed #d6cfc2;text-align:right;font-weight:700;">₹${l.lineTotal.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt - Table ${tableLabel} Session #${sessionId || ''}</title>
</head>
<body style="font-family:Segoe UI,Arial,sans-serif;background:#f6f3ed;padding:24px;color:#161816;">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e5dfd3;border-radius:14px;padding:24px;">
    <div style="text-align:center;border-bottom:2px solid #0d1d19;padding-bottom:12px;margin-bottom:16px;">
      <h1 style="margin:0;font-size:22px;">Hotel Table Manager</h1>
      <div style="color:#68635b;font-size:12px;margin-top:4px;">Dehradun Pilot · Simulated Dining Receipt</div>
      <div style="margin-top:8px;display:inline-block;background:#fef3dc;color:#b4690e;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px;">
        SIMULATED RECEIPT — NOT A VALID GST INVOICE
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;">
      <span><strong>Table:</strong> ${tableLabel}</span>
      <span><strong>Session:</strong> #${sessionId || '-'}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:14px;color:#68635b;">
      <span>${nowStr}</span>
      <span>${modeLabel} · ${statusLabel}</span>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#f2eee6;">
          <th style="text-align:left;padding:8px 6px;">Item</th>
          <th style="text-align:center;padding:8px 6px;">Qty</th>
          <th style="text-align:right;padding:8px 6px;">Rate</th>
          <th style="text-align:right;padding:8px 6px;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="margin-top:14px;padding-top:12px;border-top:2px solid #0d1d19;display:flex;justify-content:space-between;font-size:18px;font-weight:800;">
      <span>Grand Total</span>
      <span>₹${grandTotal.toFixed(2)}</span>
    </div>
    <p style="text-align:center;color:#68635b;font-size:12px;margin-top:18px;">
      Thank you for dining with us!
    </p>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `receipt-${tableLabel}-session-${sessionId || 'demo'}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function BillReceiptCard({
  tableLabel,
  session,
  orders = [],
  bill,
  runningTotal,
  paymentMode,
  onChangePaymentMode,
  onRequestBill,
  onPayUpi,
  paidWaitingForFood,
}) {
  const lines = buildActiveLineItems(orders);
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const grandTotal = bill ? Number(bill.total) : Number(runningTotal || subtotal);

  return (
    <div className="card" style={{ padding: 20 }}>
      <div style={{ textAlign: 'center', borderBottom: '2px solid var(--forest)', paddingBottom: 12, marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: '1.35rem' }}>Hotel Table Manager</h2>
        <div className="muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>
          Dehradun Pilot · Table <strong>{tableLabel}</strong>
          {session?.id ? ` · Session #${session.id}` : ''}
        </div>
        <div style={{ marginTop: 8 }}>
          <StatusBadge
            status={bill?.payment_status === 'paid' ? 'paid' : 'queued'}
            label={bill ? `${bill.payment_mode.toUpperCase()} · ${bill.payment_status}` : 'Unpaid preview'}
          />
        </div>
      </div>

      <div className="alert alert-info" style={{ fontSize: '0.8rem', marginBottom: 14 }}>
        {t('guestFlow.simulatedNotice')}
      </div>

      {lines.length === 0 ? (
        <div className="empty-dashed" style={{ marginBottom: 14 }}>
          No active items on your bill yet.
        </div>
      ) : (
        <div className="data-table-wrap" style={{ marginBottom: 14 }}>
          <table className="data-table" style={{ fontSize: '0.84rem' }}>
            <thead>
              <tr>
                <th>Item</th>
                <th style={{ textAlign: 'center' }}>Qty</th>
                <th style={{ textAlign: 'right' }}>Rate</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.key}>
                  <td>
                    <strong>{line.name}</strong>
                    <div className="muted" style={{ fontSize: '0.74rem' }}>
                      Order #{line.orderId} ({line.orderStatus})
                      {line.specialNote ? ` · "${line.specialNote}"` : ''}
                    </div>
                  </td>
                  <td style={{ textAlign: 'center' }}>{line.quantity}</td>
                  <td style={{ textAlign: 'right' }} className="price">
                    {t('currency')}{line.unitPrice.toFixed(2)}
                  </td>
                  <td style={{ textAlign: 'right' }} className="price">
                    {t('currency')}{line.lineTotal.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ borderTop: '1px dashed var(--border)', paddingTop: 10, marginBottom: 14, display: 'grid', gap: 6 }}>
        <div className="row muted">
          <span>Subtotal ({lines.reduce((s, l) => s + l.quantity, 0)} items)</span>
          <span>{t('currency')}{subtotal.toFixed(2)}</span>
        </div>
        <div className="row muted">
          <span>Taxes (simulated · non-GST)</span>
          <span>{t('currency')}0.00</span>
        </div>
        <div className="row" style={{ borderTop: '2px solid var(--forest)', paddingTop: 10, marginTop: 4 }}>
          <strong style={{ fontSize: '1.05rem' }}>Grand Total</strong>
          <strong className="display-font" style={{ fontSize: '1.45rem' }}>
            {t('currency')}{grandTotal.toFixed(2)}
          </strong>
        </div>
      </div>

      {/* Payment Actions */}
      {!bill ? (
        <>
          <div className="field">
            <label htmlFor="pay-mode">{t('guestFlow.choosePayment')}</label>
            <select
              id="pay-mode"
              className="select"
              value={paymentMode}
              onChange={(e) => onChangePaymentMode(e.target.value)}
            >
              <option value="upi">UPI (Pay online · simulated)</option>
              <option value="cash">Cash (Pay at table)</option>
              <option value="card">Card (Pay at table)</option>
            </select>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={lines.length === 0}
            onClick={() => onRequestBill(paymentMode)}
          >
            {t('guestFlow.requestBill')} · {t('currency')}{grandTotal.toFixed(2)}
          </button>
        </>
      ) : bill.payment_status === 'paid' ? (
        <div className="alert alert-success" style={{ marginBottom: 12 }}>
          Paid via {bill.payment_mode.toUpperCase()} (simulated).
          {paidWaitingForFood && ` ${t('guestFlow.paidWaiting')}`}
        </div>
      ) : bill.payment_mode === 'upi' ? (
        <button type="button" className="btn btn-success btn-block" style={{ marginBottom: 10 }} onClick={onPayUpi}>
          {t('guestFlow.payUpi')} · {t('currency')}{grandTotal.toFixed(2)}
        </button>
      ) : (
        <div className="alert alert-warn" style={{ marginBottom: 12 }}>
          {t('guestFlow.payAtTable', { mode: bill.payment_mode.toUpperCase() })}
        </div>
      )}

      {/* Download / Print Receipt */}
      <div className="row-gap" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="btn btn-outline"
          style={{ flex: 1 }}
          disabled={lines.length === 0}
          onClick={() =>
            downloadHtmlReceipt({
              tableLabel,
              sessionId: session?.id,
              lines,
              grandTotal,
              bill,
            })
          }
        >
          ↓ Download Receipt
        </button>
        <button
          type="button"
          className="btn btn-outline no-print"
          disabled={lines.length === 0}
          onClick={() => window.print()}
        >
          Print
        </button>
      </div>
    </div>
  );
}
