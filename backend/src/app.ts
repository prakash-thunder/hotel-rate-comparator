import express from 'express';
import { randomUUID } from 'node:crypto';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import type { SearchInput, SearchResult } from '../../shared/types';
import { parseSearch } from '../../shared/validation';
import { supplierRouter } from './suppliers';

export interface SearchHandle { result(): Promise<SearchResult>; cancel(): Promise<unknown> }
export type StartSearch = (input: SearchInput, workflowId: string) => Promise<SearchHandle>;
function failureResponse(error: unknown): { status: number; message: string } {
  let cause = error;
  while (cause instanceof Error) {
    if (cause instanceof ApplicationFailure && cause.type === 'NO_HOTELS') return { status: 404, message: 'No hotels found' };
    if (cause instanceof ApplicationFailure && cause.type === 'SUPPLIERS_UNAVAILABLE') return { status: 503, message: cause.message };
    if (cause instanceof CancelledFailure) return { status: 409, message: 'Search cancelled' };
    cause = cause.cause;
  }
  return { status: 503, message: 'Search service unavailable. Please try again.' };
}

export function createApp(startSearch: StartSearch) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.use('/supplierA', supplierRouter('A'));
  app.use('/supplierB', supplierRouter('B'));
  app.post('/api/search-hotels', async (req, res) => {
    let input;
    try { input = parseSearch(req.body); }
    catch (err) { res.status(400).json({ error: (err as Error).message }); return; }
    const workflowId = 'hotel-search-' + randomUUID();
    let handle: SearchHandle | undefined;
    let disconnected = false;
    let cancellationRequested = false;
    let deadline = false;
    const cancel = () => {
      if (handle && !cancellationRequested) {
        cancellationRequested = true;
        void handle.cancel().catch(err => console.error('Workflow cancellation failed', workflowId, err));
      }
    };
    const onClose = () => {
      if (!res.writableEnded) { disconnected = true; cancel(); }
    };
    res.once('close', onClose);
    // Also bound the HTTP request if Temporal is unavailable or no worker is polling.
    const timer = setTimeout(() => {
      deadline = true;
      cancel();
      if (!disconnected && !res.headersSent) res.status(504).json({ error: 'Search timed out. Please try again.' });
    }, 15_000);
    try {
      handle = await startSearch(input, workflowId);
      if (disconnected || deadline) { cancel(); return; }
      const result = await handle.result();
      if (!disconnected && !deadline) res.json({ ...result, workflowId });
    } catch (err) {
      if (!disconnected && !deadline) {
        const failure = failureResponse(err);
        if (failure.status === 503) console.error('Search failed', workflowId, err);
        res.status(failure.status).json({ error: failure.message });
      }
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
    }
  });
  // JSON errors, including malformed request bodies, stay readable by the frontend.
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err.status === 413 ? 413 : err.status === 400 ? 400 : 500).json({ error: err.status === 413 ? 'Request too large' : err.status === 400 ? 'Invalid JSON request' : 'Unexpected server error' });
  });
  return app;
}
