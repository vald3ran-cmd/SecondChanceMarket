import * as WebBrowser from 'expo-web-browser';
import { api } from './api';
import { Delivery } from './delivery';

export type CheckoutResult = 'paid' | 'pending' | 'expired';

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Opens the Stripe payment page and, when the user comes back, checks the payment.
 * offerId: pay the price of an accepted offer instead of the listing price.
 */
export async function payListing(listingId: string, delivery: Delivery, offerId?: string): Promise<CheckoutResult> {
  const result = await api.createCheckout(listingId, delivery, offerId);
  if (!result.checkout_url) throw new Error('Pagamento non disponibile, riprova');
  await WebBrowser.openBrowserAsync(result.checkout_url);

  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const status = await api.checkPaymentStatus(result.session_id);
      if (status.payment_status === 'paid') return 'paid';
      if (status.status === 'expired') return 'expired';
    } catch {
      // network hiccup: try again
    }
    await sleep(2000);
  }
  return 'pending';
}

export function euro(amount: number | null | undefined): string {
  return `${(amount ?? 0).toFixed(2).replace('.', ',')} €`;
}
