import { ActivityCancellationType, ApplicationFailure, CancellationScope, isCancellation, proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities';
import type { SearchInput, SearchResult, Supplier, SupplierOutcome } from '../../shared/types';
import { cheapest } from './compare';

export const SUPPLIER_DEADLINE_MS = 5000;
const { fetchSupplier } = proxyActivities<typeof activities>({
  startToCloseTimeout: '8 seconds',
  scheduleToCloseTimeout: '12 seconds',
  heartbeatTimeout: '2 seconds',
  cancellationType: ActivityCancellationType.TRY_CANCEL,
  retry: { maximumAttempts: 3, initialInterval: '250 milliseconds', backoffCoefficient: 2, maximumInterval: '1 second' },
});

async function getRates(supplier: Supplier, input: SearchInput): Promise<SupplierOutcome> {
  const parent = CancellationScope.current();
  try {
    const hotels = await CancellationScope.withTimeout(SUPPLIER_DEADLINE_MS, () => fetchSupplier(supplier, input));
    return { supplier, status: 'ok', hotels };
  } catch (error) {
    // Never convert a user's workflow cancellation into a partial success.
    if (parent.consideredCancelled) throw error;
    return { supplier, status: isCancellation(error) ? 'timeout' : 'failed' };
  }
}

export async function searchHotels(input: SearchInput): Promise<SearchResult> {
  const outcomes = await Promise.all([getRates('A', input), getRates('B', input)]);
  const best = cheapest(outcomes);
  if (best) return { best, outcomes };
  if (outcomes.every(o => o.status === 'ok')) {
    throw ApplicationFailure.nonRetryable('No hotels found', 'NO_HOTELS');
  }
  throw ApplicationFailure.nonRetryable('No hotel rates are available. Please try again.', 'SUPPLIERS_UNAVAILABLE');
}
