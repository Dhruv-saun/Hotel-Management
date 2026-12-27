/**
 * QuantityStepperInput
 * Numeric quantity control with "-" / "+" buttons and a free-typing input.
 * Stores value as a string so users can clear "1" and type "2" directly without getting "12".
 */
import React from 'react';

export function parseQuantityValue(rawValue, maxStock) {
  const parsed = parseInt(String(rawValue), 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  if (maxStock && parsed > maxStock) return maxStock;
  return parsed;
}

export function QuantityStepperInput({ id, value, onChange, maxStock }) {
  const currentNumeric = parseQuantityValue(value, maxStock);

  function handleDecrement() {
    onChange(String(Math.max(1, currentNumeric - 1)));
  }

  function handleIncrement() {
    const limit = maxStock || 99;
    onChange(String(Math.min(limit, currentNumeric + 1)));
  }

  return (
    <div className="qty-stepper">
      <button type="button" className="btn btn-outline btn-qty" onClick={handleDecrement}>
        −
      </button>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        className="input qty-input"
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={() => onChange(String(parseQuantityValue(value, maxStock)))}
      />
      <button type="button" className="btn btn-outline btn-qty" onClick={handleIncrement}>
        +
      </button>
      {maxStock ? <span className="muted" style={{ marginLeft: 4 }}>Max {maxStock}</span> : null}
    </div>
  );
}
