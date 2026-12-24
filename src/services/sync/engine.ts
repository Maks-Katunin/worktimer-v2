import type { DateRange } from '../../domain/calendar';
import type { SyncRepository } from '../../repositories/syncRepository';
import { InvalidSyncData, type Conflict, type RemoteVersion, type SyncTransport } from './protocol';

const PAGE_SIZE = 24;
const MAX_AUTOMATIC_RETRIES = 5;

function transient(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : undefined;
  return [
    'unavailable',
    'deadline-exceeded',
    'aborted',
    'resource-exhausted',
    'cancelled',
  ].includes(String(code));
}

export type SyncStatus =
  | 'local'
  | 'working'
  | 'loading-history'
  | 'offline'
  | 'pending'
  | 'attention'
  | 'error'
  | 'synced';

type Options = {
  local: SyncRepository;
  transport: SyncTransport;
  online: () => boolean;
  changed: () => void;
  status: (status: SyncStatus) => void;
  exclusive: (task: () => Promise<void>) => Promise<void>;
};

export function createSyncEngine({
  local,
  transport,
  online,
  changed,
  status,
  exclusive,
}: Options) {
  let active = false;
  let running = false;
  let requested = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unwatch: (() => void) | undefined;
  let priority: DateRange | undefined;

  function schedule(milliseconds: number) {
    if (!active || timer !== undefined) return;
    if (running && milliseconds === 0) {
      requested = true;
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      void drain();
    }, milliseconds);
  }

  async function upload() {
    for (let index = 0; active && index < 12; index++) {
      const mutation = (await local.pendingResolution()) ?? (await local.prepare());
      if (!active || !mutation) return;
      const receipt = await transport.commit(mutation).catch(async (error: unknown) => {
        if (!active) return;
        if (!(error instanceof InvalidSyncData) && transient(error)) throw error;
        const code =
          typeof error === 'object' && error && 'code' in error
            ? String(error.code)
            : 'invalid-data';
        await local.block(mutation, code);
      });
      if (!active) return;
      if (receipt) {
        await local.complete(mutation, receipt);
        changed();
      }
    }
    if (active) schedule(0);
  }

  async function pass() {
    if (!active || !online()) return;
    status('working');
    await local.seedLegacy();
    if (!active) return;
    let progress = await local.getProgress();
    if (!progress) {
      const lastSequence = await transport.highWater();
      if (!active) return;
      progress = { lastSequence, scanComplete: false };
      const settings = await transport.get('settings');
      if (!active) return;
      if (settings) await local.apply(settings);
      else await local.ensureSettings();
      const profile = await transport.get('profile');
      if (!active) return;
      if (profile) await local.apply(profile);
      await local.setProgress(progress);
      changed();
    }
    await upload();
    if (!active) return;

    if (!progress.scanComplete) {
      status('loading-history');
      const focus = priority;
      const range = JSON.stringify(focus);
      const focused = progress.focus?.range === range ? progress.focus : undefined;
      if (focus && !focused?.done) {
        const first = await transport.listShifts(focused?.cursor, focus, PAGE_SIZE);
        if (!active) return;
        progress = { ...progress, focus: { range, cursor: first.next, done: !first.next } };
        if (await local.applyPage(first.values, progress)) changed();
        if (first.next) {
          schedule(0);
          return;
        }
      }
      if (!active) return;
      const next = await transport.listShifts(progress.cursor, undefined, PAGE_SIZE);
      if (!active) return;
      progress = { ...progress, cursor: next.next, scanComplete: !next.next };
      if (await local.applyPage(next.values, progress)) changed();
      if (!progress.scanComplete) schedule(0);
    }

    const highWater = await transport.highWater();
    if (!active) return;
    if (progress.lastSequence < highWater) {
      const changes = await transport.changes(progress.lastSequence, PAGE_SIZE);
      if (!active) return;
      if (!changes.length)
        throw Object.assign(new Error('Change sequence unavailable.'), { code: 'aborted' });
      const fetched = new Map<string, RemoteVersion>();
      for (const event of changes) {
        if (!active) return;
        if (event.sequence !== progress.lastSequence + 1)
          throw new InvalidSyncData('Non-contiguous change feed.');
        const value = fetched.get(event.key) ?? (await transport.get(event.key));
        if (!active) return;
        if (!value || value.sequence < event.sequence)
          throw new InvalidSyncData('Change target is missing.');
        fetched.set(event.key, value);
        if (await local.apply(value, event.sequence)) changed();
        progress = { ...progress, lastSequence: event.sequence };
      }
      if (progress.lastSequence < highWater) schedule(0);
    }
    const result = await local.diagnostics();
    if (!active) return;
    status(
      result.blocked || result.conflicts
        ? 'attention'
        : !progress.scanComplete
          ? 'loading-history'
          : result.pending
            ? 'pending'
            : progress.lastSequence < highWater
              ? 'working'
              : 'synced',
    );
  }

  async function drain() {
    if (!active || running) return;
    if (!online()) {
      status('offline');
      return;
    }
    requested = false;
    running = true;
    try {
      await exclusive(pass);
      attempts = 0;
    } catch (error) {
      if (!active) return;
      status(online() ? 'error' : 'offline');
      if (online() && transient(error) && attempts < MAX_AUTOMATIC_RETRIES) {
        attempts += 1;
        schedule(500 * 2 ** attempts + Math.random() * 300);
      }
    } finally {
      running = false;
      if (requested) schedule(0);
    }
  }

  return {
    start() {
      if (active) return;
      active = true;
      unwatch = transport.watchChanges(
        () => {
          requested = true;
          schedule(0);
        },
        () => {
          if (active) status(online() ? 'error' : 'offline');
        },
      );
      schedule(0);
    },
    stop() {
      active = false;
      requested = false;
      unwatch?.();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      status('local');
    },
    wake() {
      if (!active) return;
      requested = true;
      attempts = 0;
      schedule(0);
    },
    focus(range?: DateRange) {
      priority = range;
      if (active) schedule(0);
    },
    async resolve(conflict: Conflict, side: 'local' | 'remote') {
      if (!active || !online()) return false;
      const staged = await local.selectConflict(conflict, side);
      if (!staged || !active) return false;
      requested = true;
      schedule(0);
      return true;
    },
    // Tests and non-browser clients can await one scheduler pass without an arbitrary delay.
    drain,
  };
}
