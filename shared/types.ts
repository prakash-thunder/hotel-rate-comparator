export const suppliers = ['A', 'B'] as const;
export type Supplier = typeof suppliers[number];
export const scenarios = ['normal', 'a-cheaper', 'b-cheaper', 'tie', 'a-fails', 'both-fail', 'a-empty', 'both-empty', 'a-slow', 'a-retries', 'both-slow'] as const;
export type Scenario = typeof scenarios[number];
export interface SearchInput {
  city: string;
  checkIn: string;
  checkOut: string;
  scenario?: Scenario;
}
export interface Hotel { hotelId: string; name: string; price: number }
export interface Offer extends Hotel { supplier: Supplier }
export type SupplierOutcome =
  | { supplier: Supplier; status: 'ok'; hotels: Hotel[] }
  | { supplier: Supplier; status: 'failed' | 'timeout' };
export interface SearchResult { best: Offer; outcomes: SupplierOutcome[] }
