import { HERO_BY_ID } from '../data/heroes';
import { ITEM_BY_ID } from '../data/items';
import { LEVEL_XP_THRESHOLDS } from '../data/mapConfig';
import type {
  CombatStats,
  CrowdControlState,
  DamageType,
  FloatingTextEvent,
  HeroRuntimeState,
} from '../types/game';

export function distanceSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeEffectiveResistance(
  baseResistance: number,
  flatPen: number,
  percentPen: number
): number {
  const afterPercent = baseResistance * (1 - clamp(percentPen, 0, 0.85));
  return Math.max(0, afterPercent - flatPen);
}

export function computeMitigatedDamage(
  rawDamage: number,
  damageType: DamageType,
  targetArmor: number,
  targetMagicResist: number,
  attackerStats?: Partial<CombatStats>,
  extraArmorPenPercent = 0,
  extraMagicPenPercent = 0
): number {
  if (rawDamage <= 0) return 0;
  if (damageType === 'TRUE') return rawDamage;

  if (damageType === 'PHYSICAL') {
    const effArmor = computeEffectiveResistance(
      targetArmor,
      attackerStats?.armorPenFlat ?? 0,
      Math.min(0.85, (attackerStats?.armorPenPercent ?? 0) + extraArmorPenPercent)
    );
    return rawDamage * (600 / (600 + effArmor));
  }

  const effMr = computeEffectiveResistance(
    targetMagicResist,
    attackerStats?.magicPenFlat ?? 0,
    Math.min(0.85, (attackerStats?.magicPenPercent ?? 0) + extraMagicPenPercent)
  );
  return rawDamage * (600 / (600 + effMr));
}

export function recalculateHeroStats(hero: HeroRuntimeState, drakeStacks = 0): void {
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return;

  const lvlOffset = Math.max(0, hero.level - 1);
  const s: CombatStats = {
    ...def.baseStats,
    moveSpeed: Math.max(9.6, def.baseStats.moveSpeed + 1.8),
  };

  // Level growth
  for (const key of Object.keys(def.growthStats) as Array<keyof CombatStats>) {
    const growth = def.growthStats[key] ?? 0;
    s[key] += growth * lvlOffset;
  }

  // Item bonuses
  for (const itemId of hero.items) {
    const item = ITEM_BY_ID[itemId];
    if (!item) continue;
    for (const key of Object.keys(item.stats) as Array<keyof CombatStats>) {
      s[key] += item.stats[key] ?? 0;
    }
  }

  // Active Buffs & Drake team bonus
  if (drakeStacks > 0) {
    s.attackDamage += 22 * drakeStacks;
    s.abilityPower += 32 * drakeStacks;
    s.moveSpeed += 0.25 * drakeStacks;
  }

  for (const buff of hero.buffs) {
    if (buff.id === 'BLUE_BUFF') {
      s.cooldownReduction += 0.2;
      s.mpRegen += 12;
    } else if (buff.id === 'SANCTUM_HASTE') {
      s.moveSpeed += 1.6;
    }
  }

  // Evolution passive moveSpeed bonus if any
  for (const evo of hero.chosenEvolutions) {
    if (evo?.modifiers.moveSpeedBonus) {
      // Applied temporarily on cast or permanent small bump
      s.moveSpeed += evo.modifiers.moveSpeedBonus * 0.25;
    }
  }

  s.cooldownReduction = clamp(s.cooldownReduction, 0, 0.4);
  s.critChance = clamp(s.critChance, 0, 1);

  const prevMaxHp = hero.stats.maxHp || s.maxHp;
  const hpRatio = prevMaxHp > 0 ? hero.hp / prevMaxHp : 1;
  hero.stats = s;
  if (hero.alive) {
    hero.hp = clamp(hpRatio * s.maxHp, 1, s.maxHp);
    hero.mp = clamp(hero.mp, 0, s.maxMp);
  }
}

export function getEffectiveMoveSpeed(hero: HeroRuntimeState, currentTime: number): number {
  if (currentTime < hero.cc.stunUntil || currentTime < hero.cc.rootUntil) {
    return 0;
  }
  let speed = hero.stats.moveSpeed;
  if (hero.buffs.some((b) => b.id === 'HOMEGUARD')) {
    speed *= 1.58;
  }
  if (currentTime < hero.cc.slowUntil) {
    speed *= 1 - clamp(hero.cc.slowFactor, 0, 0.85);
  }
  return Math.max(1.8, speed);
}

export function applyControlEffect(
  cc: CrowdControlState,
  type: 'STUN' | 'ROOT' | 'SLOW',
  duration: number,
  currentTime: number,
  slowFactor = 0.35
): void {
  if (duration <= 0) return;
  if (type === 'STUN') {
    cc.stunUntil = Math.max(cc.stunUntil, currentTime + duration);
  } else if (type === 'ROOT') {
    cc.rootUntil = Math.max(cc.rootUntil, currentTime + duration);
  } else {
    cc.slowUntil = Math.max(cc.slowUntil, currentTime + duration);
    cc.slowFactor = Math.max(cc.slowFactor, slowFactor);
  }
}

export interface DamageResult {
  finalDamage: number;
  shieldAbsorbed: number;
  hpLost: number;
  killed: boolean;
  revivedByPassive: boolean;
  isCrit: boolean;
}

export function applyDamageToHero(
  target: HeroRuntimeState,
  rawDamage: number,
  damageType: DamageType,
  currentTime: number,
  attacker?: HeroRuntimeState | null,
  options?: {
    canCrit?: boolean;
    extraArmorPenPercent?: number;
    extraMagicPenPercent?: number;
    lifestealBonus?: number;
    floatingTexts?: FloatingTextEvent[];
    forceCrit?: boolean;
  }
): DamageResult {
  if (!target.alive || currentTime < target.untargetableUntil) {
    return {
      finalDamage: 0,
      shieldAbsorbed: 0,
      hpLost: 0,
      killed: false,
      revivedByPassive: false,
      isCrit: false,
    };
  }

  let effectiveRaw = rawDamage;
  let isCrit = false;

  if (damageType === 'PHYSICAL' && attacker && (options?.canCrit || options?.forceCrit)) {
    const critRoll = options.forceCrit ? 0 : Math.random();
    if (critRoll < attacker.stats.critChance) {
      isCrit = true;
      const hasCritAmp = attacker.items.some((id) => ITEM_BY_ID[id]?.passiveTag === 'CRIT_AMP');
      effectiveRaw *= hasCritAmp ? 2.1 : 1.75;
    }
  }

  // Executioner Fang passive: +12% damage to enemies below 45% HP
  if (
    attacker &&
    target.hp / target.stats.maxHp < 0.45 &&
    attacker.items.some((id) => ITEM_BY_ID[id]?.passiveTag === 'EXECUTE_BURN')
  ) {
    effectiveRaw *= 1.12;
  }

  const mitigated = computeMitigatedDamage(
    effectiveRaw,
    damageType,
    target.stats.armor,
    target.stats.magicResist,
    attacker?.stats,
    options?.extraArmorPenPercent ?? 0,
    options?.extraMagicPenPercent ?? 0
  );

  const finalDamage = Math.max(1, Math.round(mitigated));

  // Interrupt recall on hero/tower/significant damage
  if (target.recallChanneling > 0 && finalDamage >= 15) {
    target.recallChanneling = 0;
  }

  let remaining = finalDamage;
  let shieldAbsorbed = 0;

  if (target.shield > 0 && currentTime <= target.shieldUntil) {
    shieldAbsorbed = Math.min(target.shield, remaining);
    target.shield -= shieldAbsorbed;
    remaining -= shieldAbsorbed;
  } else {
    target.shield = 0;
  }

  const hpLost = Math.min(target.hp, remaining);
  target.hp -= hpLost;
  if (finalDamage > 0) {
    target.hitFlashTimer = 0.14;
    if (attacker) {
      target.buffs = target.buffs.filter((b) => b.id !== 'HOMEGUARD');
    }
  }

  target.damageTaken += finalDamage;
  if (attacker) {
    attacker.damageDealt += finalDamage;
    target.recentDamagers.set(attacker.id, currentTime);

    // Lifesteal / Spell vamp healing
    const vampRate =
      damageType === 'PHYSICAL'
        ? attacker.stats.lifesteal + (options?.lifestealBonus ?? 0)
        : damageType === 'MAGIC'
          ? attacker.stats.spellVamp
          : 0;
    if (vampRate > 0 && hpLost > 0) {
      const healAmt = Math.round(hpLost * vampRate);
      attacker.hp = Math.min(attacker.stats.maxHp, attacker.hp + healAmt);
    }
  }

  if (options?.floatingTexts && finalDamage > 0) {
    options.floatingTexts.push({
      id: `ft-${Math.random().toString(36).slice(2, 9)}`,
      x: target.x + (Math.random() - 0.5) * 1.2,
      z: target.z + (Math.random() - 0.5) * 1.2,
      text: `${isCrit ? '暴击 ' : ''}-${finalDamage}`,
      kind: isCrit
        ? 'crit'
        : damageType === 'TRUE'
          ? 'true'
          : damageType === 'MAGIC'
            ? 'magic'
            : 'phys',
      age: 0,
      duration: 0.75,
    });
  }

  // Check lethal
  if (target.hp <= 0) {
    // Check Phoenix Resurrection Armor passive
    const hasRevive = target.items.some((id) => ITEM_BY_ID[id]?.passiveTag === 'REVIVE_WARD');
    if (hasRevive && target.reviveCooldown <= 0 && !target.isDummy) {
      target.reviveCooldown = 120;
      target.hp = Math.round(target.stats.maxHp * 0.55);
      target.shield = Math.round(target.stats.maxHp * 0.15);
      target.shieldUntil = currentTime + 3;
      target.untargetableUntil = currentTime + 1.2;
      if (options?.floatingTexts) {
        options.floatingTexts.push({
          id: `ft-rev-${Math.random().toString(36).slice(2, 8)}`,
          x: target.x,
          z: target.z,
          text: '圣契复苏!',
          kind: 'heal',
          age: 0,
          duration: 1.2,
        });
      }
      return {
        finalDamage,
        shieldAbsorbed,
        hpLost,
        killed: false,
        revivedByPassive: true,
        isCrit,
      };
    }

    target.hp = 0;
    target.alive = false;
    target.animState = 'DEAD';
    target.deathAnimTimer = 1.0;
    return {
      finalDamage,
      shieldAbsorbed,
      hpLost,
      killed: true,
      revivedByPassive: false,
      isCrit,
    };
  }

  return {
    finalDamage,
    shieldAbsorbed,
    hpLost,
    killed: false,
    revivedByPassive: false,
    isCrit,
  };
}

export function healHero(
  target: HeroRuntimeState,
  amount: number,
  healer?: HeroRuntimeState | null,
  currentTime = 0,
  floatingTexts?: FloatingTextEvent[]
): number {
  if (!target.alive || amount <= 0) return 0;
  const actual = Math.min(target.stats.maxHp - target.hp, Math.round(amount));
  target.hp += actual;
  if (healer && healer.id !== target.id && actual > 0) {
    target.recentHealers.set(healer.id, currentTime);
  }
  if (floatingTexts && actual >= 20) {
    floatingTexts.push({
      id: `ft-heal-${Math.random().toString(36).slice(2, 8)}`,
      x: target.x,
      z: target.z,
      text: `+${actual}`,
      kind: 'heal',
      age: 0,
      duration: 0.75,
    });
  }
  return actual;
}

export function grantShield(
  target: HeroRuntimeState,
  shieldAmount: number,
  duration: number,
  currentTime: number
): void {
  if (!target.alive || shieldAmount <= 0) return;
  target.shield = Math.max(target.shield, Math.round(shieldAmount));
  target.shieldUntil = Math.max(target.shieldUntil, currentTime + duration);
}

export function grantXpAndGold(
  hero: HeroRuntimeState,
  xpGain: number,
  goldGain: number,
  drakeStacks = 0
): boolean {
  hero.gold += Math.round(goldGain);
  hero.xp += Math.round(xpGain);

  let leveledUp = false;
  while (
    hero.level < LEVEL_XP_THRESHOLDS.length &&
    hero.xp >= LEVEL_XP_THRESHOLDS[hero.level]
  ) {
    hero.level += 1;
    leveledUp = true;
  }

  if (leveledUp) {
    const prevMaxHp = hero.stats.maxHp;
    const prevMaxMp = hero.stats.maxMp;
    recalculateHeroStats(hero, drakeStacks);
    const hpBonus = Math.max(0, hero.stats.maxHp - prevMaxHp);
    const mpBonus = Math.max(0, hero.stats.maxMp - prevMaxMp);
    hero.hp = Math.min(hero.stats.maxHp, hero.hp + hpBonus + 120);
    hero.mp = Math.min(hero.stats.maxMp, hero.mp + mpBonus + 80);

    // Unlock pending evolution tier if eligible
    if (hero.level >= 4 && !hero.chosenEvolutions[0] && hero.pendingEvolutionTier === null) {
      hero.pendingEvolutionTier = 1;
    } else if (
      hero.level >= 8 &&
      hero.chosenEvolutions[0] &&
      !hero.chosenEvolutions[1] &&
      hero.pendingEvolutionTier === null
    ) {
      hero.pendingEvolutionTier = 2;
    }
  }

  return leveledUp;
}

export interface MultiKillState {
  firstBloodAwarded: boolean;
  heroStreaks: Map<string, { count: number; lastKillTime: number }>;
}

export function createMultiKillState(): MultiKillState {
  return {
    firstBloodAwarded: false,
    heroStreaks: new Map(),
  };
}

export interface KillOutcome {
  streakCount: number;
  announcementTitle: string;
  announcementSub: string;
  isFirstBlood: boolean;
  assistHeroIds: string[];
  bountyGold: number;
}

export function resolveHeroKill(
  victim: HeroRuntimeState,
  killer: HeroRuntimeState | null,
  allHeroes: HeroRuntimeState[],
  streakState: MultiKillState,
  currentTime: number
): KillOutcome {
  victim.deaths += 1;
  victim.respawnTimer = Math.min(32, 6 + victim.level * 1.4);
  victim.recallChanneling = 0;

  // Collect assists within 10 seconds
  const assistHeroIds: string[] = [];
  for (const [attackerId, ts] of victim.recentDamagers.entries()) {
    if (currentTime - ts <= 10 && attackerId !== killer?.id) {
      assistHeroIds.push(attackerId);
    }
  }
  if (killer) {
    for (const [healerId, ts] of killer.recentHealers.entries()) {
      if (currentTime - ts <= 8 && healerId !== killer.id && !assistHeroIds.includes(healerId)) {
        assistHeroIds.push(healerId);
      }
    }
  }
  victim.recentDamagers.clear();

  let isFirstBlood = false;
  let streakCount = 1;
  let bountyGold = 240 + victim.level * 15;

  if (killer) {
    killer.kills += 1;
    if (!streakState.firstBloodAwarded) {
      streakState.firstBloodAwarded = true;
      isFirstBlood = true;
      bountyGold += 120;
    }

    const prev = streakState.heroStreaks.get(killer.id);
    if (prev && currentTime - prev.lastKillTime <= 11) {
      streakCount = Math.min(5, prev.count + 1);
    }
    streakState.heroStreaks.set(killer.id, { count: streakCount, lastKillTime: currentTime });

    grantXpAndGold(killer, 160 + victim.level * 30, bountyGold);

    // Morgath Lv.8 Branch A: 血影收割 — reset Skill 1 on takedown
    const morgathReset = killer.chosenEvolutions.some((e) => e?.modifiers.resetOnTakedown);
    if (morgathReset) {
      killer.skillCooldowns[0] = 0;
      killer.skillCooldowns[2] *= 0.5;
      healHero(killer, killer.stats.maxHp * 0.14);
    }

    // Award assists
    for (const aid of assistHeroIds) {
      const ally = allHeroes.find((h) => h.id === aid);
      if (ally) {
        ally.assists += 1;
        grantXpAndGold(ally, 85 + victim.level * 15, Math.round(bountyGold * 0.45));
        if (ally.chosenEvolutions.some((e) => e?.modifiers.resetOnTakedown)) {
          ally.skillCooldowns[0] = 0;
          ally.skillCooldowns[2] *= 0.5;
        }
      }
    }
  }

  let announcementTitle = '击杀播报';
  if (isFirstBlood) {
    announcementTitle = '第一滴血 · FIRST BLOOD!';
  } else if (streakCount === 2) {
    announcementTitle = '双杀 · DOUBLE KILL!';
  } else if (streakCount === 3) {
    announcementTitle = '三连决胜 · TRIPLE KILL!';
  } else if (streakCount === 4) {
    announcementTitle = '四连超凡 · QUADRA KILL!';
  } else if (streakCount >= 5) {
    announcementTitle = '五连绝世 · PENTA KILL!';
  }

  const killerLabel = killer ? `${killer.name}` : '防御塔';
  const announcementSub = `${killerLabel} 击败了 ${victim.name}`;

  return {
    streakCount,
    announcementTitle,
    announcementSub,
    isFirstBlood,
    assistHeroIds,
    bountyGold,
  };
}
