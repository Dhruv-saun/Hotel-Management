/**
 * ModalDialog
 * Accessible overlay dialog box with backdrop blur, title bar, and close button.
 * Used for dish details, cart checkout, editing order items, rejecting orders, and PIN changes.
 */
import React from 'react';

export function ModalDialog({ title, onClose, children, large = false }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className={`modal ${large ? 'modal-lg' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{title}</h2>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
