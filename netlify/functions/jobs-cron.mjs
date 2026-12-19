// Every 15 minutes: basket reminders and email retries.
import { ready } from '../lib/core.mjs';
import { runJobs } from '../lib/jobs.mjs';

export const config = { schedule: '*/15 * * * *' };
export default async () => {
  try { await ready(); await runJobs(); } catch { /* next run retries */ }
  return new Response('ok');
};
