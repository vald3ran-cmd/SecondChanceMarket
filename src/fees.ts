/** Buyer protection: 0,70 € + 5% of the price. Same rule as buyer_fee_cents in the backend (core.py). */
export function buyerFee(price: number): number {
  const cents = Math.round(price * 100);
  return (70 + Math.floor((cents * 5 + 50) / 100)) / 100;
}

export function totalForBuyer(price: number): number {
  return Math.round((price + buyerFee(price)) * 100) / 100;
}
