import { validDate } from './calendar';

export type AvatarChoice = { kind: 'built-in'; id: string } | { kind: 'photo'; dataUrl: string };

export interface ProfileDetails {
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  avatar?: AvatarChoice;
}

export interface LocalProfile {
  revision: number;
  details: ProfileDetails;
  personalizationOffered?: true;
}

export const emptyProfile: LocalProfile = { revision: 0, details: {} };
export const maxProfileNameLength = 120;

export function validBirthDate(value: string, today: string) {
  return value === '' || (validDate(value) && value <= today);
}

export function validProfileName(value: string) {
  return value.length <= maxProfileNameLength && !/\p{Cc}/u.test(value);
}

export function avatarInitial(name?: string, locale?: string) {
  if (!name) return undefined;
  const trimmed = name.trim();
  if (typeof Intl.Segmenter !== 'function')
    return Array.from(trimmed)[0]?.toLocaleUpperCase(locale);
  const [first] = new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(trimmed);
  return first?.segment.toLocaleUpperCase(locale);
}
