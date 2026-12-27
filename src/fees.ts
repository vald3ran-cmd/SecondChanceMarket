/** Buyer protection: 0,50 € + 3% of the price. Same rule as buyer_fee_cents in the backend (core.py). */
export function buyerFee(price: number): number {
  const cents = Math.round(price * 100);
  return (50 + Math.floor((cents * 3 + 50) / 100)) / 100;
}

/** The fee is on the price of the item only, never on shipping. */
export function totalForBuyer(price: number, shippingPrice = 0): number {
  return Math.round((price + buyerFee(price) + shippingPrice) * 100) / 100;
}

/** Sending the seller balance to the bank. Same amounts as in the backend (balance.py) and in the rules. */
export const PAYOUT_NOTE = 'Il bonifico è gratis da 35 € in su; sotto costa 2 €, oppure parte gratis da solo dopo 60 giorni.';

/** Amount typed by hand: accepts the comma of the Italian keyboard. NaN when it is not a number. */
export function parseAmount(text: string): number {
  const clean = text.trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : NaN;
}
