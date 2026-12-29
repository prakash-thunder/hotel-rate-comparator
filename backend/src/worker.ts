import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities';
import { namespace, taskQueue, temporalAddress } from './config';

async function main() {
  const connection = await NativeConnection.connect({ address: temporalAddress });
  try {
    const worker = await Worker.create({
      connection, namespace, taskQueue, activities,
      workflowsPath: require.resolve('./workflows.ts'),
      maxHeartbeatThrottleInterval: '500 milliseconds',
      defaultHeartbeatThrottleInterval: '500 milliseconds',
    });
    console.log('Temporal worker polling ' + taskQueue);
    await worker.run();
  } finally { await connection.close(); }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
