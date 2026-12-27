/**
 * App
 * Defines all client-side routes and role-based access guards:
 * - /          RoleSelectorPage (Guest / Waiter / Chef / Helper / Admin chooser)
 * - /t/:label  GuestOrderingPage (QR table menu, ordering, live status, bill & UPI)
 * - /staff     StaffLoginPage (name + PIN login)
 * - /waiter    WaiterDashboardPage
 * - /chef      ChefKitchenPage
 * - /helper    KitchenHelperPage
 * - /admin     AdminConsolePage
 */
import React, { useState } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import RoleSelectorPage from './pages/RoleSelectorPage.jsx';
import GuestOrderingPage from './pages/GuestOrderingPage.jsx';
import StaffLoginPage from './pages/StaffLoginPage.jsx';
import WaiterDashboardPage from './pages/WaiterDashboardPage.jsx';
import ChefKitchenPage from './pages/ChefKitchenPage.jsx';
import KitchenHelperPage from './pages/KitchenHelperPage.jsx';
import AdminConsolePage from './pages/AdminConsolePage.jsx';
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

  function handleStaffLogin(newToken, newStaff) {
    saveStaffSession(newToken, newStaff);
    setToken(newToken);
    setStaff(newStaff);
    navigate(`/${newStaff.role}`);
  }

  function handleStaffLogout() {
    clearStaffSession();
    setToken(null);
    setStaff(null);
    navigate('/');
  }

  function renderProtectedRolePage(allowedRole, PageComponent) {
    if (!token || !staff) {
      return <StaffLoginPage onLogin={handleStaffLogin} initialRole={allowedRole} />;
    }
    if (staff.role !== allowedRole) {
      return <Navigate to={`/${staff.role}`} replace />;
    }
    return <PageComponent token={token} staff={staff} onLogout={handleStaffLogout} />;
  }

  return (
    <Routes>
      <Route path="/" element={<RoleSelectorPage />} />
      <Route path="/t/:label" element={<GuestOrderingPage />} />
      <Route path="/staff" element={<StaffLoginPage onLogin={handleStaffLogin} />} />
      <Route path="/waiter" element={renderProtectedRolePage('waiter', WaiterDashboardPage)} />
      <Route path="/chef" element={renderProtectedRolePage('chef', ChefKitchenPage)} />
      <Route path="/helper" element={renderProtectedRolePage('helper', KitchenHelperPage)} />
      <Route path="/admin" element={renderProtectedRolePage('admin', AdminConsolePage)} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
