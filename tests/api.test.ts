import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../backend/src/app';
import { ApplicationFailure } from '@temporalio/common';
import type { AddressInfo } from 'node:net';
import type { SearchResult } from '../shared/types';

const input = { city: 'Delhi', checkIn: '2027-01-01', checkOut: '2027-01-02' };
const result: SearchResult = { best: { hotelId: '1', name: 'Delhi Hotel', price: 1000, supplier: 'A' }, outcomes: [] };
describe('Express API', () => {
  it('validates before starting a workflow', async () => {
    const start = vi.fn();
    await request(createApp(start)).post('/api/search-hotels').send({ ...input, checkOut: input.checkIn }).expect(400);
    expect(start).not.toHaveBeenCalled();
  });
  it('returns the search result and workflow identifier', async () => {
    const start = vi.fn(async () => ({ result: async () => result, cancel: async () => {} }));
    const res = await request(createApp(start)).post('/api/search-hotels').send(input).expect(200);
    expect(res.body.best).toEqual(result.best);
    expect(res.body.workflowId).toMatch(/^hotel-search-/);
    expect(start).toHaveBeenCalledTimes(1);
  });
  it.each([[404, 'NO_HOTELS', 'No hotels found'], [503, 'SUPPLIERS_UNAVAILABLE', 'No hotel rates are available. Please try again.']] as const)('maps workflow failure to HTTP %i', async (status, type, message) => {
    const app = createApp(async () => ({ result: async () => { throw ApplicationFailure.nonRetryable(message, type); }, cancel: async () => {} }));
    const res = await request(app).post('/api/search-hotels').send(input).expect(status);
    expect(res.body.error).toBe(message);
  });
  it('cancels the workflow when the HTTP client disconnects', async () => {
    let started!: () => void;
    const ready = new Promise<void>(r => { started = r; });
    let finish!: (r: SearchResult) => void;
    const pending = new Promise<SearchResult>(r => { finish = r; });
    const cancel = vi.fn(async () => { finish(result); });
    const server = createApp(async () => { started(); return { result: () => pending, cancel }; }).listen(0, '127.0.0.1');
    const controller = new AbortController();
    try {
      if (!server.listening) await new Promise<void>(r => server.once('listening', r));
      const response = fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/search-hotels', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: controller.signal,
      }).catch(() => undefined);
      await ready;
      controller.abort();
      await response;
      await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    } finally { finish(result); server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  });
  it('serves both mock endpoints', async () => {
    for (const supplier of ['A', 'B']) {
      const res = await request(createApp(vi.fn())).get('/supplier' + supplier + '/hotels').query(input).expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toHaveProperty('price');
    }
  });
});
