import * as store from '../db/store.js';
import { handleRegistration } from '../handlers/registration.js';
import { handleAttendance } from '../handlers/attendance.js';
import { handleNoShow, handleReplayWatched } from '../handlers/noShow.js';

const HANDLERS = {
  registration: handleRegistration,
  attended:     handleAttendance,
  no_show:      handleNoShow,
  replay:       handleReplayWatched,
};

const BATCH_PER_TICK = 10;
const LOOP_MS = 1000;

let timer = null;
let ticking = false;

async function runJob(job) {
  let pipeline = null;
  try {
    const loc = await store.getLocation(job.location_id);
    if (!loc || !loc.installed) throw new Error(`location ${job.location_id} not installed`);

    const fn = HANDLERS[job.kind];
    if (!fn) throw new Error(`no handler for kind "${job.kind}"`);

    pipeline = await fn(loc, job.payload);

    await store.completeJob(job.id);
    await store.updateEvent(job.event_id, {
      status:   'ok',
      attempts: job.attempts + 1,
      message:  job.attempts > 0 ? `Succeeded on attempt ${job.attempts + 1}` : '',
      pipeline,
    });
  } catch (err) {
    const attempts = job.attempts + 1;
    const errMsg = err?.message || String(err);
    console.error(`❌ job ${job.id.slice(0, 8)} [${job.location_id}] attempt ${attempts}: ${errMsg}`);

    if (attempts >= job.max_attempts) {
      await store.completeJob(job.id);
      await store.updateEvent(job.event_id, {
        status: 'error', attempts,
        message: `Failed after ${attempts} attempts. Last error: ${errMsg}`,
        pipeline,
      });
    } else {
      const delay = await store.rescheduleJob(job.id, { attempts, lastError: errMsg });
      await store.updateEvent(job.event_id, {
        status: 'retrying', attempts,
        message: `Attempt ${attempts} failed: ${errMsg}. Next retry in ${Math.round(delay / 1000)}s.`,
        pipeline,
      });
    }
  }
}

async function tick() {
  if (ticking) return;           // don't overlap ticks within this instance
  ticking = true;
  try {
    const jobs = await store.claimJobs(BATCH_PER_TICK);
    if (jobs.length) await Promise.all(jobs.map(runJob));
  } catch (e) {
    console.error('queue tick error:', e.message);
  } finally {
    ticking = false;
  }
}

export function startWorker() {
  if (timer) return;
  timer = setInterval(tick, LOOP_MS);
  console.log('🔧 queue worker started (Postgres-backed, SKIP LOCKED)');
}

export function stopWorker() {
  if (timer) { clearInterval(timer); timer = null; }
}
