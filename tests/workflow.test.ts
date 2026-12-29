import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { CancelledFailure } from '@temporalio/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createApp } from '../backend/src/app';
import * as activities from '../backend/src/activities';
import type { searchHotels } from '../backend/src/workflows';
import type { Scenario, SearchInput } from '../shared/types';

let env: TestWorkflowEnvironment;
let server: Server;
let worker: Worker;
let workerRun: Promise<void>;
const taskQueue = 'hotel-rates-test-' + randomUUID();
let slowActivitiesStarted = 0;
const input = (scenario: Scenario): SearchInput => ({ city: 'Delhi', checkIn: '2027-01-01', checkOut: '2027-01-02', scenario });

beforeAll(async () => {
  // Real Temporal service and real HTTP activities; local test server uses wall clock
  // instead of skipping time while HTTP responses are pending.
  env = await TestWorkflowEnvironment.createLocal(
    process.env.TEMPORAL_TEST_SERVER_PATH ? { server: { executable: { type: 'existing-path', path: process.env.TEMPORAL_TEST_SERVER_PATH } } } : {}
  );
  server = createApp(async (args, workflowId) => env.client.workflow.start<typeof searchHotels>('searchHotels', {
    taskQueue, workflowId, args: [args],
  })).listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(r => server.once('listening', r));
  process.env.SUPPLIER_BASE_URL = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  worker = await Worker.create({
    connection: env.nativeConnection, taskQueue,
    activities: {
      fetchSupplier: (...args: Parameters<typeof activities.fetchSupplier>) => {
        if (args[1].scenario === 'both-slow') slowActivitiesStarted++;
        return activities.fetchSupplier(...args);
      },
    },
    workflowsPath: require.resolve('../backend/src/workflows.ts'),
    maxHeartbeatThrottleInterval: '500 milliseconds', defaultHeartbeatThrottleInterval: '500 milliseconds',
  });
  workerRun = worker.run();
});
afterAll(async () => {
  if (worker) { worker.shutdown(); await workerRun; }
  if (server) { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  if (env) await env.teardown();
  delete process.env.SUPPLIER_BASE_URL;
});
const start = (scenario: Scenario) => env.client.workflow.start<typeof searchHotels>('searchHotels', {
  taskQueue, workflowId: randomUUID(), args: [input(scenario)], workflowExecutionTimeout: '20 seconds',
});

describe('Temporal workflow with mock supplier HTTP endpoints', () => {
  it.each([['a-cheaper', 'A'], ['b-cheaper', 'B'], ['tie', 'A'], ['a-fails', 'B'], ['a-empty', 'B']] as const)('%s returns supplier %s', async (scenario, supplier) => {
    const result = await (await start(scenario)).result();
    expect(result.best.supplier).toBe(supplier);
    if (scenario === 'a-fails') expect(result.outcomes[0].status).toBe('failed');
    if (scenario === 'a-empty') expect(result.outcomes[0]).toMatchObject({ status: 'ok', hotels: [] });
  });
  it('both fail: reports suppliers unavailable', async () => {
    await expect((await start('both-fail')).result()).rejects.toMatchObject({ cause: { type: 'SUPPLIERS_UNAVAILABLE' } });
  });
  it('both empty: reports No hotels found', async () => {
    await expect((await start('both-empty')).result()).rejects.toMatchObject({ cause: { type: 'NO_HOTELS', message: 'No hotels found' } });
  });
  it('slow supplier is cancelled at the deadline; B is returned', async () => {
    const started = Date.now();
    const handle = await start('a-slow');
    const result = await handle.result();
    expect(result.best.supplier).toBe('B');
    expect(result.outcomes[0].status).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(10_000);
    const history = await handle.fetchHistory();
    expect(history.events?.some(e => e.activityTaskCancelRequestedEventAttributes)).toBe(true);
  });
  it('A fails twice and is retried successfully inside the deadline', async () => {
    const handle = await start('a-retries');
    const result = await handle.result();
    expect(result.best.supplier).toBe('A');
    const history = await handle.fetchHistory();
    expect(history.events?.some(e => e.activityTaskStartedEventAttributes?.attempt === 3)).toBe(true);
  });
  it('cancels gracefully while both supplier activities are running', async () => {
    const handle = await start('both-slow');
    // Wait until both real HTTP activities have started.
    await expect.poll(() => slowActivitiesStarted, { timeout: 4000 }).toBe(2);
    await handle.cancel();
    await expect(handle.result()).rejects.toMatchObject({ cause: expect.any(CancelledFailure) });
    expect((await handle.describe()).status.name).toBe('CANCELLED');
  });
  it('returns a real search result through the Express API', async () => {
    const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/search-hotels', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input('b-cheaper')),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ best: { supplier: 'B', price: 3900 } });
  });
});
