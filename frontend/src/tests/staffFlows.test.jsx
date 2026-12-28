import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ChefKitchenPage from '../pages/ChefKitchenPage.jsx';
import KitchenHelperPage from '../pages/KitchenHelperPage.jsx';
import WaiterDashboardPage from '../pages/WaiterDashboardPage.jsx';
import AdminConsolePage from '../pages/AdminConsolePage.jsx';
import { BillReceiptCard } from '../components/BillReceiptCard.jsx';
import { QuantityStepperInput } from '../components/QuantityStepperInput.jsx';

vi.mock('socket.io-client', () => ({
  io: () => ({
    on: vi.fn(),
    off: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

function mockJson(payload) {
  return Promise.resolve({
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => payload,
  });
}

describe('Role dashboard & guest billing frontend flows', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = vi.fn((url) => {
      const u = String(url);
      if (u.includes('/api/chef/queue')) {
        return mockJson({
          orders: [
            {
              id: 42,
              table_label: 'T3',
              station_group: 'tandoor',
              status: 'queued',
              time_quote: 18,
              created_at: new Date().toISOString(),
              is_late: false,
              has_blocked_item: false,
              items: [{ id: 1, name: 'Garlic Naan', quantity: 2, locked: false, blocked: false }],
            },
          ],
        });
      }
      if (u.includes('/api/menu')) {
        return mockJson({ items: [] });
      }
      if (u.includes('/api/helper/requests')) {
        return mockJson({
          requests: [
            {
              id: 7,
              message: 'Chop onions',
              status: 'open',
              requested_by_name: 'Chef Vikram (Tandoor)',
              accepted_by_name: null,
              created_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (u.includes('/api/helper/ready')) {
        return mockJson({
          orders: [
            {
              id: 11,
              table_label: 'T2',
              station_group: 'general',
              status: 'ready',
              handed_off_at: null,
              items: [{ id: 5, name: 'Dal Makhani', quantity: 1 }],
            },
          ],
        });
      }
      if (u.includes('/api/waiter/calls')) {
        return mockJson({
          calls: [{ id: 3, table_label: 'T5', escalated: true, created_at: new Date().toISOString() }],
        });
      }
      if (u.includes('/api/tables')) {
        return mockJson({
          tables: [
            {
              id: 1,
              label: 'T1',
              qr_link: 'http://localhost:5173/t/T1',
              dashboard_status: 'free',
              open_session: null,
              orders: [],
              bill: null,
              running_total: '0.00',
              has_escalated_call: false,
              can_admin_close: false,
              close_blocked_reason: 'No open session.',
            },
          ],
        });
      }
      if (u.includes('/api/admin/payments')) {
        return mockJson({
          payments: [
            {
              id: 1,
              table_label: 'T2',
              amount: '450.00',
              mode: 'cash',
              collected_by_name: 'Waiter Meera',
              collected_by_role: 'waiter',
              reference: 'SIM-CASH-1',
              simulated: true,
              paid_at: new Date().toISOString(),
            },
            {
              id: 2,
              table_label: 'T4',
              amount: '600.00',
              mode: 'upi',
              collected_by_name: null,
              collected_by_role: null,
              reference: 'SIM-UPI-2',
              simulated: true,
              paid_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (u.includes('/api/admin/alerts')) {
        return mockJson({ empty_items: [], escalated_calls: [] });
      }
      if (u.includes('/api/staff')) {
        return mockJson({ staff: [] });
      }
      if (u.includes('/api/admin/stations')) {
        return mockJson({ stations: [], assignments: [] });
      }
      return mockJson({});
    });
  });

  it('renders Chef queue tickets and Call Helpers tab', async () => {
    render(
      <MemoryRouter>
        <ChefKitchenPage
          token="t"
          staff={{ id: 1, name: 'Chef Vikram (Tandoor)', role: 'chef' }}
          onLogout={vi.fn()}
        />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Garlic Naan')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Call Helpers/i })[0]);
    await waitFor(() => expect(screen.getAllByText('Chop onions').length).toBeGreaterThanOrEqual(2));
  });

  it('renders Helper prep requests and ready tickets', async () => {
    render(
      <MemoryRouter>
        <KitchenHelperPage
          token="t"
          staff={{ id: 9, name: 'Helper Deepak', role: 'helper' }}
          onLogout={vi.fn()}
        />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Chop onions')).toBeInTheDocument());
    expect(screen.getByText('Dal Makhani')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept Task' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Handed to waiter' })).toBeInTheDocument();
  });

  it('renders Waiter help calls, ready delivery, and free table seat button', async () => {
    render(
      <MemoryRouter>
        <WaiterDashboardPage
          token="t"
          staff={{ id: 4, name: 'Waiter Meera', role: 'waiter' }}
          onLogout={vi.fn()}
        />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Mark delivered' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Seat table' })).toBeInTheDocument();
  });

  it('renders Admin Payments tab with Collected By and Cash held by staff', async () => {
    render(
      <MemoryRouter>
        <AdminConsolePage
          token="t"
          staff={{ id: 13, name: 'Admin', role: 'admin' }}
          onLogout={vi.fn()}
        />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('Free tables')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Payments/i })[0]);
    await waitFor(() => expect(screen.getByText('Cash held by staff')).toBeInTheDocument());
    expect(screen.getAllByText('Waiter Meera').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Online (Direct)')).toBeInTheDocument();
  });

  it('renders itemized BillReceiptCard with Download Receipt and Grand Total', () => {
    render(
      <BillReceiptCard
        tableLabel="T1"
        session={{ id: 9 }}
        orders={[
          {
            id: 1,
            status: 'served',
            items: [{ id: 1, name: 'Paneer Tikka', quantity: 2, unit_price: '260.00', special_note: 'spicy' }],
          },
        ]}
        bill={null}
        runningTotal="520.00"
        paymentMode="upi"
        onChangePaymentMode={vi.fn()}
        onRequestBill={vi.fn()}
        onPayUpi={vi.fn()}
        paidWaitingForFood={false}
      />
    );
    expect(screen.getByText('Paneer Tikka')).toBeInTheDocument();
    expect(screen.getAllByText('₹520.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Download Receipt/i })).toBeInTheDocument();
  });

  it('allows clearing and typing 2 directly in QuantityStepperInput', () => {
    const onChange = vi.fn();
    render(<QuantityStepperInput id="qty" value="1" onChange={onChange} maxStock={10} />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith('');
    fireEvent.change(input, { target: { value: '2' } });
    expect(onChange).toHaveBeenCalledWith('2');
  });
});
