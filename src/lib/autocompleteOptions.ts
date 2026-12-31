import { COLLECTION_META, CollectionItem, CollectionType, GAME_PLATFORMS } from '../types';
import { extractComicSeries } from './comicGrouping';

const EXTRA_FORMATS: Record<CollectionType, readonly string[]> = {
  books: [
    'Mass Market Paperback',
    'Signed Edition',
    'Illustrated Edition',
    'Annotated Edition',
    'Deluxe Edition',
    'Leatherbound',
    'Omnibus',
    'Slipcase Edition',
    'Library Binding',
    'Spiral-Bound',
    'Graphic Novel',
    'Collector Edition',
    'ARC / Proof',
  ],
  movies: [
    '3D Blu-ray',
    'Box Set',
    'Limited Edition',
    "Collector's Edition",
    'Digibook',
    'Mediabook',
    'Slipcover',
    'LaserDisc',
    'HD DVD',
    'Arrow Video',
    'Shout! Factory',
    'Vinegar Syndrome',
  ],
  comics: [
    'Graded Slab (CBCS)',
    'Facsimile Edition',
    'Compendium',
    'Absolute Edition',
    'Artist Edition',
    'Deluxe Hardcover',
    'Manga',
    'Box Set',
  ],
  cards: [
    'Graded Slab (CGC)',
    'Numbered Parallel',
    'Refractor / Holo',
    'Promo',
    'Booster Pack',
    'Booster Box',
    'Binder Set',
    'Factory Sealed',
  ],
  music: [
    '7" Single',
    '10" Vinyl',
    'Colored Vinyl',
    'Picture Disc',
    '180g Audiophile Vinyl',
    'Deluxe Edition',
    'MiniDisc',
    'Reel-to-Reel',
    'Digital',
    'Blu-ray Audio',
  ],
  games: [
    'Disc (PS4)',
    'Disc (PS3)',
    'Disc (PS2)',
    'Disc (PS1)',
    'Disc (GameCube)',
    'Disc (Wii)',
    'Disc (Wii U)',
    'Disc (Dreamcast)',
    'Loose Cartridge',
    'Sealed (New)',
    'Steelbook Edition',
    'Limited Run',
    'Big Box PC',
    'UMD',
  ],
};

export const COMMON_GENRES: Record<CollectionType, readonly string[]> = {
  books: [
    'Science Fiction',
    'Fantasy',
    'Mystery',
    'Thriller',
    'Horror',
    'Literary Fiction',
    'Historical Fiction',
    'Non-Fiction',
    'Biography',
    'Memoir',
    'History',
    'Science',
    'Philosophy',
    'Classics',
    'Crime',
    'Romance',
    'Young Adult',
    'Self-Help',
    'Business',
    'Art & Architecture',
    'Poetry',
    'Essays',
    'Travel',
    'Comics & Graphic Novels',
    'Reference',
  ],
  movies: [
    'Action',
    'Adventure',
    'Animation',
    'Comedy',
    'Crime',
    'Documentary',
    'Drama',
    'Family',
    'Fantasy',
    'Film Noir',
    'History',
    'Horror',
    'Music',
    'Mystery',
    'Romance',
    'Science Fiction',
    'Thriller',
    'TV Movie',
    'War',
    'Western',
    'Anime',
    'Cult',
  ],
  comics: [
    'Superhero',
    'Science Fiction',
    'Fantasy',
    'Horror',
    'Crime',
    'Noir',
    'Action',
    'Adventure',
    'Mystery',
    'Thriller',
    'Manga',
    'Slice of Life',
    'Humor',
    'Historical',
    'Western',
    'War',
    'Romance',
    'Anthology',
    'Indie',
  ],
  cards: [
    'Baseball',
    'Basketball',
    'Football',
    'Hockey',
    'Soccer',
    'Golf',
    'Tennis',
    'Racing',
    'Wrestling',
    'MMA / UFC',
    'Boxing',
    'Pokémon',
    'Magic: The Gathering',
    'Yu-Gi-Oh!',
    'Lorcana',
    'One Piece',
    'Star Wars',
    'Marvel',
    'DC',
    'Non-Sport',
    'Entertainment',
  ],
  music: [
    'Rock',
    'Jazz',
    'Hip Hop',
    'Electronic',
    'Pop',
    'Classical',
    'R&B',
    'Soul',
    'Funk',
    'Blues',
    'Country',
    'Folk',
    'Metal',
    'Punk',
    'Indie',
    'Alternative',
    'Reggae',
    'Latin',
    'World',
    'Soundtrack',
    'Stage & Screen',
    'Ambient',
    'Gospel',
    'Experimental',
  ],
  games: [
    'Action',
    'Adventure',
    'Action RPG',
    'Role-Playing (RPG)',
    'Platformer',
    'Shooter',
    'First-Person Shooter',
    'Third-Person Shooter',
    'Strategy',
    'Tactical RPG',
    'Simulation',
    'Sports',
    'Racing',
    'Fighting',
    'Puzzle',
    'Horror',
    'Survival Horror',
    'Stealth',
    'Metroidvania',
    'Roguelike',
    'Open World',
    'Sandbox',
    'Rhythm',
    'Visual Novel',
    'Party',
    'Arcade',
    'Turn-Based',
  ],
};

export const COMMON_MUSIC_STYLES: readonly string[] = [
  'Acid Jazz',
  'Alternative Rock',
  'Ambient',
  'Art Rock',
  'Avant-Garde',
  'Bebop',
  'Black Metal',
  'Blues Rock',
  'Boom Bap',
  'Bossa Nova',
  'Classic Rock',
  'Cool Jazz',
  'Country Rock',
  'Dark Ambient',
  'Death Metal',
  'Deep House',
  'Disco',
  'Doom Metal',
  'Downtempo',
  'Dream Pop',
  'Drum n Bass',
  'Dub',
  'Dubstep',
  'Electro',
  'Emo',
  'Folk Rock',
  'Free Jazz',
  'Fusion',
  'Garage Rock',
  'Glam Rock',
  'Grunge',
  'Hard Bop',
  'Hard Rock',
  'Hardcore',
  'Heavy Metal',
  'House',
  'IDM',
  'Indie Pop',
  'Indie Rock',
  'Industrial',
  'Krautrock',
  'Lo-Fi',
  'Math Rock',
  'Modal Jazz',
  'Modern Classical',
  'Motown',
  'Neo-Soul',
  'New Wave',
  'Noise',
  'Nu-Jazz',
  'Outlaw Country',
  'Pop Punk',
  'Pop Rock',
  'Post-Bop',
  'Post-Hardcore',
  'Post-Punk',
  'Post-Rock',
  'Prog Rock',
  'Progressive Metal',
  'Psychedelic Rock',
  'Rhythm & Blues',
  'Shoegaze',
  'Singer-Songwriter',
  'Ska',
  'Smooth Jazz',
  'Soul-Jazz',
  'Space Rock',
  'Stoner Rock',
  'Surf Rock',
  'Swing',
  'Synth-pop',
  'Synthwave',
  'Techno',
  'Thrash Metal',
  'Trance',
  'Trap',
  'Trip Hop',
  'Vaporwave',
  'Vocal Jazz',
];

/**
 * Deduplicates curated and existing values case-insensitively while preserving
 * curated order first and appending custom vault values sorted alphabetically.
 */
export function mergeUniqueSuggestions(
  curated: readonly string[],
  existing: string[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of curated) {
    const clean = raw.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }

  const custom: string[] = [];
  for (const raw of existing) {
    const clean = raw.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    custom.push(clean);
  }

  custom.sort((a, b) => a.localeCompare(b));
  return [...out, ...custom];
}

function splitMulti(raw: string): string[] {
  return raw
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Collects unique existing values from the user's vault for a collection type.
 */
export function getAutocompleteOptions(
  collectionType: CollectionType,
  field: 'format' | 'genre' | 'style' | 'platform',
  existingItems: CollectionItem[]
): string[] {
  const vaultValues: string[] = [];
  for (const item of existingItems) {
    if (item.collectionType !== collectionType) continue;
    if (field === 'format' && item.format) {
      if (collectionType === 'movies' || collectionType === 'books') {
        vaultValues.push(...splitMulti(item.format));
      } else {
        vaultValues.push(item.format);
      }
    } else if (field === 'genre' && item.genre) {
      vaultValues.push(...splitMulti(item.genre));
    } else if (field === 'style') {
      const style = item.customFields?.style;
      if (typeof style === 'string' && style) {
        vaultValues.push(...splitMulti(style));
      }
    } else if (field === 'platform') {
      const platform = item.customFields?.platform;
      if (typeof platform === 'string' && platform) {
        vaultValues.push(platform);
      }
    }
  }

  if (field === 'format') {
    const base = [...COLLECTION_META[collectionType].formats, ...EXTRA_FORMATS[collectionType]];
    return mergeUniqueSuggestions(base, vaultValues);
  }
  if (field === 'genre') {
    return mergeUniqueSuggestions(COMMON_GENRES[collectionType], vaultValues);
  }
  if (field === 'style') {
    return mergeUniqueSuggestions(COMMON_MUSIC_STYLES, vaultValues);
  }
  return mergeUniqueSuggestions(GAME_PLATFORMS, vaultValues);
}

/**
 * Returns unique, sorted storage locations created by the user across all vault items.
 * Contains zero hardcoded defaults.
 */
export function getUserStorageLocations(existingItems: CollectionItem[]): string[] {
  const seen = new Set<string>();
  const locations: string[] = [];
  for (const item of existingItems) {
    const clean = item.location?.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    locations.push(clean);
  }
  return locations.sort((a, b) => a.localeCompare(b));
}

/**
 * Returns unique, sorted series / set names created by the user for a collection type.
 * Contains zero hardcoded defaults. For comics, falls back to the series derived from
 * titles like "Series #1" so autocomplete matches Series grouping.
 */
export function getUserSeriesOptions(
  collectionType: CollectionType,
  existingItems: CollectionItem[]
): string[] {
  const seen = new Set<string>();
  const seriesList: string[] = [];
  for (const item of existingItems) {
    if (item.collectionType !== collectionType) continue;
    let raw = typeof item.customFields?.series === 'string' ? item.customFields.series : '';
    if (!raw.trim() && collectionType === 'comics') {
      const derived = extractComicSeries(item);
      if (derived && derived !== 'Untitled Series') {
        raw = derived;
      }
    }
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    seriesList.push(clean);
  }
  return seriesList.sort((a, b) => a.localeCompare(b));
}
