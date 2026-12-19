import { HERO_BY_ID } from '../data/heroes';
import { getHeroSpawnPosition } from '../data/mapConfig';
import type { DraftSlot, GameMode, HeroRuntimeState } from '../types/game';
import { grantXpAndGold } from './CombatSystem';

export function createHeroRuntimeState(slot: DraftSlot, mode: GameMode): HeroRuntimeState {
  const def = HERO_BY_ID[slot.heroId]!;
  const spawn = getHeroSpawnPosition(slot.team, slot.lane);
  const startingGold = mode === 'AWAKENING' ? 1250 : mode === 'PRACTICE' ? 3000 : 500;

  const hero: HeroRuntimeState = {
    id: slot.isPlayer ? 'player' : `hero-${slot.team.toLowerCase()}-${slot.slotIndex}`,
    definitionId: def.id,
    name: slot.displayName,
    team: slot.team,
    lane: slot.lane,
    isPlayer: slot.isPlayer,
    battleSpell: slot.battleSpell,
    x: spawn.x,
    z: spawn.z,
    facing: slot.team === 'ORDER' ? -Math.PI / 4 : (3 * Math.PI) / 4,
    vx: 0,
    vz: 0,
    radius: 0.95,

    airborneY: 0,
    airborneVelY: 0,
    dash: null,
    omnislash: null,
    comboSkill0Stage: 0,
    comboSkill0Window: 0,
    animState: 'IDLE',
    animTimer: 0,
    hitFlashTimer: 0,
    deathAnimTimer: 0,
    isMoving: false,

    level: 1,
    xp: 0,
    gold: startingGold,
    hp: def.baseStats.maxHp,
    mp: def.baseStats.maxMp,
    shield: 0,
    shieldUntil: 0,
    alive: true,
    respawnTimer: 0,

    stats: { ...def.baseStats, moveSpeed: Math.max(9.6, def.baseStats.moveSpeed + 1.8) },
    skillCooldowns: [0, 0, 0],
    battleSpellCooldown: 0,
    flaskCooldown: 0,
    teleportCooldown: 0,
    teleportChanneling: 0,
    attackCooldown: 0,
    basicAttackCounter: 0,
    passiveStacks: {},

    items: [],
    chosenEvolutions: [null, null],
    pendingEvolutionTier: null,

    buffs: [{ id: 'HOMEGUARD', remaining: 6.5 }],
    cc: { stunUntil: 0, rootUntil: 0, slowUntil: 0, slowFactor: 0 },
    untargetableUntil: 0,
    recallChanneling: 0,
    recallInterruptGrace: 0,

    inBushId: null,
    lastAttackedOrCastTime: -10,
    visibleToEnemy: true,

    kills: 0,
    deaths: 0,
    assists: 0,
    creepScore: 0,
    damageDealt: 0,
    damageTaken: 0,
    towerDamage: 0,
    reviveCooldown: 0,

    aiState: slot.lane === 'JUNGLE' ? 'JUNGLING' : 'LANING',
    aiFocusLane: slot.lane,
    aiPingResponseUntil: 0,
    aiPingTarget: null,
    aiPingType: null,

    recentDamagers: new Map(),
    recentHealers: new Map(),
  };

  if (mode === 'AWAKENING') {
    grantXpAndGold(hero, 420, 0, 0);
  }

  return hero;
}
