import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App.jsx';

vi.mock('socket.io-client', () => ({
  io: () => ({
    on: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

describe('Hotel Table Manager Frontend', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/staff')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({
            staff: [{ id: 1, name: 'Waiter Arjun', role: 'waiter', on_duty: true }],
          }),
        };
      }
      if (String(url).includes('/api/tables/T1')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({
            table: { id: 1, label: 'T1', qr_link: 'http://localhost:5173/t/T1', status: 'free', seated: false },
          }),
        };
      }
      if (String(url).includes('/api/menu')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({
            items: [
              {
                id: 1,
                name: 'Paneer Tikka',
                description: 'Char-grilled cottage cheese',
                price: '260.00',
                category: 'starters',
                station: 'tandoor',
                stock_quantity: 10,
                blocked: false,
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({}),
      };
    });
  });

  it('renders role chooser on home page', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByText('Choose role')).toBeInTheDocument();
    expect(screen.getByText('Guest')).toBeInTheDocument();
    expect(screen.getByText('Waiter')).toBeInTheDocument();
    expect(screen.getByText('Kitchen Chef')).toBeInTheDocument();
    expect(screen.getByText('Kitchen Helper')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
  });

  it('shows menu and table code gate on /t/T1', async () => {
    render(
      <MemoryRouter initialEntries={['/t/T1']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('Paneer Tikka')).toBeInTheDocument();
    });
    expect(screen.getByText('Enter your table code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('shows staff login screen when unauthenticated on /staff', async () => {
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <App />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Staff Sign In' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    });
  });
});
