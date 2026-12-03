// Principales países europeos soportados por TMDB (/watch/providers) y JustWatch.
export const REGIONS = [
  'ES',
  'GB',
  'FR',
  'DE',
  'IT',
  'PT',
  'NL',
  'BE',
  'AT',
  'CH',
  'IE',
  'SE',
  'NO',
  'DK',
  'FI',
  'PL',
  'CZ',
  'GR',
  'RO',
  'HU',
  'RU',
] as const;

export type RegionCode = (typeof REGIONS)[number];

export const DEFAULT_REGION: RegionCode = 'ES';

export const REGION_FLAGS: Record<RegionCode, string> = {
  ES: '🇪🇸',
  GB: '🇬🇧',
  FR: '🇫🇷',
  DE: '🇩🇪',
  IT: '🇮🇹',
  PT: '🇵🇹',
  NL: '🇳🇱',
  BE: '🇧🇪',
  AT: '🇦🇹',
  CH: '🇨🇭',
  IE: '🇮🇪',
  SE: '🇸🇪',
  NO: '🇳🇴',
  DK: '🇩🇰',
  FI: '🇫🇮',
  PL: '🇵🇱',
  CZ: '🇨🇿',
  GR: '🇬🇷',
  RO: '🇷🇴',
  HU: '🇭🇺',
  RU: '🇷🇺',
};

const REGION_SET = new Set<string>(REGIONS);

export function isValidRegion(value: unknown): value is RegionCode {
  return typeof value === 'string' && REGION_SET.has(value);
}
