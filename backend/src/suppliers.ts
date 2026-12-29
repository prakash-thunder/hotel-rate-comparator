import { Router } from 'express';
import { setTimeout as delay } from 'node:timers/promises';
import type { Hotel, Scenario, Supplier } from '../../shared/types';
import { parseSearch } from '../../shared/validation';

export function mockBehavior(supplier: Supplier, scenario: Scenario, attempt: number) {
  const a = supplier === 'A';
  return {
    delayMs: (scenario === 'both-slow' || (a && scenario === 'a-slow')) ? 12_000 : a ? 150 : 300,
    fail: scenario === 'both-fail' || (a && (scenario === 'a-fails' || (scenario === 'a-retries' && attempt < 3))),
    empty: scenario === 'both-empty' || (a && scenario === 'a-empty'),
    price: scenario === 'tie' ? 4200 : scenario === 'b-cheaper' ? (a ? 5100 : 3900) : (a ? 3900 : 5100),
  };
}

export function supplierRouter(supplier: Supplier) {
  const router = Router();
  router.get('/hotels', async (req, res) => {
    let input;
    try { input = parseSearch(req.query); }
    catch (err) { res.status(400).json({ error: (err as Error).message }); return; }
    const attempt = Number(req.query.attempt ?? 1);
    const behavior = mockBehavior(supplier, input.scenario || 'normal', attempt);
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      await delay(behavior.delayMs, undefined, { signal: controller.signal });
      if (behavior.fail) { res.status(503).json({ error: 'Mock supplier unavailable' }); return; }
      if (behavior.empty) { res.json([]); return; }
      const hotels: Hotel[] = [
        { hotelId: 'central', name: input.city + ' Central Hotel', price: behavior.price },
        { hotelId: 'garden', name: input.city + ' Garden Suites', price: behavior.price + 1800 },
      ];
      res.json(hotels);
    } catch (err) {
      if (!controller.signal.aborted && !res.headersSent) res.status(500).json({ error: 'Supplier error' });
    } finally { res.off('close', onClose); }
  });
  return router;
}
