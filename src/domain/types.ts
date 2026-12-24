export type Context = { type: 'personal' } | { type: 'team'; teamId: string; membershipId: string };
export const PERSONAL: Context = { type: 'personal' };
export const contextKey = (context: Context) =>
  context.type === 'personal' ? 'personal' : `team:${context.teamId}`;

export type RoundingMode = 'none' | 'nearest' | 'down' | 'up';
export interface CalculationRule {
  id: string;
  version: number;
  mode: RoundingMode;
  intervalMinutes: number;
}

export const INITIAL_RULE: CalculationRule = {
  id: 'personal-rounding',
  version: 1,
  mode: 'nearest',
  intervalMinutes: 15,
};

export type Occurrence = 'earlier' | 'later';
export interface LocalTime {
  date: string;
  time: string;
  occurrence?: Occurrence;
}

export interface Entity {
  id: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1 | 2;
  revision: number;
}

export interface Calculation {
  shiftDurationMinutes: number;
  totalBreakMinutes: number;
  actualWorkMinutes: number;
  roundedWorkMinutes: number;
  roundingDifferenceMinutes: number;
}

export interface WorkEntry extends Entity, Calculation {
  schemaVersion: 2;
  calculationVersion: 1 | 2;
  context: Context;
  userId?: string;
  workDate: string;
  start: LocalTime;
  end: LocalTime;
  startDateTime: string;
  endDateTime: string;
  timezone: string;
  calculationRuleId: string;
  calculationRuleVersion: number;
  calculationRuleSnapshot: CalculationRule;
  calculationPending?: true;
  archivedAt?: string;
}

export interface WorkBreak extends Entity {
  schemaVersion: 2;
  entryId: string;
  name?: string;
  start?: LocalTime;
  startDateTime?: string;
  durationMinutes: number;
  sortOrder: number;
}

export interface Note extends Entity {
  entryId: string;
  text: string;
  visibility: 'private';
}

export interface EntryRecord {
  entry: WorkEntry;
  breaks: WorkBreak[];
  note?: Note;
}

export interface JournalRecord {
  entry: WorkEntry;
  note?: Note;
}

export interface BreakDraft {
  id: string;
  name: string;
  start?: LocalTime;
  durationMinutes: number;
}

export interface EntryDraft {
  id: string;
  context: Context;
  timezone: string;
  start: LocalTime;
  end: LocalTime;
  breaks: BreakDraft[];
  note: string;
}

export type Language = 'en' | 'ru';
export type Theme = 'system' | 'light' | 'dark';
export type DurationFormat = 'hoursMinutes' | 'decimal';
export type WeekStart = 1 | 7;
export interface UserPreferences {
  language: Language;
  theme: Theme;
  durationFormat: DurationFormat;
  weekStart: WeekStart;
  timezone: string;
  timezoneMode?: 'device' | 'fixed';
  rule: CalculationRule;
}

export interface ContextPreferences {
  startTime: string;
  endTime: string;
  endDayOffset: number;
  startOccurrence?: Occurrence;
  endOccurrence?: Occurrence;
  breaks: {
    name: string;
    startTime?: string;
    startDayOffset?: number;
    startOccurrence?: Occurrence;
    durationMinutes: number;
  }[];
}

export type WorkEntryEvent = {
  type: 'WorkEntryCreated' | 'WorkEntryUpdated' | 'WorkEntryDeleted';
  entryId: string;
  revision: number;
  occurredAt: string;
};
