/**
 * PageHeader
 * Top navigation header used on Guest ordering, Home role selector, and Staff login pages.
 * Shows the brand mark ("H"), optional table badge pill (e.g. "T1"), and action buttons.
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n/index.js';
import { ChangePinModal } from './ChangePinModal.jsx';

export function PageHeader({ title, subtitle, staff, onLogout, token, tableBadge, children }) {
  const [showPinModal, setShowPinModal] = useState(false);

  return (
    <>
      <header className="app-header">
        <div className="app-header-left">
          <Link to="/" className="brand-mark" aria-label="Home">H</Link>
          {tableBadge ? (
            <div className="table-pill-header">
              <span className="table-pill-code">{tableBadge}</span>
              <span>{subtitle || title}</span>
            </div>
          ) : (
            <div>
              <h1>{title}</h1>
              {subtitle && <div className="subtitle">{subtitle}</div>}
            </div>
          )}
        </div>
        <div className="header-actions">
          {children}
          {staff && token && (
            <button type="button" className="btn btn-header" onClick={() => setShowPinModal(true)}>
              {t('changePin')}
            </button>
          )}
          {onLogout ? (
            <button type="button" className="btn btn-header" onClick={onLogout}>
              {t('logout')}
            </button>
          ) : (
            <Link to="/" className="btn btn-header">
              {t('backHome')}
            </Link>
          )}
        </div>
      </header>
      {showPinModal && <ChangePinModal token={token} onClose={() => setShowPinModal(false)} />}
    </>
  );
}
