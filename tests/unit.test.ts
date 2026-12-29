import { describe, expect, it } from 'vitest';
import { cheapest } from '../backend/src/compare';
import { mockBehavior } from '../backend/src/suppliers';
import { parseHotels, parseSearch } from '../shared/validation';
import type { Supplier, SupplierOutcome } from '../shared/types';

const ok = (supplier: Supplier, prices: number[]): SupplierOutcome => ({
  supplier, status: 'ok', hotels: prices.map((price, i) => ({ hotelId: String(i), name: 'Hotel ' + i, price })),
});
const failed: SupplierOutcome = { supplier: 'A', status: 'failed' };
describe('deterministic comparison', () => {
  it('selects A when A is cheaper', () => expect(cheapest([ok('A', [500, 200]), ok('B', [300])])).toMatchObject({ supplier: 'A', price: 200 }));
  it('selects B when B is cheaper', () => expect(cheapest([ok('A', [500]), ok('B', [200])])).toMatchObject({ supplier: 'B', price: 200 }));
  it('prefers A on equal rates regardless of input order', () => expect(cheapest([ok('B', [200]), ok('A', [200])])?.supplier).toBe('A'));
  it('uses the available supplier if A fails', () => expect(cheapest([failed, ok('B', [200])])?.supplier).toBe('B'));
  it('returns no offer when both fail', () => expect(cheapest([failed, { supplier: 'B', status: 'failed' }])).toBeUndefined());
  it('uses B if A has no hotels', () => expect(cheapest([ok('A', []), ok('B', [200])])?.supplier).toBe('B'));
  it('returns no offer when both are empty', () => expect(cheapest([ok('A', []), ok('B', [])])).toBeUndefined());
  it('uses a successful result when another times out', () => expect(cheapest([{ supplier: 'A', status: 'timeout' }, ok('B', [200])])?.supplier).toBe('B'));
});
describe('mock behavior and boundary validation', () => {
  it('fails the first two attempts, then succeeds', () => expect([1, 2, 3].map(n => mockBehavior('A', 'a-retries', n).fail)).toEqual([true, true, false]));
  it('has a delay greater than five seconds in timeout scenario', () => expect(mockBehavior('A', 'a-slow', 1).delayMs).toBeGreaterThan(5000));
  it('validates city and dates', () => {
    expect(parseSearch({ city: ' Delhi ', checkIn: '2027-01-01', checkOut: '2027-01-03' }).city).toBe('Delhi');
    for (const [checkIn, checkOut] of [['2027-02-30', '2027-03-02'], ['2027-02-01', '2027-02-01'], ['2027-02-02', '2027-02-01']]) {
      expect(() => parseSearch({ city: 'Delhi', checkIn, checkOut })).toThrow();
    }
    expect(() => parseSearch({ city: '', checkIn: '2027-01-01', checkOut: '2027-01-03' })).toThrow();
  });
  it('rejects unknown scenarios and malformed supplier prices', () => {
    expect(() => parseSearch({ city: 'Delhi', checkIn: '2027-01-01', checkOut: '2027-01-03', scenario: 'other' })).toThrow();
    expect(() => parseHotels([{ hotelId: 'x', name: 'hotel', price: -1 }])).toThrow();
    expect(() => parseHotels([{ hotelId: 'x', name: 'hotel', price: '100' }])).toThrow();
  });
});
