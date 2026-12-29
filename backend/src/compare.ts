import type { Offer, SupplierOutcome } from '../../shared/types';

/** Stable ordering: price, supplier A before B, then lexicographic hotel ID. */
export function cheapest(outcomes: SupplierOutcome[]): Offer | undefined {
  const offers = outcomes.flatMap(o => o.status === 'ok' ? o.hotels.map(h => ({ ...h, supplier: o.supplier })) : []);
  return offers.sort((a, b) => a.price - b.price ||
    (a.supplier < b.supplier ? -1 : a.supplier > b.supplier ? 1 : 0) ||
    (a.hotelId < b.hotelId ? -1 : a.hotelId > b.hotelId ? 1 : 0))[0];
}
