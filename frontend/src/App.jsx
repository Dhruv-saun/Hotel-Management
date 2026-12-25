import React, { useState } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Guest from './pages/Guest.jsx';
import StaffLogin from './pages/StaffLogin.jsx';
import Waiter from './pages/Waiter.jsx';
import Chef from './pages/Chef.jsx';
import Helper from './pages/Helper.jsx';
import Admin from './pages/Admin.jsx';
import {
  getStaffToken,
  getStaffUser,
  saveStaffSession,
  clearStaffSession,
} from './api.js';

export default function App() {
  const [token, setToken] = useState(() => getStaffToken());
  const [staff, setStaff] = useState(() => getStaffUser());
  const navigate = useNavigate();

  function handleLogin(newToken, newStaff) {
    saveStaffSession(newToken, newStaff);
    setToken(newToken);
    setStaff(newStaff);
    navigate(`/${newStaff.role}`);
  }

  function handleLogout() {
    clearStaffSession();
    setToken(null);
    setStaff(null);
    navigate('/');
  }

  function renderRole(allowedRole, Component) {
    if (!token || !staff) {
      return <StaffLogin onLogin={handleLogin} initialRole={allowedRole} />;
    }
    if (staff.role !== allowedRole) {
      return <Navigate to={`/${staff.role}`} replace />;
    }
    return <Component token={token} staff={staff} onLogout={handleLogout} />;
  }

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/t/:label" element={<Guest />} />
      <Route path="/staff" element={<StaffLogin onLogin={handleLogin} />} />
      <Route path="/waiter" element={renderRole('waiter', Waiter)} />
      <Route path="/chef" element={renderRole('chef', Chef)} />
      <Route path="/helper" element={renderRole('helper', Helper)} />
      <Route path="/admin" element={renderRole('admin', Admin)} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
