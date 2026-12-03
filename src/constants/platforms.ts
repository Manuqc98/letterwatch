import type { RegionCode } from './regions';

export interface PlatformDefinition {
  ids: readonly number[];
  name: string;
  logoPath: string;
  jwPackages: readonly string[];
  // Si se omite, la plataforma está disponible en todas las regiones europeas soportadas.
  regions?: readonly RegionCode[];
}

const EUROPE_WITHOUT_RU: readonly RegionCode[] = [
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
];

// IDs de providers de TMDB verificados contra /watch/providers/movie en las
// regiones europeas soportadas. Algunas plataformas usan IDs distintos según
// el país o tier (p. ej. Prime Video es 119 en ES/FR/IT y 9 en GB/DE/AT).
// `jwPackages` son los shortNames equivalentes en JustWatch.
// `logoPath` es el logo oficial que sirve TMDB (base TMDB_LOGO_BASE).
export const PLATFORMS = {
  netflix: {
    ids: [8, 1796], // 1796 = Netflix Standard with Ads
    name: 'Netflix',
    logoPath: '/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
    jwPackages: ['nfx', 'nfa'],
    regions: EUROPE_WITHOUT_RU,
  },
  prime: {
    ids: [119, 9, 2100], // 119 = ES/FR/IT..., 9 = GB/DE/AT, 2100 = Prime Video with Ads
    name: 'Amazon Prime Video',
    logoPath: '/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
    jwPackages: ['prv', 'amp'],
    regions: EUROPE_WITHOUT_RU,
  },
  disney: {
    ids: [337],
    name: 'Disney+',
    logoPath: '/97yvRBw1GzX7fXprcF80er19ot.jpg',
    jwPackages: ['dnp'],
    regions: EUROPE_WITHOUT_RU,
  },
  hbo: {
    ids: [1899, 1825], // 1825 = HBO Max Amazon Channel
    name: 'HBO Max',
    logoPath: '/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
    jwPackages: ['mxx'],
    regions: EUROPE_WITHOUT_RU,
  },
  appletv: {
    ids: [350, 2243], // 350 = Apple TV / Apple TV+, 2243 = Apple TV Amazon Channel
    name: 'Apple TV',
    logoPath: '/mcbz1LgtErU9p4UdbZ0rG6RTWHX.jpg',
    jwPackages: ['atp', 'avl'],
  },
  paramount: {
    ids: [531, 582, 2303, 2304], // Paramount+, Amazon Channel, Premium, Basic with Ads
    name: 'Paramount+',
    logoPath: '/pkx3klJlwW5JdtaulvDx6hDNtch.png',
    jwPackages: ['pmp', 'ppp', 'pba'],
    regions: ['GB', 'FR', 'DE', 'IT', 'AT', 'CH', 'IE'],
  },
  skyshowtime: {
    ids: [1773],
    name: 'SkyShowtime',
    logoPath: '/h0ZYcYHicKQ4Ixm5nOjqvwni5NG.jpg',
    jwPackages: ['sst'],
    regions: ['ES', 'PT', 'NL', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'RO', 'HU'],
  },
  mubi: {
    ids: [11, 201], // 201 = MUBI Amazon Channel
    name: 'MUBI',
    logoPath: '/k7iSlvgWzZuO4zU5PcBjhABMuia.png',
    jwPackages: ['mbi'],
  },
  movistar: {
    ids: [2241, 149], // 149 = Ficción Total
    name: 'Movistar Plus+',
    logoPath: '/jse4MOi92Jgetym7nbXFZZBI6LK.jpg',
    jwPackages: ['mp9', 'mvs'],
    regions: ['ES'],
  },
  filmin: {
    ids: [63, 64], // 64 = Filmin Plus
    name: 'Filmin',
    logoPath: '/kO2SWXvDCHAquaUuTJBuZkTBAuU.jpg',
    jwPackages: ['fil', 'fip'],
    regions: ['ES', 'PT'],
  },
  canalplus: {
    ids: [381],
    name: 'Canal+',
    logoPath: '/gliWKhLJVdm7QwL1braBCRko5dx.png',
    jwPackages: ['cpd'],
    regions: ['FR', 'NL', 'AT', 'CH', 'CZ'],
  },
  now: {
    ids: [39, 591], // 591 = Now TV Cinema
    name: 'NOW',
    logoPath: '/oFAnvlaEW2KT6J7XM0DXjlWqKu9.png',
    jwPackages: ['ntv'],
    regions: ['GB', 'IT', 'IE'],
  },
  skygo: {
    ids: [29],
    name: 'Sky Go',
    logoPath: '/1Yvl9eP3pmktqChitnFhHJHcBtX.png',
    jwPackages: ['skg'],
    regions: ['GB', 'DE', 'IT', 'AT', 'IE'],
  },
  wow: {
    ids: [30],
    name: 'WOW',
    logoPath: '/2o26YwA7tXQ7I6CSrMvO9Rj4oNi.png',
    jwPackages: ['sko'],
    regions: ['DE', 'AT'],
  },
  bbc: {
    ids: [38],
    name: 'BBC iPlayer',
    logoPath: '/vi6XJCpJ9GpAPD3rDSRzMC812Z.png',
    jwPackages: ['bbc'],
    regions: ['GB'],
  },
  itvx: {
    ids: [41, 2300], // 2300 = ITVX Premium
    name: 'ITVX',
    logoPath: '/nIViE3wOPV5Jyv45T7hetHyG6iS.png',
    jwPackages: ['itv', 'itp'],
    regions: ['GB'],
  },
  channel4: {
    ids: [103, 2311], // 2311 = Channel 4 Plus
    name: 'Channel 4',
    logoPath: '/kMT8p43W3BsXBe9mqCIPDNepser.png',
    jwPackages: ['al4', 'a4p'],
    regions: ['GB', 'IE'],
  },
  okko: {
    ids: [115],
    name: 'Okko',
    logoPath: '/j5NFNAdVCTTRLL2fP2MvJcYZgKz.png',
    jwPackages: ['okk'],
    regions: ['RU'],
  },
  amediateka: {
    ids: [116],
    name: 'Amediateka',
    logoPath: '/gXyDMdQjnxZ181kAZJJVy3rdFAf.png',
    jwPackages: ['ama'],
    regions: ['RU'],
  },
  youtube: {
    ids: [188, 192], // 188 = YouTube Premium, 192 = YouTube
    name: 'YouTube',
    logoPath: '/rMb93u1tBeErSYLv79zSTR07UdO.jpg',
    jwPackages: ['ytr'],
  },
} as const satisfies Record<string, PlatformDefinition>;

export type PlatformKey = keyof typeof PLATFORMS;

export const TMDB_LOGO_BASE = 'https://image.tmdb.org/t/p/w92';

export function isPlatformInRegion(key: PlatformKey, region: RegionCode): boolean {
  const def: PlatformDefinition = PLATFORMS[key];
  return !def.regions || def.regions.includes(region);
}

export function getPlatformsForRegion(region: RegionCode): PlatformKey[] {
  return (Object.keys(PLATFORMS) as PlatformKey[]).filter((key) => isPlatformInRegion(key, region));
}

// Se piden TODOS los packages válidos para la región a JustWatch y se filtra
// por las plataformas del usuario al pintar (igual que Ready con flatrate):
// cambiar switches en Ajustes surte efecto sin re-escanear.
export function getJwPackagesForRegion(region: RegionCode): string[] {
  return getPlatformsForRegion(region).flatMap((key) => [...PLATFORMS[key].jwPackages]);
}

export const ALL_JW_PACKAGES = Object.values(PLATFORMS).flatMap((p) => [...p.jwPackages]);

// Derivado de PLATFORMS: añadir una plataforma nueva solo requiere
// tocar la constante de arriba.
export const DEFAULT_PLATFORMS = Object.fromEntries(
  Object.keys(PLATFORMS).map((key) => [key, false])
) as Record<PlatformKey, boolean>;

export function hasActivePlatformInRegion(
  userPlatforms: Record<PlatformKey, boolean>,
  region: RegionCode
): boolean {
  return getPlatformsForRegion(region).some((key) => userPlatforms[key]);
}

// Devuelve las plataformas del usuario en las que está disponible una película,
// a partir de la lista completa de providers flatrate de TMDB.
export function matchPlatforms(
  providerIds: number[],
  userPlatforms: Record<PlatformKey, boolean>,
  region?: RegionCode
): PlatformKey[] {
  const keys = region ? getPlatformsForRegion(region) : (Object.keys(PLATFORMS) as PlatformKey[]);
  return keys.filter(
    (key) =>
      userPlatforms[key] &&
      PLATFORMS[key].ids.some((id) => providerIds.includes(id))
  );
}
