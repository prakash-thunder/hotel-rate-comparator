import { scenarios, type SearchInput, type Hotel } from './types';

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseSearch(value: unknown): SearchInput {
  if (!value || typeof value !== 'object') throw new Error('Provide a search request.');
  const { city, checkIn, checkOut, scenario } = value as Record<string, unknown>;
  if (typeof city !== 'string' || !city.trim() || city.trim().length > 100) throw new Error('Enter a valid city (1–100 characters).');
  if (!isDate(checkIn) || !isDate(checkOut) || checkOut <= checkIn) throw new Error('Check-out must be after a valid check-in date.');
  if (scenario !== undefined && !scenarios.includes(scenario as never)) throw new Error('Unknown demo scenario.');
  return { city: city.trim(), checkIn, checkOut, ...(scenario === undefined ? {} : { scenario: scenario as SearchInput['scenario'] }) };
}

export function parseHotels(value: unknown): Hotel[] {
  if (!Array.isArray(value) || !value.every(h => h && typeof h.hotelId === 'string' && h.hotelId &&
      typeof h.name === 'string' && h.name && Number.isSafeInteger(h.price) && h.price >= 0)) {
    throw new Error('Invalid supplier response');
  }
  return value.map(({ hotelId, name, price }) => ({ hotelId, name, price }));
}
