import { AbstractPaymentProvider, ModuleProvider, Modules, PaymentActions } from '@medusajs/framework/utils';
import type { WebhookActionResult } from '@medusajs/framework/types';

// A registered adapter contract, deliberately incapable of creating or settling payments.
// No network client, credentials, simulated success or real payment path.
class DisabledPaymentProvider extends AbstractPaymentProvider {
  static identifier = 'floway-disabled';
  constructor(container: Record<string, unknown>, options: Record<string, unknown>) {
    super(container, options);
  }
  private denied(): never { throw new Error('Floway payments are disabled'); }
  async initiatePayment(): Promise<never> { return this.denied(); }
  async authorizePayment(): Promise<never> { return this.denied(); }
  async capturePayment(): Promise<never> { return this.denied(); }
  async cancelPayment(): Promise<never> { return this.denied(); }
  async deletePayment(): Promise<never> { return this.denied(); }
  async refundPayment(): Promise<never> { return this.denied(); }
  async retrievePayment(): Promise<never> { return this.denied(); }
  async updatePayment(): Promise<never> { return this.denied(); }
  async getPaymentStatus(): Promise<never> { return this.denied(); }
  async getWebhookActionAndData(): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED };
  }
}
export default ModuleProvider(Modules.PAYMENT, { services: [DisabledPaymentProvider] });
