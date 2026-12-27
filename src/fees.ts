/** Buyer protection: 0,70 € + 5% of the price. Same rule as buyer_fee_cents in the backend (core.py). */
export function buyerFee(price: number): number {
  const cents = Math.round(price * 100);
  return (70 + Math.floor((cents * 5 + 50) / 100)) / 100;
}

/** The fee is on the price of the item only, never on shipping. */
export function totalForBuyer(price: number, shippingPrice = 0): number {
  return Math.round((price + buyerFee(price) + shippingPrice) * 100) / 100;
}

/** Amount typed by hand: accepts the comma of the Italian keyboard. NaN when it is not a number. */
export function parseAmount(text: string): number {
  const clean = text.trim().replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : NaN;
}
