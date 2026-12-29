import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';
import type { SearchInput, Supplier, Hotel } from '../../shared/types';
import { parseHotels } from '../../shared/validation';

export async function fetchSupplier(supplier: Supplier, input: SearchInput): Promise<Hotel[]> {
  const context = Context.current();
  const base = process.env.SUPPLIER_BASE_URL || 'http://127.0.0.1:3001';
  const url = new URL('/supplier' + supplier + '/hotels', base);
  url.search = new URLSearchParams({
    city: input.city, checkIn: input.checkIn, checkOut: input.checkOut,
    scenario: input.scenario || 'normal', attempt: String(context.info.attempt),
  }).toString();

  // Heartbeats allow Temporal cancellation to reach a pending HTTP request.
  context.heartbeat();
  const heartbeat = setInterval(() => context.heartbeat(), 250);
  try {
    const response = await fetch(url, { signal: context.cancellationSignal });
    if (!response.ok) {
      const message = 'Supplier ' + supplier + ' returned HTTP ' + response.status;
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw ApplicationFailure.nonRetryable(message, 'SUPPLIER_BAD_REQUEST');
      }
      throw ApplicationFailure.retryable(message, 'SUPPLIER_HTTP_ERROR');
    }
    try {
      return parseHotels(await response.json());
    } catch (error) {
      if (context.cancellationSignal.aborted) throw error;
      throw ApplicationFailure.nonRetryable('Malformed supplier response', 'INVALID_SUPPLIER_DATA');
    }
  } catch (error) {
    if (context.cancellationSignal.aborted) await context.cancelled;
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}
