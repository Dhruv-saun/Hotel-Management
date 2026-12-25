/**
 * Payment provider interface.
 * Simulated for the university project / pilot (NOT a valid tax invoice).
 * Swap `SimulatedPaymentProvider` for a real UPI gateway implementation later
 * without changing callers in service.js.
 */

export class SimulatedPaymentProvider {
  name = 'simulated';

  /**
   * @param {{ billId: number, sessionId: number, amount: string|number, mode: 'upi'|'cash'|'card' }} request
   * @returns {Promise<{ success: boolean, provider: string, reference: string, simulated: true, mode: string }>}
   */
  async processPayment(request) {
    const ref = `SIM-${request.mode.toUpperCase()}-${request.billId}-${Date.now()}`;
    return {
      success: true,
      provider: this.name,
      reference: ref,
      simulated: true,
      mode: request.mode,
    };
  }
}

export const defaultPaymentProvider = new SimulatedPaymentProvider();
