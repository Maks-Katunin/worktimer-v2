const savedAt = '2026-12-09T14:00:00Z';
const clockIn = { date: '2026-12-09', time: '06:00' };
const clockOut = { date: '2026-12-09', time: '14:00' };
const context = { type: 'personal' };
const rule = { id: 'personal-rounding', version: 1, mode: 'nearest', intervalMinutes: 15 };

export const legacyEntry = {
  id: 'legacy-entry',
  createdAt: savedAt,
  updatedAt: savedAt,
  schemaVersion: 1,
  revision: 3,
  contextKey: 'personal',
  context,
  workDate: clockIn.date,
  start: clockIn,
  end: clockOut,
  startDateTime: '2026-12-09T06:00:00Z',
  endDateTime: savedAt,
  timezone: 'Europe/London',
  shiftDurationMinutes: 480,
  totalBreakMinutes: 45,
  paidBreakMinutes: 30,
  unpaidBreakMinutes: 15,
  actualWorkMinutes: 435,
  creditedWorkMinutes: 465,
  roundedWorkMinutes: 465,
  roundingDifferenceMinutes: 0,
  calculationRuleId: rule.id,
  calculationRuleVersion: rule.version,
  calculationRuleSnapshot: rule,
};

export const phase1Fixtures = {
  entry: legacyEntry,
  breaks: [
    { id: 'legacy-break-1', name: 'Coffee', durationMinutes: 30, sortOrder: 0, isPaid: true },
    { id: 'legacy-break-2', name: 'Lunch', durationMinutes: 15, sortOrder: 1, isPaid: false },
  ],
  note: 'Existing private note',
  user: {
    language: 'en',
    theme: 'dark',
    durationFormat: 'hoursMinutes',
    weekStart: 1,
    timezone: 'Europe/London',
    rule,
  },
  defaults: {
    startTime: '06:00',
    endTime: '14:00',
    endDayOffset: 0,
    breaks: [{ name: 'Coffee', durationMinutes: 30, isPaid: true }],
  },
};

export function seedPhase1Database({
  name,
  fixtures,
}: {
  name: string;
  fixtures: typeof phase1Fixtures;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      const entries = db.createObjectStore('entries', { keyPath: 'id' });
      entries.createIndex('byContextDate', ['contextKey', 'workDate', 'startDateTime']);
      const breaks = db.createObjectStore('breaks', { keyPath: 'id' });
      breaks.createIndex('byEntry', 'entryId');
      const notes = db.createObjectStore('notes', { keyPath: 'id' });
      notes.createIndex('byEntry', 'entryId', { unique: true });
      const user = db.createObjectStore('userPreferences');
      const preferences = db.createObjectStore('contextPreferences');
      const { entry, note } = fixtures;
      entries.put(entry);
      entries.put({ ...entry, id: 'legacy-archived', archivedAt: entry.updatedAt });
      const stamp = {
        entryId: entry.id,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        schemaVersion: 1,
        revision: 1,
      };
      for (const item of fixtures.breaks) breaks.put({ ...stamp, ...item });
      notes.put({ ...stamp, id: 'legacy-note', text: note, visibility: 'private' });
      user.put(fixtures.user, 'local');
      preferences.put(fixtures.defaults, 'personal');
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
}
