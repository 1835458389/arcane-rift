import type {
  BattleSpellDefinition,
  BattleSpellId,
  HealingRelicState,
  InteractivePlantState,
  JungleCampKind,
  LaneId,
  MapObstacle,
  Team,
  TeleportGateState,
  Vec2,
} from '../types/game';

export const MAP_HALF_SIZE = 110;
export const MAP_SIZE = 220;

export const FOUNTAIN_POSITIONS: Record<Team, Vec2> = {
  ORDER: { x: -98, z: 98 },
  ABYSS: { x: 98, z: -98 },
};

export const NEXUS_POSITIONS: Record<Team, Vec2> = {
  ORDER: { x: -86, z: 86 },
  ABYSS: { x: 86, z: -86 },
};

export const LANE_WAYPOINTS: Record<'TOP' | 'MID' | 'BOT', Vec2[]> = {
  TOP: [
    { x: -86, z: 86 },
    { x: -90, z: 58 },
    { x: -90, z: 18 },
    { x: -90, z: -32 },
    { x: -90, z: -90 },
    { x: -32, z: -90 },
    { x: 18, z: -90 },
    { x: 58, z: -90 },
    { x: 86, z: -86 },
  ],
  MID: [
    { x: -86, z: 86 },
    { x: -62, z: 62 },
    { x: -42, z: 42 },
    { x: -22, z: 22 },
    { x: 0, z: 0 },
    { x: 22, z: -22 },
    { x: 42, z: -42 },
    { x: 62, z: -62 },
    { x: 86, z: -86 },
  ],
  BOT: [
    { x: -86, z: 86 },
    { x: -58, z: 90 },
    { x: -18, z: 90 },
    { x: 32, z: 90 },
    { x: 90, z: 90 },
    { x: 90, z: 32 },
    { x: 90, z: -18 },
    { x: 90, z: -58 },
    { x: 86, z: -86 },
  ],
};

export interface TowerBlueprint {
  id: string;
  team: Team;
  lane: LaneId;
  tier: 'OUTER' | 'INNER' | 'HIGH_GROUND' | 'NEXUS';
  name: string;
  x: number;
  z: number;
}

export const TOWER_BLUEPRINTS: TowerBlueprint[] = [
  // ORDER (Dawn Sanctum — Bottom-Left)
  { id: 'order-top-outer', team: 'ORDER', lane: 'TOP', tier: 'OUTER', name: '破晓上路一塔', x: -90, z: -26 },
  { id: 'order-top-inner', team: 'ORDER', lane: 'TOP', tier: 'INNER', name: '破晓上路二塔', x: -90, z: 22 },
  { id: 'order-top-hg', team: 'ORDER', lane: 'TOP', tier: 'HIGH_GROUND', name: '破晓上路高地塔', x: -90, z: 62 },
  { id: 'order-mid-outer', team: 'ORDER', lane: 'MID', tier: 'OUTER', name: '破晓中路一塔', x: -22, z: 22 },
  { id: 'order-mid-inner', team: 'ORDER', lane: 'MID', tier: 'INNER', name: '破晓中路二塔', x: -42, z: 42 },
  { id: 'order-mid-hg', team: 'ORDER', lane: 'MID', tier: 'HIGH_GROUND', name: '破晓中路高地塔', x: -62, z: 62 },
  { id: 'order-bot-outer', team: 'ORDER', lane: 'BOT', tier: 'OUTER', name: '破晓下路一塔', x: 26, z: 90 },
  { id: 'order-bot-inner', team: 'ORDER', lane: 'BOT', tier: 'INNER', name: '破晓下路二塔', x: -22, z: 90 },
  { id: 'order-bot-hg', team: 'ORDER', lane: 'BOT', tier: 'HIGH_GROUND', name: '破晓下路高地塔', x: -62, z: 90 },
  { id: 'order-nexus', team: 'ORDER', lane: 'MID', tier: 'NEXUS', name: '破晓圣殿主水晶', x: -86, z: 86 },

  // ABYSS (Crimson Citadel — Top-Right)
  { id: 'abyss-top-outer', team: 'ABYSS', lane: 'TOP', tier: 'OUTER', name: '深渊上路一塔', x: -26, z: -90 },
  { id: 'abyss-top-inner', team: 'ABYSS', lane: 'TOP', tier: 'INNER', name: '深渊上路二塔', x: 22, z: -90 },
  { id: 'abyss-top-hg', team: 'ABYSS', lane: 'TOP', tier: 'HIGH_GROUND', name: '深渊上路高地塔', x: 62, z: -90 },
  { id: 'abyss-mid-outer', team: 'ABYSS', lane: 'MID', tier: 'OUTER', name: '深渊中路一塔', x: 22, z: -22 },
  { id: 'abyss-mid-inner', team: 'ABYSS', lane: 'MID', tier: 'INNER', name: '深渊中路二塔', x: 42, z: -42 },
  { id: 'abyss-mid-hg', team: 'ABYSS', lane: 'MID', tier: 'HIGH_GROUND', name: '深渊中路高地塔', x: 62, z: -62 },
  { id: 'abyss-bot-outer', team: 'ABYSS', lane: 'BOT', tier: 'OUTER', name: '深渊下路一塔', x: 90, z: 26 },
  { id: 'abyss-bot-inner', team: 'ABYSS', lane: 'BOT', tier: 'INNER', name: '深渊下路二塔', x: 90, z: -22 },
  { id: 'abyss-bot-hg', team: 'ABYSS', lane: 'BOT', tier: 'HIGH_GROUND', name: '深渊下路高地塔', x: 90, z: -62 },
  { id: 'abyss-nexus', team: 'ABYSS', lane: 'MID', tier: 'NEXUS', name: '深渊契约主水晶', x: 86, z: -86 },
];

export const MAP_OBSTACLES: MapObstacle[] = [
  // ORDER High-Ground Base Fortress Perimeter Walls (leaving Top/Mid/Bot lane archway gates open)
  { id: 'wall-ord-top-l', kind: 'BOX', x: -101, z: 62, halfW: 5.0, halfD: 1.6, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-ord-top-mid', kind: 'BOX', x: -78, z: 62, halfW: 5.5, halfD: 1.6, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-ord-bot-mid', kind: 'BOX', x: -62, z: 78, halfW: 1.6, halfD: 5.5, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-ord-bot-r', kind: 'BOX', x: -62, z: 101, halfW: 1.6, halfD: 5.0, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },

  // ABYSS High-Ground Base Fortress Perimeter Walls
  { id: 'wall-aby-top-l', kind: 'BOX', x: 62, z: -101, halfW: 1.6, halfD: 5.0, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-aby-top-mid', kind: 'BOX', x: 62, z: -78, halfW: 1.6, halfD: 5.5, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-aby-bot-mid', kind: 'BOX', x: 78, z: -62, halfW: 5.5, halfD: 1.6, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },
  { id: 'wall-aby-bot-r', kind: 'BOX', x: 101, z: -62, halfW: 5.0, halfD: 1.6, height: 5.8, vaultable: true, style: 'FORTRESS_WALL' },

  // ORDER Jungle Sculpted Cliffs & Buff Pit Walls (vaultable for Flash & skill dashes)
  { id: 'cliff-ord-blue-n', kind: 'BOX', x: -56, z: 8, halfW: 9, halfD: 2.2, rotationY: 0.25, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-ord-blue-e', kind: 'BOX', x: -34, z: 16, halfW: 2.4, halfD: 8.5, rotationY: -0.3, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-ord-wolf-w', kind: 'BOX', x: -72, z: 24, halfW: 4.5, halfD: 9, height: 5.2, vaultable: false, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-ord-red-s', kind: 'BOX', x: -8, z: 56, halfW: 2.2, halfD: 9, rotationY: -0.25, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-ord-red-n', kind: 'BOX', x: -16, z: 34, halfW: 8.5, halfD: 2.4, rotationY: 0.3, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-ord-garg-s', kind: 'BOX', x: -24, z: 72, halfW: 9, halfD: 4.5, height: 5.2, vaultable: false, style: 'JUNGLE_CLIFF' },

  // ABYSS Jungle Sculpted Cliffs & Buff Pit Walls
  { id: 'cliff-aby-blue-s', kind: 'BOX', x: 56, z: -8, halfW: 9, halfD: 2.2, rotationY: 0.25, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-aby-blue-w', kind: 'BOX', x: 34, z: -16, halfW: 2.4, halfD: 8.5, rotationY: -0.3, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-aby-wolf-e', kind: 'BOX', x: 72, z: -24, halfW: 4.5, halfD: 9, height: 5.2, vaultable: false, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-aby-red-n', kind: 'BOX', x: 8, z: -56, halfW: 2.2, halfD: 9, rotationY: -0.25, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-aby-red-s', kind: 'BOX', x: 16, z: -34, halfW: 8.5, halfD: 2.4, rotationY: 0.3, height: 4.8, vaultable: true, style: 'JUNGLE_CLIFF' },
  { id: 'cliff-aby-garg-n', kind: 'BOX', x: 24, z: -72, halfW: 9, halfD: 4.5, height: 5.2, vaultable: false, style: 'JUNGLE_CLIFF' },

  // Boss Pit Amphitheater Back Walls (Arcane Lord at (-34,-34) opens toward river; Abyssal Drake at (34,34) opens toward river)
  { id: 'pit-lord-nw', kind: 'BOX', x: -42, z: -42, halfW: 9, halfD: 2.1, rotationY: Math.PI / 4, height: 5.0, vaultable: true, style: 'PIT_WALL' },
  { id: 'pit-lord-w', kind: 'BOX', x: -46, z: -30, halfW: 2.1, halfD: 6.5, height: 4.8, vaultable: true, style: 'PIT_WALL' },
  { id: 'pit-drake-se', kind: 'BOX', x: 42, z: 42, halfW: 9, halfD: 2.1, rotationY: Math.PI / 4, height: 5.0, vaultable: true, style: 'PIT_WALL' },
  { id: 'pit-drake-e', kind: 'BOX', x: 46, z: 30, halfW: 2.1, halfD: 6.5, height: 4.8, vaultable: true, style: 'PIT_WALL' },
];

export interface JungleCampBlueprint {
  id: string;
  kind: JungleCampKind;
  name: string;
  isBoss: boolean;
  isPassiveSpirit?: boolean;
  x: number;
  z: number;
  initialSpawnDelay: number;
  respawnDelay: number;
}

export const JUNGLE_CAMPS: JungleCampBlueprint[] = [
  // ORDER Jungle
  { id: 'order-blue', kind: 'BLUE_BUFF', name: '苍蓝奥术守卫', isBoss: false, x: -48, z: 16, initialSpawnDelay: 12, respawnDelay: 60 },
  { id: 'order-red', kind: 'RED_BUFF', name: '绯红熔岩魔像', isBoss: false, x: -16, z: 48, initialSpawnDelay: 12, respawnDelay: 60 },
  { id: 'order-wolves', kind: 'WOLF', name: '暗影裂爪狼群', isBoss: false, x: -60, z: 34, initialSpawnDelay: 10, respawnDelay: 45 },
  { id: 'order-gargoyles', kind: 'GARGOYLE', name: '玄武石像鬼', isBoss: false, x: -34, z: 60, initialSpawnDelay: 10, respawnDelay: 45 },
  { id: 'order-boars', kind: 'BOAR', name: '铁脊荒原野猪', isBoss: false, x: -30, z: 4, initialSpawnDelay: 10, respawnDelay: 42 },

  // ABYSS Jungle
  { id: 'abyss-blue', kind: 'BLUE_BUFF', name: '苍蓝奥术守卫', isBoss: false, x: 48, z: -16, initialSpawnDelay: 12, respawnDelay: 60 },
  { id: 'abyss-red', kind: 'RED_BUFF', name: '绯红熔岩魔像', isBoss: false, x: 16, z: -48, initialSpawnDelay: 12, respawnDelay: 60 },
  { id: 'abyss-wolves', kind: 'WOLF', name: '暗影裂爪狼群', isBoss: false, x: 60, z: -34, initialSpawnDelay: 10, respawnDelay: 45 },
  { id: 'abyss-gargoyles', kind: 'GARGOYLE', name: '玄武石像鬼', isBoss: false, x: 34, z: -60, initialSpawnDelay: 10, respawnDelay: 45 },
  { id: 'abyss-boars', kind: 'BOAR', name: '铁脊荒原野猪', isBoss: false, x: 30, z: -4, initialSpawnDelay: 10, respawnDelay: 42 },

  // Patrolling River Spirits
  { id: 'river-spirit-n', kind: 'RIVER_SPIRIT', name: '上河道巡逻河蟹', isBoss: false, isPassiveSpirit: true, x: -24, z: -24, initialSpawnDelay: 8, respawnDelay: 55 },
  { id: 'river-spirit-s', kind: 'RIVER_SPIRIT', name: '下河道巡逻河蟹', isBoss: false, isPassiveSpirit: true, x: 24, z: 24, initialSpawnDelay: 8, respawnDelay: 55 },

  // Dual River Boss Colosseums
  { id: 'boss-arcane-lord', kind: 'ARCANE_LORD', name: '奥术领主', isBoss: true, x: -34, z: -34, initialSpawnDelay: 85, respawnDelay: 110 },
  { id: 'boss-abyssal-drake', kind: 'ABYSSAL_DRAKE', name: '深渊巨龙', isBoss: true, x: 34, z: 34, initialSpawnDelay: 70, respawnDelay: 95 },
];

export interface RiverSanctumBlueprint {
  id: string;
  name: string;
  x: number;
  z: number;
}

export const RIVER_SANCTUMS: RiverSanctumBlueprint[] = [
  { id: 'sanctum-north', name: '上河道·星界圣坛', x: -46, z: -46 },
  { id: 'sanctum-south', name: '下河道·晨曦圣坛', x: 46, z: 46 },
];

export const HEALING_RELIC_SPOTS: Array<{ id: string; x: number; z: number }> = [
  { id: 'relic-ord-top', x: -91, z: -15 },
  { id: 'relic-ord-mid', x: -29, z: 29 },
  { id: 'relic-ord-bot', x: 15, z: 91 },
  { id: 'relic-aby-top', x: -15, z: -91 },
  { id: 'relic-aby-mid', x: 29, z: -29 },
  { id: 'relic-aby-bot', x: 91, z: 15 },
];

export const TELEPORT_GATES: TeleportGateState[] = [
  { id: 'gate-top-corner', name: '北境裂谷传送阵', x: -95, z: -95, destX: -20, destZ: -20, radius: 4.5 },
  { id: 'gate-bot-corner', name: '南境裂谷传送阵', x: 95, z: 95, destX: 20, destZ: 20, radius: 4.5 },
];

export const INTERACTIVE_PLANTS: Array<{ id: string; kind: 'BLAST_CONE' | 'SCRYER_BLOOM'; name: string; x: number; z: number }> = [
  { id: 'plant-blast-ord-blue', kind: 'BLAST_CONE', name: '爆裂晶锥', x: -42, z: 8 },
  { id: 'plant-blast-ord-red', kind: 'BLAST_CONE', name: '爆裂晶锥', x: -8, z: 42 },
  { id: 'plant-blast-aby-blue', kind: 'BLAST_CONE', name: '爆裂晶锥', x: 42, z: -8 },
  { id: 'plant-blast-aby-red', kind: 'BLAST_CONE', name: '爆裂晶锥', x: 8, z: -42 },
  { id: 'plant-scryer-north', kind: 'SCRYER_BLOOM', name: '探照魔花', x: -24, z: -10 },
  { id: 'plant-scryer-south', kind: 'SCRYER_BLOOM', name: '探照魔花', x: 24, z: 10 },
];

export interface ShadowBushZone {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export const SHADOW_BUSHES: ShadowBushZone[] = [
  // Mid lane river brushes
  { id: 'bush-mid-nw', x: -13, z: -8, radius: 4.2 },
  { id: 'bush-mid-se', x: 13, z: 8, radius: 4.2 },
  // Mid lane side alcoves
  { id: 'bush-mid-ord', x: -17, z: 27, radius: 3.8 },
  { id: 'bush-mid-aby', x: 17, z: -27, radius: 3.8 },
  // River boss bushes
  { id: 'bush-river-lord', x: -26, z: -26, radius: 4.0 },
  { id: 'bush-river-drake', x: 26, z: 26, radius: 4.0 },
  // Top lane brushes
  { id: 'bush-top-corner', x: -84, z: -84, radius: 4.6 },
  { id: 'bush-top-outer-w', x: -83, z: -42, radius: 4.0 },
  { id: 'bush-top-outer-n', x: -42, z: -83, radius: 4.0 },
  { id: 'bush-top-river', x: -62, z: -62, radius: 4.0 },
  // Bot lane brushes
  { id: 'bush-bot-corner', x: 84, z: 84, radius: 4.6 },
  { id: 'bush-bot-outer-s', x: 42, z: 83, radius: 4.0 },
  { id: 'bush-bot-outer-e', x: 83, z: 42, radius: 4.0 },
  { id: 'bush-bot-river', x: 62, z: 62, radius: 4.0 },
  // Jungle camp ambush brushes
  { id: 'bush-ord-blue', x: -42, z: 24, radius: 3.8 },
  { id: 'bush-ord-red', x: -24, z: 42, radius: 3.8 },
  { id: 'bush-aby-blue', x: 42, z: -24, radius: 3.8 },
  { id: 'bush-aby-red', x: 24, z: -42, radius: 3.8 },
];

export const BATTLE_SPELLS: Record<BattleSpellId, BattleSpellDefinition> = {
  FLASH: {
    id: 'FLASH',
    name: '星界闪现',
    cooldown: 45,
    description: '向朝向方向瞬间传送 11 米距离，可越过野区悬崖与城墙躲避致命控制。',
  },
  HASTE: {
    id: 'HASTE',
    name: '疾风圣行',
    cooldown: 38,
    description: '在 6 秒内获得 45% 移速加成并免疫 60% 减速效果，支援或追击利器。',
  },
  SMITE: {
    id: 'SMITE',
    name: '圣焰惩戒',
    cooldown: 25,
    description: '对最近野怪或小兵造成 950 点真实伤害并恢复自身 15% 已损生命；对敌方英雄造成 260 真实伤害并减速。',
  },
  HEAL: {
    id: 'HEAL',
    name: '晨曦圣愈',
    cooldown: 42,
    description: '立即为自身及周围 9 米友军回复 22% 最大生命值并提供 2 秒 25% 移速加成。',
  },
};

export const LEVEL_XP_THRESHOLDS = [
  0,     // Lv 1
  220,   // Lv 2
  520,   // Lv 3
  900,   // Lv 4 (Tier 1 Evolution)
  1380,  // Lv 5
  1960,  // Lv 6
  2640,  // Lv 7
  3420,  // Lv 8 (Tier 2 Ult Evolution)
  4320,  // Lv 9
  5340,  // Lv 10
  6480,  // Lv 11
  7740,  // Lv 12
  9120,  // Lv 13
  10640, // Lv 14
  12300, // Lv 15 Max
];

export function createInitialHealingRelics(): HealingRelicState[] {
  return HEALING_RELIC_SPOTS.map((r) => ({
    id: r.id,
    x: r.x,
    z: r.z,
    active: true,
    respawnTimer: 0,
  }));
}

export function createInitialInteractivePlants(): InteractivePlantState[] {
  return INTERACTIVE_PLANTS.map((p) => ({
    id: p.id,
    kind: p.kind,
    name: p.name,
    x: p.x,
    z: p.z,
    radius: 1.6,
    alive: true,
    respawnTimer: 0,
  }));
}

export function isPointInRiver(x: number, z: number): boolean {
  return Math.abs(x - z) <= 8.5 && Math.abs(x) <= 95 && Math.abs(z) <= 95;
}

export function findBushAt(x: number, z: number): string | null {
  for (const bush of SHADOW_BUSHES) {
    const dx = x - bush.x;
    const dz = z - bush.z;
    if (dx * dx + dz * dz <= bush.radius * bush.radius) {
      return bush.id;
    }
  }
  return null;
}

export function getHeroSpawnPosition(team: Team, lane: LaneId): Vec2 {
  const base = FOUNTAIN_POSITIONS[team];
  const sign = team === 'ORDER' ? 1 : -1;
  switch (lane) {
    case 'TOP':
      return { x: base.x + 2.8 * sign, z: base.z - 4.0 * sign };
    case 'MID':
      return { x: base.x + 4.2 * sign, z: base.z - 4.2 * sign };
    case 'BOT':
      return { x: base.x + 4.0 * sign, z: base.z - 2.0 * sign };
    case 'JUNGLE':
      return { x: base.x + 5.2 * sign, z: base.z - 2.5 * sign };
  }
}
