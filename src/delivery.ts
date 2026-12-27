import { parseAmount } from './fees';

export type Delivery = 'pickup' | 'shipping';

/** Listings from before shipping existed have none of these fields: pickup only. */
export type DeliveryOptions = { pickup?: boolean; shipping?: boolean; shipping_price?: number };

export const canPickUp = (o: DeliveryOptions) => o.pickup !== false;
export const shippingCost = (o: DeliveryOptions, delivery: Delivery) => (delivery === 'shipping' ? o.shipping_price ?? 0 : 0);

/** What the seller is typing in the "Consegna" section. */
export type DeliveryForm = { pickup: boolean; shipping: boolean; shippingPrice: string };
export const EMPTY_DELIVERY: DeliveryForm = { pickup: true, shipping: false, shippingPrice: '' };

/** Message to show, or null when the section is filled in correctly. */
export function deliveryError(form: DeliveryForm): string | null {
  if (!form.pickup && !form.shipping) return 'Scegli almeno un modo di consegna.';
  if (!form.shipping) return null;
  const cost = parseAmount(form.shippingPrice);
  return cost >= 0 && cost <= 200 ? null : 'Inserisci il costo di spedizione, da 0 a 200 €.';
}

export function deliveryPayload(form: DeliveryForm) {
  return {
    pickup: form.pickup, shipping: form.shipping,
    shipping_price: form.shipping ? parseAmount(form.shippingPrice) : 0,
  };
}
