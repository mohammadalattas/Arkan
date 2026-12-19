export type CharacterId = 'asian' | 'african' | 'western' | 'middle_eastern';
export type MinionGlbId =
  | 'minion_asian'
  | 'minion_african'
  | 'minion_western'
  | 'minion_middle_eastern';
export type GlbSlotId = CharacterId | MinionGlbId;

export const MINION_GLB_SLOTS: MinionGlbId[] = [
  'minion_asian',
  'minion_african',
  'minion_western',
  'minion_middle_eastern',
];

export const ALL_GLB_SLOTS: GlbSlotId[] = [
  'asian',
  'african',
  'western',
  'middle_eastern',
  ...MINION_GLB_SLOTS,
];

export function getMinionGlbId(characterId: CharacterId): MinionGlbId {
  return `minion_${characterId}` as MinionGlbId;
}

export type FightStyleId = 1 | 2 | 3 | 4;
export type ArenaId = 'street' | 'ring' | 'mall' | 'beach' | 'town';
export type MatchModeId = '1v1' | '2v2' | 'ffa';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type AimZone = 'head' | 'body';
export type CameraMode = 'fps' | 'third';
export type EnginePlayMode = 'solo' | 'pvp' | 'spectate_live' | 'replay';
export type TownUnitRole = 'master' | 'attacker' | 'defender' | 'guard' | 'healer';

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  origin: string;
  defaultStyle: FightStyleId;
  portraitUrl: string;
  meshyShareUrl: string;
  skinColor: number;
  pantsColor: number;
  pantsAccent: number;
  hairColor: number;
  hairStyle: 'full' | 'fade' | 'short_blonde' | 'bald_beard';
  hasBelt: boolean;
  beltColor: number;
  hasGloves: boolean;
  gloveColor: number;
  gloveCuffColor: number;
  accentHex: string;
  buildScale: [number, number, number];
  bio: string;
}

export interface FightStyleConfig {
  id: FightStyleId;
  name: string;
  shortName: string;
  specialty: string;
  stanceDesc: string;
  techniques: string[];
  speedMult: number;
  reachMult: number;
  jumpMult: number;
  headshotBonus: number;
  captureWindowBonus: number;
  accentHex: string;
}

export interface ArenaConfig {
  id: ArenaId;
  name: string;
  subtitle: string;
  radius: number;
  isSquare: boolean;
  accentHex: string;
}

export interface MatchModeConfig {
  id: MatchModeId;
  name: string;
  shortName: string;
  description: string;
  maxPlayers: number;
}

export type AiDifficultyId = 'easy' | 'medium' | 'hard';

export interface AiDifficultyConfig {
  id: AiDifficultyId;
  name: string;
  shortName: string;
  description: string;
  accentHex: string;
}

export const AI_DIFFICULTIES: AiDifficultyConfig[] = [
  {
    id: 'easy',
    name: 'Easy',
    shortName: 'Easy',
    description: 'Beginner-friendly sparring — slower strikes so you can master the controls.',
    accentHex: '#10B981',
  },
  {
    id: 'medium',
    name: 'Medium',
    shortName: 'Medium',
    description: 'Balanced martial artist — fair reactions and standard aggression.',
    accentHex: '#F59E0B',
  },
  {
    id: 'hard',
    name: 'Hard',
    shortName: 'Hard',
    description: 'Tactical veteran — sharp blocks, fast combos, headshots, and counters.',
    accentHex: '#EF4444',
  },
];

export function getAiDifficultyConfig(id?: AiDifficultyId): AiDifficultyConfig {
  return AI_DIFFICULTIES.find((d) => d.id === id) ?? AI_DIFFICULTIES[0];
}

export interface CountryOption {
  code: string;
  name: string;
  flag: string;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬' },
  { code: 'JO', name: 'Jordan', flag: '🇯🇴' },
  { code: 'MA', name: 'Morocco', flag: '🇲🇦' },
  { code: 'QA', name: 'Qatar', flag: '🇶🇦' },
  { code: 'KW', name: 'Kuwait', flag: '🇰🇼' },
  { code: 'TR', name: 'Turkey', flag: '🇹🇷' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: 'CN', name: 'China', flag: '🇨🇳' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷' },
  { code: 'TH', name: 'Thailand', flag: '🇹🇭' },
  { code: 'PH', name: 'Philippines', flag: '🇵🇭' },
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦' },
  { code: 'CM', name: 'Cameroon', flag: '🇨🇲' },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'PL', name: 'Poland', flag: '🇵🇱' },
  { code: 'RU', name: 'Russia', flag: '🇷🇺' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽' },
  { code: 'AR', name: 'Argentina', flag: '🇦🇷' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
];

export function getCountryOption(code: string): CountryOption {
  return (
    COUNTRIES.find((c) => c.code === code.toUpperCase()) ?? {
      code: 'US',
      name: 'United States',
      flag: '🇺🇸',
    }
  );
}

export interface EntranceAnthemPreset {
  id: string;
  title: string;
  vibe: string;
}

export const ENTRANCE_ANTHEM_PRESETS: EntranceAnthemPreset[] = [
  { id: 'anthem_muay_thai', title: 'Bangkok War Drums (Wai Kru)', vibe: 'Rhythmic Muay Thai percussion & reed' },
  { id: 'anthem_shaolin', title: 'Temple of Iron (Shaolin Gong)', vibe: 'Pentatonic strings & taiko pulse' },
  { id: 'anthem_capoeira', title: 'Salvador Berimbau Beat', vibe: 'Syncopated Afro-Brazilian groove' },
  { id: 'anthem_karate', title: 'Dojo Thunder (Okinawa March)', vibe: 'Driving bassline & koto stabs' },
  { id: 'anthem_champion', title: 'Arkan Arena Walkout', vibe: 'Heavy championship brass & sub-bass' },
];

export const CHARACTERS: CharacterConfig[] = [
  {
    id: 'asian',
    name: 'Kenji',
    origin: 'Asian',
    defaultStyle: 2,
    portraitUrl: `${import.meta.env.BASE_URL}assets/aistudio/Meshy_AI_4574b287a4bc2db2084350bc853dd146a2c8ab89243221866145f5ef8f6083a6_4574b287.png`,
    meshyShareUrl: 'https://www.meshy.ai/s/LWcfDN',
    skinColor: 0xd9b38c,
    pantsColor: 0xeb720a,
    pantsAccent: 0xc25406,
    hairColor: 0x111214,
    hairStyle: 'full',
    hasBelt: false,
    beltColor: 0x18181b,
    hasGloves: false,
    gloveColor: 0x222222,
    gloveCuffColor: 0x444444,
    accentHex: '#F97316',
    buildScale: [0.96, 0.99, 0.95],
    bio: 'Lean Shaolin speed master — bare-handed palm strikes, saffron trousers, razor-sharp balance.',
  },
  {
    id: 'african',
    name: 'Kofi',
    origin: 'African',
    defaultStyle: 3,
    portraitUrl: `${import.meta.env.BASE_URL}assets/aistudio/Meshy_AI_8bfe16a8a6d3341b655ba9da6b1f6e0d3141d7565cc08614a7be6b20df3b1220_8bfe16a8.png`,
    meshyShareUrl: 'https://www.meshy.ai/s/Wb46Tb',
    skinColor: 0x3d2419,
    pantsColor: 0xe6e7ea,
    pantsAccent: 0xc7ccd3,
    hairColor: 0x0f1012,
    hairStyle: 'fade',
    hasBelt: true,
    beltColor: 0x131417,
    hasGloves: true,
    gloveColor: 0x191a1d,
    gloveCuffColor: 0xd9d2c5,
    accentHex: '#E5E7EB',
    buildScale: [1.02, 1.02, 1.01],
    bio: 'Explosive V-taper grappler in crisp white gi trousers, black belt, and cream-cuff MMA gloves.',
  },
  {
    id: 'western',
    name: 'Viktor',
    origin: 'Western',
    defaultStyle: 4,
    portraitUrl: `${import.meta.env.BASE_URL}assets/aistudio/Meshy_AI_681241e2e958493ee5d7d0172e9f7c474c47ab8850057ae438acd0daa5c09f64_681241e2.png`,
    meshyShareUrl: 'https://www.meshy.ai/s/Z4oVpX',
    skinColor: 0xeac4ae,
    pantsColor: 0xa41c24,
    pantsAccent: 0x7a1218,
    hairColor: 0xc6a564,
    hairStyle: 'short_blonde',
    hasBelt: false,
    beltColor: 0x18181b,
    hasGloves: false,
    gloveColor: 0x222222,
    gloveCuffColor: 0x444444,
    accentHex: '#EF4444',
    buildScale: [1.07, 1.01, 1.06],
    bio: 'Heavy-shouldered bare-knuckle Karate striker in deep crimson trousers with explosive counters.',
  },
  {
    id: 'middle_eastern',
    name: 'Tariq',
    origin: 'Middle Eastern',
    defaultStyle: 1,
    portraitUrl: `${import.meta.env.BASE_URL}assets/aistudio/Meshy_AI_0867414353dc22a1e055a88924601529c82dd3261cd5c74a8bb2e7ab604e4524_08674143.png`,
    meshyShareUrl: 'https://www.meshy.ai/s/N47UgQ',
    skinColor: 0x996541,
    pantsColor: 0x1c1e21,
    pantsAccent: 0x111316,
    hairColor: 0x221b16,
    hairStyle: 'bald_beard',
    hasBelt: true,
    beltColor: 0x121316,
    hasGloves: true,
    gloveColor: 0x6e6556,
    gloveCuffColor: 0x28231e,
    accentHex: '#F59E0B',
    buildScale: [1.04, 1.0, 1.04],
    bio: 'Seasoned Muay Thai clinch master — weathered olive-gray MMA gloves, black gi pants, iron guard.',
  },
];

export const FIGHT_STYLES: FightStyleConfig[] = [
  {
    id: 1,
    name: 'Muay Thai',
    shortName: 'Muay Thai',
    specialty: 'Art of Eight Limbs — high square guard, horizontal elbows & roundhouse shin kicks',
    stanceDesc: 'High Thai guard, rhythmic lead-foot check bounce',
    techniques: ['Jab-Elbow', 'Cross-Elbow', 'Full-Hip Shin Roundhouse', 'Flying Thai Knee'],
    speedMult: 1.0,
    reachMult: 1.06,
    jumpMult: 1.0,
    headshotBonus: 1.04,
    captureWindowBonus: 0.14,
    accentHex: '#F59E0B',
  },
  {
    id: 2,
    name: 'Kung Fu Shaolin',
    shortName: 'Shaolin',
    specialty: 'Deep bow-and-horse stances, rapid tiger-palm chains & sweeping crescent kicks',
    stanceDesc: 'Low rooted bow stance, extended lead crane guard',
    techniques: ['Spear-Palm Thrust', 'Backfist Chain', 'Outside Crescent Kick', 'Dragon Leap'],
    speedMult: 1.24,
    reachMult: 1.02,
    jumpMult: 1.1,
    headshotBonus: 1.05,
    captureWindowBonus: 0.1,
    accentHex: '#F97316',
  },
  {
    id: 3,
    name: 'Capoeira',
    shortName: 'Capoeira',
    specialty: 'Flowing Ginga rhythm, low dodging weaves & whipping Meia Lua de Compasso kicks',
    stanceDesc: 'Continuous side-to-side Ginga rhythm & diagonal guard',
    techniques: ['Ginga Hook', 'Galopante Slap', 'Meia Lua Spinning Sweep', 'Armada Aerial Leap'],
    speedMult: 1.1,
    reachMult: 1.2,
    jumpMult: 1.3,
    headshotBonus: 1.0,
    captureWindowBonus: 0.06,
    accentHex: '#10B981',
  },
  {
    id: 4,
    name: 'Karate',
    shortName: 'Karate',
    specialty: 'Explosive Zenkutsu-dachi lunges, Hikite hip-retracted punches & chambered Mawashi-Geri',
    stanceDesc: 'Bladed side stance, chambered hip fist (Hikite)',
    techniques: ['Kizami-Zuki Snap', 'Gyaku-Zuki Reverse Punch', 'Chambered Mawashi-Geri', 'Tobi-Geri Dive'],
    speedMult: 1.14,
    reachMult: 1.06,
    jumpMult: 1.02,
    headshotBonus: 1.28,
    captureWindowBonus: 0.2,
    accentHex: '#EF4444',
  },
];

export const ARENAS: ArenaConfig[] = [
  {
    id: 'street',
    name: 'Street Field',
    subtitle: 'Twilight Urban Alley',
    radius: 10.5,
    isSquare: true,
    accentHex: '#F59E0B',
  },
  {
    id: 'ring',
    name: 'Pro Ring',
    subtitle: 'Championship Canvas',
    radius: 8.2,
    isSquare: true,
    accentHex: '#EF4444',
  },
  {
    id: 'mall',
    name: 'Grand Mall',
    subtitle: 'Sunlit Atrium Plaza',
    radius: 10.5,
    isSquare: true,
    accentHex: '#38BDF8',
  },
  {
    id: 'beach',
    name: 'Sunset Beach',
    subtitle: 'Coastal Sand Pit',
    radius: 10.5,
    isSquare: false,
    accentHex: '#FB923C',
  },
  {
    id: 'town',
    name: 'The Town',
    subtitle: '2v2 Dojos · 4-Corner War',
    radius: 30,
    isSquare: true,
    accentHex: '#10B981',
  },
];

export const MATCH_MODES: MatchModeConfig[] = [
  {
    id: '1v1',
    name: '1 vs 1 Duel',
    shortName: '1 vs 1',
    description: 'Head-to-head martial arts showdown.',
    maxPlayers: 2,
  },
  {
    id: '2v2',
    name: '2 vs 2 Ring Brawl',
    shortName: '2 vs 2',
    description: 'Two teams battling simultaneously in one arena.',
    maxPlayers: 4,
  },
  {
    id: 'ffa',
    name: '1 vs 3 Free-For-All',
    shortName: '4-Way FFA',
    description: 'Every fighter on their own — last standing wins.',
    maxPlayers: 4,
  },
];

export type FighterStateKind =
  | 'idle'
  | 'move'
  | 'run'
  | 'attack_left'
  | 'attack_right'
  | 'attack_kick'
  | 'block'
  | 'jump_attack'
  | 'jump_back'
  | 'downed'
  | 'standup'
  | 'capturing'
  | 'captured'
  | 'breaking'
  | 'stunned'
  | 'ko';

export interface FighterHUDState {
  id: string;
  uid?: string;
  characterId: CharacterId;
  name: string;
  origin: string;
  countryCode: string;
  flagImageUrl: string;
  entranceSongUrl: string;
  entranceSongTitle: string;
  portraitUrl: string;
  isPlayer: boolean;
  team: number;
  hp: number;
  maxHp: number;
  style: FightStyleId;
  state: FighterStateKind;
  consecutiveHitsTaken: number;
  headshotCount: number;
  isRunning: boolean;
  isBlocking: boolean;
  isDowned: boolean;
  isKO: boolean;
  captureTimer: number;
  capturedPart: 'arm' | 'leg' | null;
  kos: number;
  damageDealt: number;
  headshotsLanded: number;
  limbsBroken: number;
  role?: TownUnitRole;
  ownerMasterId?: string;
  isControlled?: boolean;
  isHealing?: boolean;
}

export interface TownUnitSummary {
  id: string;
  label: string;
  role: TownUnitRole;
  hp: number;
  maxHp: number;
  isKO: boolean;
  isControlled: boolean;
  isHealing: boolean;
  switchable: boolean;
}

export interface TownMinimapUnit {
  id: string;
  x: number;
  z: number;
  team: number;
  role: TownUnitRole;
  isControlled: boolean;
  isPlayerTeam: boolean;
  isKO: boolean;
  colorHex: string;
}

export interface TownHUDState {
  radius: number;
  controlledUnitId: string;
  controlledRole: TownUnitRole;
  controlledLabel: string;
  isHealing: boolean;
  playerCornerUnits: TownUnitSummary[];
  mastersAlive: number;
  alliedMastersAlive: number;
  enemyMastersAlive: number;
  isTeamWar: boolean;
  minimapUnits: TownMinimapUnit[];
  corners: Array<{
    index: number;
    label: string;
    team: number;
    isPlayerTeam: boolean;
    dojoX: number;
    dojoZ: number;
    hospitalX: number;
    hospitalZ: number;
    colorHex: string;
  }>;
}

export interface CombatCallout {
  id: number;
  text: string;
  subtext?: string;
  color: string;
  screenX: number;
  screenY: number;
  createdAt: number;
}

export interface MatchHUDState {
  playMode: EnginePlayMode;
  difficulty?: AiDifficultyId;
  fighters: FighterHUDState[];
  cameraMode: CameraMode;
  pointerLocked: boolean;
  playerAimZone: AimZone;
  aimScreenX: number;
  aimScreenY: number;
  lockedTargetName: string | null;
  lockedTargetDowned: boolean;
  matchTime: number;
  crowdHype: number;
  captureBanner: {
    role: 'capturer' | 'captured';
    timeLeft: number;
    limb: 'arm' | 'leg';
    otherName: string;
  } | null;
  callouts: CombatCallout[];
  winnerText: string | null;
  winnerReason: string | null;
  winnerFlagUrl?: string;
  winnerCountryCode?: string;
  winnerUid?: string;
  winnerEntranceSongTitle?: string;
  playerWon: boolean | null;
  town?: TownHUDState;
  replayProgress?: {
    currentTime: number;
    duration: number;
    paused: boolean;
    speed: number;
  };
}

export interface CareerStats {
  matchesPlayed: number;
  wins: number;
  losses: number;
  totalKOs: number;
  headshotKnockdowns: number;
  limbBreaks: number;
  faceStompFinishers: number;
  highestStreakDamage: number;
}

export const DEFAULT_CAREER_STATS: CareerStats = {
  matchesPlayed: 0,
  wins: 0,
  losses: 0,
  totalKOs: 0,
  headshotKnockdowns: 0,
  limbBreaks: 0,
  faceStompFinishers: 0,
  highestStreakDamage: 0,
};

// --- Cloud / Firestore Entities ---

export type ModerationStatus = 'active' | 'flagged' | 'removed';
export type SubscriptionStatus = 'clear' | 'due' | 'payment_sent' | 'frozen';
export type AccountModerationStatus = 'active' | 'frozen' | 'blocked';

export interface PlayerProfile {
  uid: string;
  displayName: string;
  countryCode: string;
  countryName: string;
  points: number;
  wins: number;
  losses: number;
  kos: number;
  limbsBroken: number;
  headshotsLanded: number;
  adSlotPriceUsd: number;
  paymentLink: string;
  flagImageUrl: string;
  flagStatus: ModerationStatus;
  entranceSongUrl: string;
  entranceSongTitle: string;
  songStatus: ModerationStatus;
  subscriptionDueUsd: number;
  subscriptionDueAt: unknown | null;
  subscriptionStatus: SubscriptionStatus;
  subscriptionPaymentNote: string;
  accountStatus?: AccountModerationStatus;
  frozenUntil?: unknown | null;
  accountNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminUserAccount {
  profile: PlayerProfile;
  email: string;
  photoURL: string;
}

export type AdStatus =
  | 'pending_player_approval'
  | 'awaiting_payment'
  | 'payment_sent'
  | 'active'
  | 'declined'
  | 'reported'
  | 'removed';

export interface SponsoredAd {
  id: string;
  sponsorId: string;
  sponsorName: string;
  targetPlayerId: string;
  targetPlayerName: string;
  brandName: string;
  tagline: string;
  imageUrl: string;
  linkUrl: string;
  priceUsd: number;
  platformFeeUsd: number;
  paymentNote: string;
  status: AdStatus;
  confirmedAt: unknown | null;
  expiresAt: unknown | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const PLATFORM_FEE_RATE = 0.2;
export const AD_DISPLAY_DAYS = 30;
export const AD_DISPLAY_MS = AD_DISPLAY_DAYS * 24 * 60 * 60 * 1000;

export function roundUsdCents(amountUsd: number): number {
  if (!Number.isFinite(amountUsd)) return 0;
  return Math.max(0, Math.round(amountUsd * 100));
}

export function roundUsd(amountUsd: number): number {
  return roundUsdCents(amountUsd) / 100;
}

export function calculatePlatformFeeUsd(priceUsd: number): number {
  const grossCents = roundUsdCents(priceUsd);
  return Math.round(grossCents * PLATFORM_FEE_RATE) / 100;
}

export function calculateFighterNetUsd(priceUsd: number): number {
  const grossCents = roundUsdCents(priceUsd);
  const feeCents = Math.round(grossCents * PLATFORM_FEE_RATE);
  return Math.max(0, grossCents - feeCents) / 100;
}

export function formatUsd(amountUsd: number): string {
  return roundUsd(amountUsd).toFixed(2);
}

export function timestampToMillis(ts: unknown): number | null {
  if (ts == null) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object') {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return null;
}

export function isAdExpired(ad: SponsoredAd, nowMs = Date.now()): boolean {
  if (ad.status !== 'active') return false;
  const expMs = timestampToMillis(ad.expiresAt);
  if (expMs !== null) return expMs <= nowMs;
  const confMs = timestampToMillis(ad.confirmedAt);
  if (confMs !== null) return confMs + AD_DISPLAY_MS <= nowMs;
  return false;
}

export function getAdRemainingDays(ad: SponsoredAd, nowMs = Date.now()): number | null {
  const expMs = timestampToMillis(ad.expiresAt);
  if (expMs === null) return null;
  const diff = expMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function isPlayerAccountBlocked(profile: PlayerProfile | null): boolean {
  return profile?.accountStatus === 'blocked';
}

export function isPlayerAdminFrozen(profile: PlayerProfile | null, nowMs = Date.now()): boolean {
  if (!profile || profile.accountStatus !== 'frozen') return false;
  const untilMs = timestampToMillis(profile.frozenUntil);
  if (untilMs !== null && untilMs <= nowMs) return false;
  return true;
}

export function isPlayerUnpaidFrozen(profile: PlayerProfile | null, nowMs = Date.now()): boolean {
  if (!profile) return false;
  const dueUsd = Number(profile.subscriptionDueUsd || 0);
  if (!Number.isFinite(dueUsd) || dueUsd <= 0) return false;
  if (profile.subscriptionStatus === 'frozen') return true;
  if (profile.subscriptionStatus === 'due') {
    const dueMs = timestampToMillis(profile.subscriptionDueAt);
    if (dueMs !== null && dueMs <= nowMs) return true;
  }
  return false;
}

export function isPlayerAccountFrozen(profile: PlayerProfile | null, nowMs = Date.now()): boolean {
  if (!profile) return false;
  if (isPlayerAccountBlocked(profile)) return true;
  if (isPlayerAdminFrozen(profile, nowMs)) return true;
  return isPlayerUnpaidFrozen(profile, nowMs);
}

export function getPlayerFreezeRemainingLabel(
  profile: PlayerProfile | null,
  nowMs = Date.now(),
): string | null {
  if (!profile || profile.accountStatus !== 'frozen') return null;
  const untilMs = timestampToMillis(profile.frozenUntil);
  if (untilMs === null) return 'Until unfrozen by Admin';
  const diff = untilMs - nowMs;
  if (diff <= 0) return null;
  const totalMins = Math.max(1, Math.ceil(diff / 60000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days >= 1) return `${days}d ${hours}h left`;
  if (hours >= 1) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

export interface RecordedParticipant {
  id: string;
  uid: string;
  name: string;
  countryCode: string;
  characterId: CharacterId;
  styleId: FightStyleId;
  team: number;
  flagImageUrl: string;
  entranceSongTitle: string;
}

export interface ReplayFighterPose {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  style: FightStyleId;
  state: FighterStateKind;
  isBlocking: boolean;
  isDowned: boolean;
  isKO: boolean;
}

export interface ReplayFrame {
  t: number;
  f: ReplayFighterPose[];
}

export const REPLAY_RETENTION_DAYS = 1;
export const REPLAY_RETENTION_MS = REPLAY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface RecordedMatch {
  id: string;
  createdByUid: string;
  arena: ArenaId;
  mode: MatchModeId;
  isPvp: boolean;
  winnerName: string;
  winnerCountry: string;
  winnerCharacter: CharacterId;
  winnerFlagUrl: string;
  durationSec: number;
  participants: RecordedParticipant[];
  replayFrames: ReplayFrame[];
  expiresAt?: unknown;
  createdAt?: unknown;
}

export function getRecordedMatchExpiresAtMs(
  match: Pick<RecordedMatch, 'createdAt' | 'expiresAt'>,
): number | null {
  const expMs = timestampToMillis(match.expiresAt);
  if (expMs !== null) return expMs;
  const createdMs = timestampToMillis(match.createdAt);
  if (createdMs !== null) return createdMs + REPLAY_RETENTION_MS;
  return null;
}

export function isRecordedMatchExpired(
  match: Pick<RecordedMatch, 'createdAt' | 'expiresAt'>,
  nowMs = Date.now(),
): boolean {
  const expMs = getRecordedMatchExpiresAtMs(match);
  return expMs !== null && expMs <= nowMs;
}

export function getReplayRemainingLabel(
  match: Pick<RecordedMatch, 'createdAt' | 'expiresAt'>,
  nowMs = Date.now(),
): string | null {
  const expMs = getRecordedMatchExpiresAtMs(match);
  if (expMs === null) return null;
  const diff = expMs - nowMs;
  if (diff <= 0) return 'Expired';
  const hours = Math.floor(diff / (60 * 60 * 1000));
  if (hours >= 1) return `${hours}h left`;
  const mins = Math.max(1, Math.ceil(diff / (60 * 1000)));
  return `${mins}m left`;
}

export type ReportTargetType = 'ad' | 'flag' | 'song';
export type ReportReason = 'nudity' | 'bad_language' | 'other';
export type ReportStatus = 'open' | 'removed' | 'kept';

export interface ContentReport {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerName: string;
  previewUrl: string;
  reason: ReportReason;
  details: string;
  reporterUid: string;
  reporterName: string;
  status: ReportStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminEmailEntry {
  email: string;
  addedByEmail: string;
  addedByUid: string;
  note: string;
  createdAt?: unknown;
}

export type PayPalCurrency = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD';
export type PayPalMode = 'sandbox' | 'live';

export interface PayPalSettings {
  enabled: boolean;
  mode: PayPalMode;
  merchantEmail: string;
  paypalMeHandle: string;
  clientId: string;
  currency: PayPalCurrency;
  instructions: string;
  updatedByEmail: string;
  updatedAt?: unknown;
}

export const DEFAULT_PAYPAL_SETTINGS: PayPalSettings = {
  enabled: false,
  mode: 'live',
  merchantEmail: '',
  paypalMeHandle: '',
  clientId: '',
  currency: 'USD',
  instructions:
    'Send your 20% monthly platform fee via PayPal, then paste your PayPal Transaction ID below for Admin confirmation.',
  updatedByEmail: '',
};

export function buildPayPalCheckoutUrl(
  settings: PayPalSettings,
  amount: number,
  fighterName?: string,
  fighterUid?: string,
): string | null {
  const cents = roundUsdCents(amount);
  if (!settings.enabled || cents <= 0) return null;
  const formattedAmount = (cents / 100).toFixed(2);
  const handle = settings.paypalMeHandle.trim().replace(/^@/, '').replace(/^\/+|\/+$/g, '');
  if (handle && /^[a-zA-Z0-9._-]+$/.test(handle)) {
    return `https://www.paypal.me/${encodeURIComponent(handle)}/${formattedAmount}${settings.currency}`;
  }
  const email = settings.merchantEmail.trim();
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const host = settings.mode === 'sandbox' ? 'www.sandbox.paypal.com' : 'www.paypal.com';
    const acctSuffix = fighterUid ? ` [${fighterUid.slice(0, 8)}]` : '';
    const itemName = fighterName
      ? `ARKAN 20% Fee - ${fighterName.slice(0, 28)}${acctSuffix}`
      : `ARKAN 20% Monthly Fee${acctSuffix}`;
    const params = new URLSearchParams({
      cmd: '_xclick',
      business: email,
      item_name: itemName,
      amount: formattedAmount,
      currency_code: settings.currency,
      no_shipping: '1',
    });
    return `https://${host}/cgi-bin/webscr?${params.toString()}`;
  }
  return null;
}

// --- Real-Time Multiplayer Room Types ---

export interface RoomSeat {
  seatIndex: number;
  clientId: string | null;
  uid: string;
  displayName: string;
  countryCode: string;
  countryName: string;
  flagImageUrl: string;
  entranceSongUrl: string;
  entranceSongTitle: string;
  team: number;
  characterId: CharacterId | null;
  styleId: FightStyleId | null;
  isAI: boolean;
}

export interface RoomSummary {
  roomId: string;
  roomName: string;
  hostName: string;
  arena: ArenaId;
  mode: MatchModeId;
  status: 'waiting' | 'countdown' | 'playing' | 'finished';
  seatedCount: number;
  maxPlayers: number;
  spectatorCount: number;
}

export interface RoomState extends RoomSummary {
  hostClientId: string;
  countdownEndsAt: number | null;
  seats: RoomSeat[];
}

export interface PvpFighterSyncState {
  seatIndex: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  seq: number;
  hp: number;
  maxHp: number;
  style: FightStyleId;
  state: FighterStateKind;
  stateTimer: number;
  stateDuration: number;
  isBlocking: boolean;
  isRunning: boolean;
  isDowned: boolean;
  isKO: boolean;
  consecutiveHitsTaken: number;
  headshotCount: number;
  capturedPart: 'arm' | 'leg' | null;
  captureTimer: number;
  kos: number;
  damageDealt: number;
  headshotsLanded: number;
  limbsBroken: number;
}

export interface PvpCombatEvent {
  type: 'hit' | 'capture' | 'break' | 'release' | 'style' | 'ko';
  attackerSeat: number;
  targetSeat: number;
  attackKind?: 'left' | 'right' | 'kick' | 'jump_body' | 'jump_face';
  aimZone?: AimZone;
  limb?: 'arm' | 'leg';
  style?: FightStyleId;
}

export function getCharacterConfig(id: CharacterId): CharacterConfig {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function getFightStyleConfig(id: FightStyleId): FightStyleConfig {
  return FIGHT_STYLES.find((s) => s.id === id) ?? FIGHT_STYLES[0];
}

export function getArenaConfig(id: ArenaId): ArenaConfig {
  return ARENAS.find((a) => a.id === id) ?? ARENAS[0];
}
