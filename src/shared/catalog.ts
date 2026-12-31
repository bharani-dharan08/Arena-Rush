export interface FighterArchetype {
  id: 'vanguard' | 'striker' | 'titan' | 'phantom';
  name: string;
  nickname: string;
  weightClass: string;
  stance: 'Orthodox' | 'Southpaw';
  style: string;
  heightScale: number;
  shoulderScale: number;
  reachMultiplier: number;
  speedMultiplier: number;
  powerMultiplier: number;
  staminaMultiplier: number;
  skinTone: string;
  trunksPrimary: string;
  trunksTrim: string;
  accentColor: string;
  hairColor: string;
  bootsColor: string;
  aiPolicy: 'brawler' | 'outboxer' | 'slugger' | 'counter';
}

export interface CosmeticItem {
  id: string;
  name: string;
  category: 'glove' | 'trunks_trim' | 'title';
  rarity: 'Standard' | 'Pro' | 'Elite' | 'Championship';
  assetKey: string;
  price: number;
  primaryHex: string;
  accentHex: string;
  description: string;
}

export interface AchievementDef {
  key: string;
  title: string;
  description: string;
  rewardCurrency: number;
}

export const FIGHTERS: FighterArchetype[] = [
  {
    id: 'vanguard',
    name: 'Marcus Vance',
    nickname: 'Vanguard',
    weightClass: 'Welterweight · 147 lb',
    stance: 'Orthodox',
    style: 'Balanced technician with crisp jabs and tight guard recovery.',
    heightScale: 1.0,
    shoulderScale: 1.0,
    reachMultiplier: 1.0,
    speedMultiplier: 1.0,
    powerMultiplier: 1.0,
    staminaMultiplier: 1.0,
    skinTone: '#b97e57',
    trunksPrimary: '#131926',
    trunksTrim: '#22d3ee',
    accentColor: '#22d3ee',
    hairColor: '#18181b',
    bootsColor: '#0f172a',
    aiPolicy: 'outboxer',
  },
  {
    id: 'striker',
    name: 'Ren Takahashi',
    nickname: 'Cobalt Flash',
    weightClass: 'Lightweight · 135 lb',
    stance: 'Southpaw',
    style: 'High-tempo footwork specialist built for slip-and-counter exchanges.',
    heightScale: 0.96,
    shoulderScale: 0.94,
    reachMultiplier: 0.97,
    speedMultiplier: 1.1,
    powerMultiplier: 0.93,
    staminaMultiplier: 1.08,
    skinTone: '#d9a984',
    trunksPrimary: '#1e1b2e',
    trunksTrim: '#8b5cf6',
    accentColor: '#8b5cf6',
    hairColor: '#11131a',
    bootsColor: '#1e1b4b',
    aiPolicy: 'counter',
  },
  {
    id: 'titan',
    name: 'Darius Kroll',
    nickname: 'Ironclad',
    weightClass: 'Heavyweight · 224 lb',
    stance: 'Orthodox',
    style: 'Heavy-handed power puncher whose hooks shatter tired guards.',
    heightScale: 1.06,
    shoulderScale: 1.14,
    reachMultiplier: 1.05,
    speedMultiplier: 0.91,
    powerMultiplier: 1.12,
    staminaMultiplier: 0.95,
    skinTone: '#6f4730',
    trunksPrimary: '#1f1715',
    trunksTrim: '#f59e0b',
    accentColor: '#f59e0b',
    hairColor: '#171717',
    bootsColor: '#1c1917',
    aiPolicy: 'slugger',
  },
  {
    id: 'phantom',
    name: 'Elena Morales',
    nickname: 'Switchblade',
    weightClass: 'Middleweight · 160 lb',
    stance: 'Southpaw',
    style: 'Relentless pressure boxer who cuts off the ring with sharp angles.',
    heightScale: 0.98,
    shoulderScale: 0.96,
    reachMultiplier: 1.02,
    speedMultiplier: 1.05,
    powerMultiplier: 0.99,
    staminaMultiplier: 1.04,
    skinTone: '#c68d65',
    trunksPrimary: '#1a1523',
    trunksTrim: '#e11d48',
    accentColor: '#f43f5e',
    hairColor: '#1e1410',
    bootsColor: '#18181b',
    aiPolicy: 'brawler',
  },
];

export const COSMETICS_CATALOG: CosmeticItem[] = [
  {
    id: 'obsidian_pro',
    name: 'Obsidian Pro 10oz',
    category: 'glove',
    rarity: 'Standard',
    assetKey: 'glove_obsidian',
    price: 0,
    primaryHex: '#1f2937',
    accentHex: '#22d3ee',
    description: 'Matte charcoal leather with electric-cyan wrist tape.',
  },
  {
    id: 'crimson_royal',
    name: 'Crimson Contender',
    category: 'glove',
    rarity: 'Standard',
    assetKey: 'glove_crimson',
    price: 150,
    primaryHex: '#991b1b',
    accentHex: '#f8fafc',
    description: 'Classic championship oxblood leather with white cuff lacing.',
  },
  {
    id: 'cobalt_strike',
    name: 'Cobalt Voltage',
    category: 'glove',
    rarity: 'Pro',
    assetKey: 'glove_cobalt',
    price: 300,
    primaryHex: '#0e7490',
    accentHex: '#67e8f9',
    description: 'Deep marine leather finished with high-contrast cyan trim.',
  },
  {
    id: 'violet_pulse',
    name: 'Ultraviolet Edge',
    category: 'glove',
    rarity: 'Pro',
    assetKey: 'glove_violet',
    price: 350,
    primaryHex: '#5b21b6',
    accentHex: '#c4b5fd',
    description: 'Satin violet tournament gloves with reinforced metallic cuffs.',
  },
  {
    id: 'amber_gold',
    name: 'Gilded Main Event',
    category: 'glove',
    rarity: 'Elite',
    assetKey: 'glove_gold',
    price: 600,
    primaryHex: '#b45309',
    accentHex: '#fde68a',
    description: 'Burnished championship gold leather reserved for ranked contenders.',
  },
  {
    id: 'titanium_wrap',
    name: 'Titanium Carbon',
    category: 'glove',
    rarity: 'Championship',
    assetKey: 'glove_titanium',
    price: 900,
    primaryHex: '#cbd5e1',
    accentHex: '#0f172a',
    description: 'Brushed platinum-silver finish with dark obsidian palm panels.',
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    key: 'first_bout',
    title: 'Ring Debut',
    description: 'Complete your first official Arena Rush match.',
    rewardCurrency: 100,
  },
  {
    key: 'first_ko',
    title: 'Lights Out',
    description: 'Score a knockout victory inside the ring.',
    rewardCurrency: 150,
  },
  {
    key: 'streak_3',
    title: 'Unstoppable',
    description: 'Win 3 consecutive matches.',
    rewardCurrency: 250,
  },
  {
    key: 'counter_master',
    title: 'Sweet Science',
    description: 'Deal over 140 damage in a single bout.',
    rewardCurrency: 200,
  },
  {
    key: 'veteran_10',
    title: 'Main Event Regular',
    description: 'Complete 10 recorded matches.',
    rewardCurrency: 300,
  },
  {
    key: 'champion_1100',
    title: 'Contender Tier',
    description: 'Reach 1100+ ranked rating in Season 1.',
    rewardCurrency: 400,
  },
];

export function getFighterById(id: string): FighterArchetype {
  return FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];
}

export function getCosmeticById(id: string): CosmeticItem {
  return COSMETICS_CATALOG.find((c) => c.id === id) ?? COSMETICS_CATALOG[0];
}
