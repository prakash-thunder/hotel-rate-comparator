import 'dotenv/config';
export const temporalAddress = process.env.TEMPORAL_ADDRESS || '127.0.0.1:7233';
export const namespace = process.env.TEMPORAL_NAMESPACE || 'default';
export const taskQueue = process.env.TEMPORAL_TASK_QUEUE || 'hotel-rates';
export const port = Number(process.env.PORT || 3001);
