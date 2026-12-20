import {
  Bike,
  Mountain,
  Dumbbell,
  Footprints,
  Wrench,
  Tractor,
  Laptop,
  HardHat,
  Flame,
  Zap,
  Shield,
  Compass,
  Music,
  Camera,
  Gamepad2,
  Fish,
  Tent,
  Drum,
  Guitar,
  Landmark,
  Flower2,
  Amphora,
  HatGlasses,
  Sparkles,
  Fan,
  CookingPot,
} from 'lucide-react';
import countries from 'flag-icons/country.json';

export const categories = [
  'sport',
  'work',
  'personality',
  'leisure',
  'country',
  'culture',
] as const;
export type AvatarCategory = (typeof categories)[number];

export const symbols = {
  sport_cycling: Bike,
  sport_running: Footprints,
  sport_fitness: Dumbbell,
  sport_mountains: Mountain,
  work_tools: Wrench,
  work_tractor: Tractor,
  work_computer: Laptop,
  work_helmet: HardHat,
  personality_fire: Flame,
  personality_lightning: Zap,
  personality_shield: Shield,
  personality_compass: Compass,
  leisure_music: Music,
  leisure_photography: Camera,
  leisure_games: Gamepad2,
  leisure_fishing: Fish,
  culture_tent: Tent,
  culture_drum: Drum,
  culture_guitar: Guitar,
  culture_pavilion: Landmark,
  culture_flower: Flower2,
  culture_vessel: Amphora,
  culture_hat: HatGlasses,
  culture_ornament: Sparkles,
  culture_fan: Fan,
  culture_cooking: CookingPot,
};

const flagAssets = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});

const flags = new Map<string, string>(
  countries
    .filter(({ iso }) => iso)
    .flatMap(({ code }) => {
      const url = flagAssets[`/node_modules/flag-icons/flags/4x3/${code}.svg`];
      return url ? [[`country_${code}`, url] as const] : [];
    }),
);

export function avatarImage(id: string) {
  return flags.get(id);
}

export function avatarSymbol(id: string) {
  return Object.hasOwn(symbols, id) ? symbols[id as keyof typeof symbols] : undefined;
}

const regionEnglish = new Intl.DisplayNames('en', { type: 'region' });
const regionRussian = new Intl.DisplayNames('ru', { type: 'region' });
const russianAliases: Readonly<Record<string, string>> = {
  KG: 'Кыргызстан',
  GB: 'Соединённое Королевство',
};

function searchText(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

export function localizedAvatars(
  category: AvatarCategory,
  language: string,
  translate: (key: string) => string,
  filter = '',
) {
  if (category === 'country') {
    const names = new Intl.DisplayNames(language, { type: 'region' });
    const query = searchText(filter);
    return [...flags.keys()]
      .flatMap((id) => {
        const code = id.slice('country_'.length).toUpperCase();
        const label =
          language.startsWith('ru') && code === 'KG'
            ? russianAliases[code]
            : (names.of(code) ?? code);
        const matches =
          !query ||
          searchText(code) === query ||
          [label, regionEnglish.of(code), regionRussian.of(code), russianAliases[code]].some(
            (name) => name && searchText(name).includes(query),
          );
        return matches ? [{ id, label }] : [];
      })
      .sort((a, b) => a.label.localeCompare(b.label, language));
  }
  return Object.keys(symbols)
    .filter((id) => id.startsWith(`${category}_`))
    .map((id) => ({ id, label: translate(`profile.avatars.${id}`) }));
}
