import type { ExecArgs } from '@medusajs/framework/types';
import { flowayDb, migrateFloway } from '../lib/floway-db';
export default async function migrate({container}: ExecArgs) {
  if (process.env.PAYMENT_MODE !== 'disabled' || process.env.NODE_ENV === 'production') throw new Error('M1 local migration only');
  await migrateFloway(flowayDb(container));
  console.log('PASS Floway-owned schema migration');
}
