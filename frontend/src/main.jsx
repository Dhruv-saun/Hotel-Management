import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import Guest from './Guest.jsx';
import Staff from './Staff.jsx';
import './style.css';

function Home() {
  return (
    <main className="page">
      <h1>Hotel Table Manager</h1>
      <p>Guests: scan the QR code on your table.</p>
      <p><Link to="/staff">Staff login</Link></p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/t/:label" element={<Guest />} />
      <Route path="/staff" element={<Staff />} />
    </Routes>
  </BrowserRouter>,
);
