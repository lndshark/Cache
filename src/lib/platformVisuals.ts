export interface PlatformVisualSpec {
  key: string;
  code: string;
  maker: string;
  era: string;
  imageUrl: string;
  accentHex: string;
  imageFilter: string;
  tintGradient: string;
  glyph: 'console' | 'handheld' | 'pc' | 'vr' | 'mobile' | 'unknown';
}

const IMG_PLAYSTATION = '/src/assets/images/platform_playstation_studio_1798736863884.jpg';
const IMG_PS4 = '/src/assets/images/platform_ps4_studio_1798737397764.jpg';
const IMG_PS2 = '/src/assets/images/platform_ps2_studio_1798737401095.jpg';
const IMG_SWITCH = '/src/assets/images/platform_switch_studio_1798736863372.jpg';
const IMG_XBOX_SERIES = '/src/assets/images/platform_xbox_studio_1798736864674.jpg';
const IMG_XBOX_ONE = '/src/assets/images/platform_xbox_one_1798737399292.jpg';
const IMG_XBOX_360 = '/src/assets/images/platform_xbox_360_1798737398490.jpg';
const IMG_XBOX_ORIGINAL = '/src/assets/images/platform_xbox_original_1798737400227.jpg';
const IMG_PC = '/src/assets/images/platform_pc_studio_1798736866251.jpg';
const IMG_N64 = '/src/assets/images/platform_n64_studio_1798737398836.jpg';
const IMG_RETRO_CONSOLE = '/src/assets/images/platform_retro_console_1798736868392.jpg';
const IMG_RETRO_HANDHELD = '/src/assets/images/platform_retro_handheld_1798736866324.jpg';

const PLATFORM_SPECS: Record<string, PlatformVisualSpec> = {
  'nintendo switch 2': {
    key: 'nintendo switch 2',
    code: 'SWITCH 2',
    maker: 'Nintendo',
    era: '2025–Now',
    imageUrl: IMG_SWITCH,
    accentHex: '#60A5FA',
    imageFilter: 'contrast-[1.06] brightness-[0.94] saturate-[0.72] hue-rotate-[190deg]',
    tintGradient: 'from-[#0A1320]/95 via-[#0D1A2B]/40 to-[#0C2138]/30',
    glyph: 'handheld',
  },
  'nintendo switch': {
    key: 'nintendo switch',
    code: 'SWITCH',
    maker: 'Nintendo',
    era: '2017–Now',
    imageUrl: IMG_SWITCH,
    accentHex: '#F05252',
    imageFilter: 'contrast-[1.04] brightness-[0.95] saturate-[1.05]',
    tintGradient: 'from-[#160D0E]/95 via-[#171112]/35 to-[#2D1418]/20',
    glyph: 'handheld',
  },
  'playstation 5': {
    key: 'playstation 5',
    code: 'PS5',
    maker: 'Sony',
    era: '2020–Now',
    imageUrl: IMG_PLAYSTATION,
    accentHex: '#60A5FA',
    imageFilter: 'contrast-[1.06] brightness-[0.98] saturate-[1.05]',
    tintGradient: 'from-[#0A0F18]/95 via-[#0E1626]/35 to-[#162742]/20',
    glyph: 'console',
  },
  'playstation 4': {
    key: 'playstation 4',
    code: 'PS4',
    maker: 'Sony',
    era: '2013–2020',
    imageUrl: IMG_PS4,
    accentHex: '#3B82F6',
    imageFilter: 'contrast-[1.04] brightness-[0.98] saturate-[1.05]',
    tintGradient: 'from-[#070E1F]/95 via-[#0B162E]/32 to-transparent',
    glyph: 'console',
  },
  'playstation 3': {
    key: 'playstation 3',
    code: 'PS3',
    maker: 'Sony',
    era: '2006–2017',
    imageUrl: IMG_PS4,
    accentHex: '#94A3B8',
    imageFilter: 'contrast-[1.1] brightness-[0.82] saturate-[0.18]',
    tintGradient: 'from-[#0B0D12]/95 via-[#14171F]/42 to-[#242936]/24',
    glyph: 'console',
  },
  'playstation 2': {
    key: 'playstation 2',
    code: 'PS2',
    maker: 'Sony',
    era: '2000–2006',
    imageUrl: IMG_PS2,
    accentHex: '#818CF8',
    imageFilter: 'contrast-[1.05] brightness-[0.98] saturate-[1.08]',
    tintGradient: 'from-[#0A0A1D]/95 via-[#121030]/35 to-transparent',
    glyph: 'console',
  },
  'playstation (ps1)': {
    key: 'playstation (ps1)',
    code: 'PS1',
    maker: 'Sony',
    era: '1994–2000',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#CBD5E1',
    imageFilter: 'contrast-[1.02] brightness-[0.90] saturate-[0.12]',
    tintGradient: 'from-[#0F1115]/95 via-[#1D2026]/40 to-[#333842]/22',
    glyph: 'console',
  },
  'playstation vita': {
    key: 'playstation vita',
    code: 'PS VITA',
    maker: 'Sony',
    era: '2011–2019',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#38BDF8',
    imageFilter: 'contrast-[1.08] brightness-[0.85] saturate-[1.1] hue-rotate-[15deg]',
    tintGradient: 'from-[#08121D]/95 via-[#0F2438]/45 to-[#163957]/28',
    glyph: 'handheld',
  },
  'playstation portable (psp)': {
    key: 'playstation portable (psp)',
    code: 'PSP',
    maker: 'Sony',
    era: '2004–2014',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#94A3B8',
    imageFilter: 'contrast-[1.1] brightness-[0.78] saturate-[0.25]',
    tintGradient: 'from-[#0C0E12]/95 via-[#181C24]/45 to-[#2A313D]/25',
    glyph: 'handheld',
  },
  'xbox series x/s': {
    key: 'xbox series x/s',
    code: 'SERIES X|S',
    maker: 'Microsoft',
    era: '2020–Now',
    imageUrl: IMG_XBOX_SERIES,
    accentHex: '#34D399',
    imageFilter: 'contrast-[1.05] brightness-[0.96] saturate-[1.08]',
    tintGradient: 'from-[#09120E]/95 via-[#0F2018]/35 to-transparent',
    glyph: 'console',
  },
  'xbox one': {
    key: 'xbox one',
    code: 'XBOX ONE',
    maker: 'Microsoft',
    era: '2013–2020',
    imageUrl: IMG_XBOX_ONE,
    accentHex: '#4ADE80',
    imageFilter: 'contrast-[1.04] brightness-[0.98] saturate-[1.02]',
    tintGradient: 'from-[#09120D]/95 via-[#0E1D13]/34 to-transparent',
    glyph: 'console',
  },
  'xbox 360': {
    key: 'xbox 360',
    code: 'XBOX 360',
    maker: 'Microsoft',
    era: '2005–2016',
    imageUrl: IMG_XBOX_360,
    accentHex: '#A3E635',
    imageFilter: 'contrast-[1.04] brightness-[0.96] saturate-[1.05]',
    tintGradient: 'from-[#0B1209]/95 via-[#131F0E]/28 to-transparent',
    glyph: 'console',
  },
  xbox: {
    key: 'xbox',
    code: 'XBOX',
    maker: 'Microsoft',
    era: '2001–2005',
    imageUrl: IMG_XBOX_ORIGINAL,
    accentHex: '#22C55E',
    imageFilter: 'contrast-[1.04] brightness-[0.98] saturate-[1.06]',
    tintGradient: 'from-[#071109]/95 via-[#0C1D0F]/32 to-transparent',
    glyph: 'console',
  },
  'pc (windows)': {
    key: 'pc (windows)',
    code: 'PC',
    maker: 'Windows',
    era: 'Desktop',
    imageUrl: IMG_PC,
    accentHex: '#E6AC3C',
    imageFilter: 'contrast-[1.04] brightness-[0.95] saturate-[1.05]',
    tintGradient: 'from-[#0D0F12]/95 via-[#181612]/38 to-[#2B2214]/22',
    glyph: 'pc',
  },
  'steam deck': {
    key: 'steam deck',
    code: 'DECK',
    maker: 'Valve',
    era: '2022–Now',
    imageUrl: IMG_SWITCH,
    accentHex: '#38BDF8',
    imageFilter: 'contrast-[1.1] brightness-[0.82] saturate-[0.22]',
    tintGradient: 'from-[#0A1017]/95 via-[#131F2B]/46 to-[#1A3347]/28',
    glyph: 'handheld',
  },
  macos: {
    key: 'macos',
    code: 'macOS',
    maker: 'Apple',
    era: 'Desktop',
    imageUrl: IMG_PC,
    accentHex: '#E2E8F0',
    imageFilter: 'contrast-[1.02] brightness-[0.92] saturate-[0.15]',
    tintGradient: 'from-[#0D0F12]/95 via-[#1A1D24]/42 to-[#2E333E]/24',
    glyph: 'pc',
  },
  linux: {
    key: 'linux',
    code: 'LINUX',
    maker: 'Open Source',
    era: 'Desktop',
    imageUrl: IMG_PC,
    accentHex: '#FBBF24',
    imageFilter: 'contrast-[1.08] brightness-[0.88] saturate-[1.2] hue-rotate-[12deg]',
    tintGradient: 'from-[#120F0A]/95 via-[#241C0F]/44 to-[#3B2A12]/25',
    glyph: 'pc',
  },
  'nintendo 3ds': {
    key: 'nintendo 3ds',
    code: '3DS',
    maker: 'Nintendo',
    era: '2011–2020',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#FB7185',
    imageFilter: 'contrast-[1.06] brightness-[0.88] saturate-[1.15] hue-rotate-[165deg]',
    tintGradient: 'from-[#170C10]/95 via-[#29131C]/44 to-[#421A2A]/26',
    glyph: 'handheld',
  },
  'nintendo ds': {
    key: 'nintendo ds',
    code: 'NDS',
    maker: 'Nintendo',
    era: '2004–2013',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#CBD5E1',
    imageFilter: 'contrast-[1.04] brightness-[0.90] saturate-[0.3]',
    tintGradient: 'from-[#0E1014]/95 via-[#1A1E26]/42 to-[#2A303C]/22',
    glyph: 'handheld',
  },
  'game boy advance': {
    key: 'game boy advance',
    code: 'GBA',
    maker: 'Nintendo',
    era: '2001–2008',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#A78BFA',
    imageFilter: 'contrast-[1.06] brightness-[0.88] saturate-[1.1] hue-rotate-[85deg]',
    tintGradient: 'from-[#110D1C]/95 via-[#1F1733]/44 to-[#332457]/28',
    glyph: 'handheld',
  },
  'game boy color': {
    key: 'game boy color',
    code: 'GBC',
    maker: 'Nintendo',
    era: '1998–2003',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#2DD4BF',
    imageFilter: 'contrast-[1.06] brightness-[0.94] saturate-[1.3] hue-rotate-[-20deg]',
    tintGradient: 'from-[#081615]/95 via-[#102B28]/40 to-[#184740]/26',
    glyph: 'handheld',
  },
  'game boy': {
    key: 'game boy',
    code: 'GB',
    maker: 'Nintendo',
    era: '1989–1998',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#BEF264',
    imageFilter: 'contrast-[1.04] brightness-[0.92] saturate-[0.45] sepia-[0.28]',
    tintGradient: 'from-[#10120B]/95 via-[#1E2314]/42 to-[#333B1F]/26',
    glyph: 'handheld',
  },
  'wii u': {
    key: 'wii u',
    code: 'WII U',
    maker: 'Nintendo',
    era: '2012–2017',
    imageUrl: IMG_SWITCH,
    accentHex: '#22D3EE',
    imageFilter: 'contrast-[1.04] brightness-[0.90] saturate-[0.85] hue-rotate-[175deg]',
    tintGradient: 'from-[#071319]/95 via-[#0E2630]/44 to-[#143B4A]/28',
    glyph: 'console',
  },
  wii: {
    key: 'wii',
    code: 'WII',
    maker: 'Nintendo',
    era: '2006–2013',
    imageUrl: IMG_PLAYSTATION,
    accentHex: '#E2E8F0',
    imageFilter: 'contrast-[1.02] brightness-[1.04] saturate-[0.2]',
    tintGradient: 'from-[#0F1317]/95 via-[#1D242C]/36 to-[#34404D]/22',
    glyph: 'console',
  },
  'nintendo gamecube': {
    key: 'nintendo gamecube',
    code: 'GAMECUBE',
    maker: 'Nintendo',
    era: '2001–2007',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#A78BFA',
    imageFilter: 'contrast-[1.06] brightness-[0.86] saturate-[1.05] hue-rotate-[215deg]',
    tintGradient: 'from-[#110C1D]/95 via-[#22173B]/48 to-[#3B2666]/32',
    glyph: 'console',
  },
  'nintendo 64': {
    key: 'nintendo 64',
    code: 'N64',
    maker: 'Nintendo',
    era: '1996–2002',
    imageUrl: IMG_N64,
    accentHex: '#FACC15',
    imageFilter: 'contrast-[1.04] brightness-[0.98] saturate-[1.02]',
    tintGradient: 'from-[#120F0A]/95 via-[#1C1810]/32 to-transparent',
    glyph: 'console',
  },
  'super nintendo (snes)': {
    key: 'super nintendo (snes)',
    code: 'SNES',
    maker: 'Nintendo',
    era: '1990–1996',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#C4B5FD',
    imageFilter: 'contrast-[1.04] brightness-[0.94] saturate-[0.95]',
    tintGradient: 'from-[#121017]/95 via-[#221E2C]/38 to-[#37304A]/22',
    glyph: 'console',
  },
  'nintendo entertainment system (nes)': {
    key: 'nintendo entertainment system (nes)',
    code: 'NES',
    maker: 'Nintendo',
    era: '1983–1995',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#F87171',
    imageFilter: 'contrast-[1.08] brightness-[0.88] saturate-[0.35]',
    tintGradient: 'from-[#140C0D]/95 via-[#261416]/44 to-[#421B1F]/28',
    glyph: 'console',
  },
  'sega dreamcast': {
    key: 'sega dreamcast',
    code: 'DREAMCAST',
    maker: 'Sega',
    era: '1998–2001',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#FB923C',
    imageFilter: 'contrast-[1.06] brightness-[0.98] saturate-[0.95]',
    tintGradient: 'from-[#170F0A]/95 via-[#2B1B10]/40 to-[#472914]/26',
    glyph: 'console',
  },
  'sega saturn': {
    key: 'sega saturn',
    code: 'SATURN',
    maker: 'Sega',
    era: '1994–1998',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#60A5FA',
    imageFilter: 'contrast-[1.12] brightness-[0.78] saturate-[0.7] hue-rotate-[185deg]',
    tintGradient: 'from-[#09101C]/95 via-[#121F38]/48 to-[#1B3159]/30',
    glyph: 'console',
  },
  'sega genesis / mega drive': {
    key: 'sega genesis / mega drive',
    code: 'GENESIS',
    maker: 'Sega',
    era: '1988–1997',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#38BDF8',
    imageFilter: 'contrast-[1.14] brightness-[0.76] saturate-[0.6] hue-rotate-[195deg]',
    tintGradient: 'from-[#080E18]/95 via-[#101D30]/48 to-[#1A2F4D]/32',
    glyph: 'console',
  },
  'sega game gear': {
    key: 'sega game gear',
    code: 'GAME GEAR',
    maker: 'Sega',
    era: '1990–1997',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#60A5FA',
    imageFilter: 'contrast-[1.12] brightness-[0.76] saturate-[0.8] hue-rotate-[180deg]',
    tintGradient: 'from-[#080F1B]/95 via-[#101E36]/48 to-[#1B335C]/30',
    glyph: 'handheld',
  },
  'sega master system': {
    key: 'sega master system',
    code: 'MASTER SYS',
    maker: 'Sega',
    era: '1985–1992',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#EF4444',
    imageFilter: 'contrast-[1.12] brightness-[0.80] saturate-[0.45]',
    tintGradient: 'from-[#160B0C]/95 via-[#2B1215]/48 to-[#47191F]/30',
    glyph: 'console',
  },
  'atari 2600': {
    key: 'atari 2600',
    code: 'ATARI 2600',
    maker: 'Atari',
    era: '1977–1992',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#F59E0B',
    imageFilter: 'contrast-[1.08] brightness-[0.84] saturate-[1.15] sepia-[0.4]',
    tintGradient: 'from-[#170F07]/95 via-[#2E1E0D]/48 to-[#4D2F12]/30',
    glyph: 'console',
  },
  'atari 7800': {
    key: 'atari 7800',
    code: 'ATARI 7800',
    maker: 'Atari',
    era: '1986–1992',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#D97706',
    imageFilter: 'contrast-[1.1] brightness-[0.82] saturate-[0.8] sepia-[0.3]',
    tintGradient: 'from-[#140E08]/95 via-[#261B0F]/46 to-[#402C16]/28',
    glyph: 'console',
  },
  'neo geo': {
    key: 'neo geo',
    code: 'NEO GEO',
    maker: 'SNK',
    era: '1990–2004',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#FBBF24',
    imageFilter: 'contrast-[1.14] brightness-[0.76] saturate-[1.15]',
    tintGradient: 'from-[#141008]/95 via-[#261F0E]/48 to-[#423414]/28',
    glyph: 'console',
  },
  'turbografx-16 / pc engine': {
    key: 'turbografx-16 / pc engine',
    code: 'TG-16',
    maker: 'NEC',
    era: '1987–1994',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#FB923C',
    imageFilter: 'contrast-[1.08] brightness-[0.86] saturate-[0.9]',
    tintGradient: 'from-[#160D08]/95 via-[#29180E]/44 to-[#452613]/28',
    glyph: 'console',
  },
  'vr / meta quest': {
    key: 'vr / meta quest',
    code: 'VR',
    maker: 'XR Headset',
    era: 'Spatial',
    imageUrl: IMG_PLAYSTATION,
    accentHex: '#22D3EE',
    imageFilter: 'contrast-[1.06] brightness-[0.92] saturate-[1.05] hue-rotate-[-18deg]',
    tintGradient: 'from-[#071319]/95 via-[#0E2430]/42 to-[#163C4E]/28',
    glyph: 'vr',
  },
  ios: {
    key: 'ios',
    code: 'iOS',
    maker: 'Apple',
    era: 'Mobile',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#E2E8F0',
    imageFilter: 'contrast-[1.06] brightness-[0.92] saturate-[0.2]',
    tintGradient: 'from-[#0D0F12]/95 via-[#1A1E26]/40 to-[#2D3442]/24',
    glyph: 'mobile',
  },
  android: {
    key: 'android',
    code: 'ANDROID',
    maker: 'Google',
    era: 'Mobile',
    imageUrl: IMG_RETRO_HANDHELD,
    accentHex: '#4ADE80',
    imageFilter: 'contrast-[1.06] brightness-[0.90] saturate-[1.1] hue-rotate-[-45deg]',
    tintGradient: 'from-[#09130C]/95 via-[#122618]/44 to-[#1B3D24]/28',
    glyph: 'mobile',
  },
};

function makeFallbackCode(label: string): string {
  const cleaned = label.replace(/\(.*?\)/g, '').trim();
  if (!cleaned) return 'GAME';
  if (cleaned.length <= 10) return cleaned.toUpperCase();
  const words = cleaned.split(/[\s/\-]+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join('')
      .slice(0, 5)
      .toUpperCase();
  }
  return cleaned.slice(0, 8).toUpperCase();
}

export function resolvePlatformVisual(platformLabel: string): PlatformVisualSpec {
  const normalized = String(platformLabel || '').trim().toLowerCase();
  if (PLATFORM_SPECS[normalized]) return PLATFORM_SPECS[normalized];

  // Fuzzy family fallback for custom IGDB/RAWG platform names
  if (/ps\s*5|playstation\s*5/.test(normalized)) return PLATFORM_SPECS['playstation 5'];
  if (/ps\s*4|playstation\s*4/.test(normalized)) return PLATFORM_SPECS['playstation 4'];
  if (/ps\s*3|playstation\s*3/.test(normalized)) return PLATFORM_SPECS['playstation 3'];
  if (/ps\s*2|playstation\s*2/.test(normalized)) return PLATFORM_SPECS['playstation 2'];
  if (/ps\s*1|psx|playstation/.test(normalized)) return PLATFORM_SPECS['playstation (ps1)'];
  if (/vita/.test(normalized)) return PLATFORM_SPECS['playstation vita'];
  if (/psp/.test(normalized)) return PLATFORM_SPECS['playstation portable (psp)'];
  if (/switch\s*2/.test(normalized)) return PLATFORM_SPECS['nintendo switch 2'];
  if (/switch/.test(normalized)) return PLATFORM_SPECS['nintendo switch'];
  if (/xbox\s*series/.test(normalized)) return PLATFORM_SPECS['xbox series x/s'];
  if (/xbox\s*one/.test(normalized)) return PLATFORM_SPECS['xbox one'];
  if (/xbox\s*360/.test(normalized)) return PLATFORM_SPECS['xbox 360'];
  if (/xbox/.test(normalized)) return PLATFORM_SPECS.xbox;
  if (/steam\s*deck/.test(normalized)) return PLATFORM_SPECS['steam deck'];
  if (/windows|\bpc\b|dos/.test(normalized)) return PLATFORM_SPECS['pc (windows)'];
  if (/mac|os\s*x/.test(normalized)) return PLATFORM_SPECS.macos;
  if (/linux/.test(normalized)) return PLATFORM_SPECS.linux;
  if (/3ds/.test(normalized)) return PLATFORM_SPECS['nintendo 3ds'];
  if (/\bds\b|nds/.test(normalized)) return PLATFORM_SPECS['nintendo ds'];
  if (/gba|game\s*boy\s*advance/.test(normalized)) return PLATFORM_SPECS['game boy advance'];
  if (/gbc|game\s*boy\s*color/.test(normalized)) return PLATFORM_SPECS['game boy color'];
  if (/game\s*boy/.test(normalized)) return PLATFORM_SPECS['game boy'];
  if (/wii\s*u/.test(normalized)) return PLATFORM_SPECS['wii u'];
  if (/wii/.test(normalized)) return PLATFORM_SPECS.wii;
  if (/gamecube/.test(normalized)) return PLATFORM_SPECS['nintendo gamecube'];
  if (/n64|nintendo\s*64/.test(normalized)) return PLATFORM_SPECS['nintendo 64'];
  if (/snes|super\s*nintendo|super\s*famicom/.test(normalized)) return PLATFORM_SPECS['super nintendo (snes)'];
  if (/\bnes\b|famicom|nintendo\s*entertainment/.test(normalized)) return PLATFORM_SPECS['nintendo entertainment system (nes)'];
  if (/dreamcast/.test(normalized)) return PLATFORM_SPECS['sega dreamcast'];
  if (/saturn/.test(normalized)) return PLATFORM_SPECS['sega saturn'];
  if (/genesis|mega\s*drive/.test(normalized)) return PLATFORM_SPECS['sega genesis / mega drive'];
  if (/game\s*gear/.test(normalized)) return PLATFORM_SPECS['sega game gear'];
  if (/master\s*system/.test(normalized)) return PLATFORM_SPECS['sega master system'];
  if (/atari\s*2600/.test(normalized)) return PLATFORM_SPECS['atari 2600'];
  if (/atari\s*7800|atari/.test(normalized)) return PLATFORM_SPECS['atari 7800'];
  if (/neo\s*geo/.test(normalized)) return PLATFORM_SPECS['neo geo'];
  if (/turbografx|pc\s*engine/.test(normalized)) return PLATFORM_SPECS['turbografx-16 / pc engine'];
  if (/quest|oculus|\bvr\b|psvr/.test(normalized)) return PLATFORM_SPECS['vr / meta quest'];
  if (/ios|iphone|ipad/.test(normalized)) return PLATFORM_SPECS.ios;
  if (/android/.test(normalized)) return PLATFORM_SPECS.android;

  return {
    key: normalized || 'other',
    code: makeFallbackCode(platformLabel),
    maker: 'Platform',
    era: '',
    imageUrl: IMG_RETRO_CONSOLE,
    accentHex: '#D99B26',
    imageFilter: 'contrast-[1.04] brightness-[0.86] saturate-[0.65]',
    tintGradient: 'from-[#0D0F12]/95 via-[#181B21]/45 to-[#282214]/24',
    glyph: 'unknown',
  };
}
