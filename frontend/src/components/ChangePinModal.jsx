/**
 * ChangePinModal
 * Allows any signed-in staff member (Admin, Waiter, Chef, Helper) to update their own PIN.
 * Calls POST /api/auth/change-pin with current and new PIN.
 */
import React, { useState } from 'react';
import { t } from '../i18n/index.js';
import { apiFetch } from '../api.js';
import { ModalDialog } from './ModalDialog.jsx';

export function ChangePinModal({ token, onClose }) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  async function handlePinChangeSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-pin', {
        method: 'POST',
        token,
        body: { currentPin, newPin },
      });
      setSuccess('PIN updated successfully.');
      setCurrentPin('');
      setNewPin('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalDialog title={t('changePin')} onClose={onClose}>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}
      <form onSubmit={handlePinChangeSubmit}>
        <div className="field">
          <label htmlFor="cur-pin">Current PIN</label>
          <input
            id="cur-pin"
            type="password"
            inputMode="numeric"
            className="input"
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="new-pin">New PIN (4–8 digits)</label>
          <input
            id="new-pin"
            type="password"
            inputMode="numeric"
            className="input"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            required
          />
        </div>
        <div className="row-gap">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            Save PIN
          </button>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
