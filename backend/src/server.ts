import { Client, Connection } from '@temporalio/client';
import { createApp } from './app';
import { namespace, port, taskQueue, temporalAddress } from './config';
import type { searchHotels } from './workflows';

async function main() {
  const connection = await Connection.connect({ address: temporalAddress });
  const client = new Client({ connection, namespace });
  const app = createApp((input, workflowId) => client.workflow.start<typeof searchHotels>('searchHotels', {
    taskQueue, workflowId, args: [input], workflowExecutionTimeout: '20 seconds',
  }));
  const server = app.listen(port, () => console.log('Hotel API listening on http://localhost:' + port));
  const shutdown = () => server.close(() => { void connection.close(); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
main().catch(err => { console.error(err); process.exitCode = 1; });
