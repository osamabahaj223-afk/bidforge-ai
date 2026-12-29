/**
 * Where a real payment company plugs in.
 *
 * Today only the manual provider exists: invoices are records in BidForge, the company pays by bank
 * transfer or any other way agreed outside the app, and the platform owner marks the invoice paid.
 * No card details, payment links or provider keys pass through the app.
 *
 * To add a provider (see docs/billing.md for Saudi options to consider), implement BillingProvider,
 * register it in `billingProviderFor`, add its keys to the environment (never to the repository) and
 * receive its payment webhooks in a new route that verifies the provider's signature before calling
 * `markInvoicePaid`. The rest of the app does not change: plans, limits and invoices stay the same.
 */
export interface InvoiceForCollection {
  invoiceId: string;
  invoiceNumber: string;
  tenantId: string;
  tenantName: string;
  totalSar: string;
  description: string;
  dueAt: string;
}

export interface CollectionResult {
  /** Where the customer pays, when the provider hosts a payment page; null for manual collection. */
  paymentUrl: string | null;
  /** The provider's own reference for the charge, stored on the invoice. */
  providerReference: string | null;
  /** What the screen tells the customer about paying this invoice. */
  instructions: string;
}

export interface BillingProvider {
  readonly id: string;
  /** True while no real money can move (manual mode and providers' test keys). */
  readonly testMode: boolean;
  /** Ask the provider to collect an issued invoice. */
  requestPayment(invoice: InvoiceForCollection): Promise<CollectionResult>;
}

/** Test mode: nothing is charged. The platform owner records each payment by hand. */
export const manualBillingProvider: BillingProvider = {
  id: 'manual',
  testMode: true,
  async requestPayment() {
    return {
      paymentUrl: null,
      providerReference: null,
      instructions: 'Pay by bank transfer as agreed with BidForge AI. The invoice is marked paid once the payment is received.',
    };
  },
};

export function billingProviderFor(id: string | null | undefined): BillingProvider {
  switch (id) {
    case 'manual':
    default:
      return manualBillingProvider;
  }
}
