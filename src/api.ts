import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

async function getToken(): Promise<string | null> {
  return AsyncStorage.getItem('token');
}

async function request(path: string, options: RequestInit = {}) {
  const token = await getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  // Il server (Render Free) può impiegare fino a ~1 minuto a svegliarsi:
  // timeout ampio, così la richiesta non resta appesa per sempre.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/api${path}`, { ...options, headers, signal: controller.signal });
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Il server non risponde, riprova tra poco' : 'Connessione non riuscita');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Errore sconosciuto' }));
    throw Object.assign(new Error(err.detail || `Errore ${res.status}`), { status: res.status });
  }
  return res.json();
}

export const api = {
  // Auth
  register: (data: {
    name: string;
    email: string;
    password: string;
    paese?: string;
    citta?: string;
    latitude?: number;
    longitude?: number;
    regione?: string;
    provincia?: string;
    accepted_privacy: boolean;
    accepted_rules: boolean;
  }) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data: { email: string; password: string }) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  getMe: () => request('/auth/me'),
  verifyEmail: (token: string) =>
    request(`/auth/verify-email?token=${token}`, { method: 'POST' }),
  resendVerification: () =>
    request('/auth/resend-verification', { method: 'POST' }),
  forgotPassword: (email: string) =>
    request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (token: string, new_password: string) =>
    request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, new_password }) }),

  // Users
  updateLocation: (data: {
    latitude: number;
    longitude: number;
    neighborhood?: string;
    paese?: string;
    citta?: string;
    regione?: string;
    provincia?: string;
  }) => request('/users/location', { method: 'PUT', body: JSON.stringify(data) }),
  updateAvatar: (avatar: string) =>
    request('/users/avatar', { method: 'PUT', body: JSON.stringify({ avatar }) }),
  getUser: (id: string) => request(`/users/${id}`),
  deleteAccount: () => request('/users/me', { method: 'DELETE' }),
  getUserRatings: (userId: string) => request(`/users/${userId}/ratings`),
  getEarnings: () => request('/users/me/earnings'),
  getBalance: () => request('/users/me/balance'),
  withdrawBalance: (fee: number) => request('/users/me/payout', { method: 'POST', body: JSON.stringify({ fee }) }),

  // Stripe Connect (seller payouts)
  connectOnboard: () => request('/stripe/connect/onboard', { method: 'POST' }),
  connectStatus: () => request('/stripe/connect/status'),
  connectDashboard: () => request('/stripe/connect/dashboard', { method: 'POST' }),

  // Macro Areas (kept for backwards compatibility)
  getMacroAreas: () => request('/macro-areas'),

  // Listings
  getListings: (params?: Record<string, any>) => {
    const qs = params ? '?' + new URLSearchParams(
      Object.entries(params).filter(([_, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])
    ).toString() : '';
    return request(`/listings${qs}`);
  },
  getListing: (id: string) => request(`/listings/${id}`),
  createListing: (data: any) =>
    request('/listings', { method: 'POST', body: JSON.stringify(data) }),
  updateListing: (id: string, data: any) =>
    request(`/listings/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteListing: (id: string) =>
    request(`/listings/${id}`, { method: 'DELETE' }),

  // Stripe Checkout (offer_id: pay the price of an accepted offer). buyer_fee_shown: this app shows the total with the fee.
  createCheckout: (listing_id: string, delivery: 'pickup' | 'shipping', offer_id?: string) =>
    request('/checkout/create', { method: 'POST', body: JSON.stringify({ listing_id, delivery, offer_id, buyer_fee_shown: true }) }),
  checkPaymentStatus: (session_id: string) =>
    request(`/checkout/status/${session_id}`),

  // Transactions (payment held by SCM until the handover)
  getTransactions: () => request('/transactions'),
  getTransaction: (id: string) => request(`/transactions/${id}`),
  handOver: (id: string) => request(`/transactions/${id}/handover`, { method: 'POST' }),
  shipParcel: (id: string, carrier: string, tracking_code: string) =>
    request(`/transactions/${id}/ship`, { method: 'POST', body: JSON.stringify({ carrier, tracking_code }) }),
  confirmPickup: (id: string) => request(`/transactions/${id}/confirm`, { method: 'POST' }),
  openDispute: (id: string, reason: string, description: string) =>
    request(`/transactions/${id}/dispute`, { method: 'POST', body: JSON.stringify({ reason, description }) }),

  // Chats
  getChats: () => request('/chats?without_offers=true'),
  getChat: (id: string) => request(`/chats/${id}`),
  openListingChat: (listingId: string) => request(`/listings/${listingId}/chat`, { method: 'POST' }),
  sendMessage: (chatId: string, text: string) =>
    request(`/chats/${chatId}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),

  // Offers
  getOffers: () => request('/offers'),
  makeOffer: (listingId: string, amount: number) =>
    request(`/listings/${listingId}/offers`, { method: 'POST', body: JSON.stringify({ amount }) }),
  acceptOffer: (offerId: string) => request(`/offers/${offerId}/accept`, { method: 'POST' }),
  rejectOffer: (offerId: string) => request(`/offers/${offerId}/reject`, { method: 'POST' }),
  withdrawOffer: (offerId: string) => request(`/offers/${offerId}/withdraw`, { method: 'POST' }),

  // Push notifications
  registerPushToken: (token: string) =>
    request('/users/push-token', { method: 'POST', body: JSON.stringify({ token }) }),
  removePushToken: (token: string) =>
    request('/users/push-token', { method: 'DELETE', body: JSON.stringify({ token }) }),

  // Categories
  getCategories: () => request('/categories'),

  // Admin
  getAdminUsers: () => request('/admin/users'),
  deleteAdminUser: (id: string) => request(`/admin/users/${id}`, { method: 'DELETE' }),
  getAdminReports: () => request('/admin/reports'),
  updateReport: (reportId: string, status: string) =>
    request(`/admin/reports/${reportId}?status=${status}`, { method: 'PUT' }),
  getAdminListings: () => request('/admin/listings'),
  deleteAdminListing: (id: string) => request(`/admin/listings/${id}`, { method: 'DELETE' }),

  // Reports
  createReport: (data: { reported_type: string; reported_id: string; reason: string; description?: string }) =>
    request('/reports', { method: 'POST', body: JSON.stringify(data) }),

  blockUser: (id: string) => request(`/users/${id}/block`, { method: 'POST' }),
  unblockUser: (id: string) => request(`/users/${id}/block`, { method: 'DELETE' }),
  getBlockedUsers: () => request('/users/me/blocked'),

  // Ratings
  createRating: (data: { transaction_id: string; rating: number; comment?: string }) =>
    request('/ratings', { method: 'POST', body: JSON.stringify(data) }),
  canRateTransaction: (transactionId: string) =>
    request(`/transactions/${transactionId}/can-rate`),

  // Valuations
  createValuationCheckout: (data: {
    images: string[];
    category: string;
    dating: string;
    condition: string;
    description: string;
    brand?: string;
    origin_url: string;
  }) => request('/valuations/create-checkout', { method: 'POST', body: JSON.stringify(data) }),
  checkValuationStatus: (sessionId: string, valuationId: string) =>
    request(`/valuations/status/${sessionId}?valuation_id=${valuationId}`),
  getValuations: () => request('/valuations'),
  getValuation: (id: string) => request(`/valuations/${id}`),
  sendValuationMessage: (valuationId: string, text: string) =>
    request(`/valuations/${valuationId}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),
  getAdminValuations: () => request('/admin/valuations'),
  completeValuation: (valuationId: string, estimatedValue: number, operatorNotes: string) =>
    request(`/valuations/${valuationId}/complete?estimated_value=${estimatedValue}&operator_notes=${encodeURIComponent(operatorNotes)}`, { method: 'PUT' }),
};