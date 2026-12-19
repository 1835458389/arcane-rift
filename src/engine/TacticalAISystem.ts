import { HERO_BY_ID, HEROES } from '../data/heroes';
import {
  FOUNTAIN_POSITIONS,
  LANE_WAYPOINTS,
  NEXUS_POSITIONS,
  SHADOW_BUSHES,
} from '../data/mapConfig';
import type {
  BattleSpellId,
  DraftSlot,
  HealingRelicState,
  HeroRuntimeState,
  JungleMonsterEntity,
  LaneId,
  MinionEntity,
  PingSignal,
  RiverSanctumState,
  Team,
  TowerEntity,
  Vec2,
} from '../types/game';
import { distance, distanceSq } from './CombatSystem';
import { buyItem, getQuickBuyRecommendations, selectEvolution } from './ShopAndEvolutionSystem';
import { hasEnemyMinionsInTowerRange, isTowerVulnerable } from './TowerAndMinionSystem';

const TEAM_LANE_PLAN: Array<{ lane: LaneId; preferredHeroId: string; spell: BattleSpellId }> = [
  { lane: 'TOP', preferredHeroId: 'lingxiao', spell: 'FLASH' },
  { lane: 'JUNGLE', preferredHeroId: 'morgath', spell: 'SMITE' },
  { lane: 'MID', preferredHeroId: 'seraphina', spell: 'FLASH' },
  { lane: 'BOT', preferredHeroId: 'kaelen', spell: 'HASTE' },
  { lane: 'BOT', preferredHeroId: 'aurelia', spell: 'HEAL' },
];

export function buildBalancedTeam(
  playerHeroId: string,
  playerSpell: BattleSpellId,
  playerTeam: Team = 'ORDER'
): DraftSlot[] {
  const slots: DraftSlot[] = [];
  const playerDef = HERO_BY_ID[playerHeroId] ?? HEROES[0];

  const buildSide = (team: Team, includePlayer: boolean) => {
    const usedHeroes = new Set<string>();
    const sideSlots: DraftSlot[] = [];

    let playerSlotIdx = TEAM_LANE_PLAN.findIndex((p) => p.preferredHeroId === playerDef.id);
    if (playerSlotIdx === -1) {
      playerSlotIdx = TEAM_LANE_PLAN.findIndex((p) => p.lane === playerDef.recommendedLane);
    }
    if (playerSlotIdx === -1) playerSlotIdx = 0;

    if (includePlayer) {
      usedHeroes.add(playerDef.id);
    }

    for (let i = 0; i < 5; i++) {
      const plan = TEAM_LANE_PLAN[i];
      if (includePlayer && i === playerSlotIdx) {
        sideSlots.push({
          slotIndex: slots.length + i,
          team,
          lane: playerDef.recommendedLane,
          heroId: playerDef.id,
          battleSpell: playerSpell,
          isPlayer: true,
          displayName: `${playerDef.name} (你)`,
        });
        continue;
      }

      let chosenHeroId = plan.preferredHeroId;
      if (usedHeroes.has(chosenHeroId)) {
        const fallback = HEROES.find((h) => !usedHeroes.has(h.id)) ?? HEROES[i % HEROES.length];
        chosenHeroId = fallback.id;
      }
      usedHeroes.add(chosenHeroId);
      const heroDef = HERO_BY_ID[chosenHeroId]!;

      sideSlots.push({
        slotIndex: slots.length + i,
        team,
        lane: plan.lane,
        heroId: heroDef.id,
        battleSpell: plan.spell,
        isPlayer: false,
        displayName: `${heroDef.name} · AI`,
      });
    }

    slots.push(...sideSlots);
  };

  buildSide(playerTeam, true);
  buildSide(playerTeam === 'ORDER' ? 'ABYSS' : 'ORDER', false);
  return slots;
}

export interface AIActionsSink {
  moveHeroToward: (hero: HeroRuntimeState, tx: number, tz: number, dt: number) => void;
  basicAttackTarget: (
    hero: HeroRuntimeState,
    targetKind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER',
    targetId: string
  ) => void;
  castSkill: (hero: HeroRuntimeState, skillIndex: 0 | 1 | 2, targetX: number, targetZ: number) => void;
  castBattleSpell: (hero: HeroRuntimeState, targetX: number, targetZ: number) => void;
  startRecall: (hero: HeroRuntimeState) => void;
}

export function respondToPing(allHeroes: HeroRuntimeState[], ping: PingSignal, currentTime: number): void {
  for (const h of allHeroes) {
    if (h.isPlayer || !h.alive || h.team !== ping.team || h.isDummy) continue;
    const dist = distance(h.x, h.z, ping.x, ping.z);
    if (dist <= 95 || ping.type === 'BOSS' || ping.type === 'GATHER') {
      h.aiPingType = ping.type;
      h.aiPingTarget = { x: ping.x, z: ping.z };
      h.aiPingResponseUntil = currentTime + 14;

      if (ping.type === 'RETREAT') {
        h.aiState = 'RETREAT';
      } else if (ping.type === 'BOSS') {
        h.aiState = 'OBJECTIVE';
      } else if (ping.type === 'ATTACK' || ping.type === 'GATHER') {
        h.aiState = 'GANKING';
      }
    }
  }
}

function getLaneMeetPoint(lane: LaneId, team: Team, matchTime: number): Vec2 {
  const laneKey = lane === 'JUNGLE' ? 'MID' : lane;
  const wps = LANE_WAYPOINTS[laneKey];
  const centerIdx = Math.floor((wps.length - 1) / 2);
  const offset = matchTime > 150 ? (team === 'ORDER' ? 1 : -1) : 0;
  const idx = Math.max(0, Math.min(wps.length - 1, centerIdx + offset));
  const pt = wps[idx];
  // Slight side bias so opposing laners meet briskly at river clash without hugging far back
  const sideBias = team === 'ORDER' ? -3.5 : 3.5;
  return { x: pt.x + sideBias, z: pt.z - sideBias };
}

export function updateAIHero(
  dt: number,
  hero: HeroRuntimeState,
  allHeroes: HeroRuntimeState[],
  minions: MinionEntity[],
  towers: TowerEntity[],
  monsters: JungleMonsterEntity[],
  sanctums: RiverSanctumState[],
  matchTime: number,
  drakeStacks: number,
  actions: AIActionsSink,
  relics: HealingRelicState[] = []
): void {
  if (!hero.alive || hero.isPlayer || hero.isDummy || hero.dash || hero.omnislash) return;
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return;

  const isDuelPractice = allHeroes.filter((h) => !h.isDummy).length <= 2;
  const effectiveLane: LaneId = isDuelPractice ? 'MID' : hero.lane;

  if (hero.pendingEvolutionTier !== null) {
    const branchChoice: 0 | 1 = hero.kills >= hero.deaths ? 1 : 0;
    selectEvolution(hero, branchChoice, drakeStacks);
  }

  const fountain = FOUNTAIN_POSITIONS[hero.team];
  const nearFountain = distance(hero.x, hero.z, fountain.x, fountain.z) < 16;
  if (nearFountain || hero.gold >= 680) {
    const recs = getQuickBuyRecommendations(hero);
    for (const r of recs) {
      if (r.affordable) {
        buyItem(hero, r.item.id, drakeStacks);
      }
    }
  }

  const hpRatio = hero.hp / hero.stats.maxHp;
  const enemyTowerAggro = towers.some(
    (t) =>
      t.alive &&
      t.team !== hero.team &&
      t.currentTargetId === hero.id &&
      distance(hero.x, hero.z, t.x, t.z) <= t.attackRange + 2.2
  );

  if (hero.recallChanneling > 0) {
    if (hpRatio > 0.88) {
      hero.recallChanneling = 0;
    } else {
      return;
    }
  }

  if (hpRatio < 0.25 || enemyTowerAggro) {
    hero.aiState = 'RETREAT';
  } else if (hero.aiState === 'RETREAT' && hpRatio >= 0.7 && !enemyTowerAggro) {
    hero.aiState = effectiveLane === 'JUNGLE' ? 'JUNGLING' : 'LANING';
  }

  if (hero.aiState === 'RETREAT') {
    if (nearFountain) return;
    if (hpRatio < 0.52 && !enemyTowerAggro) {
      const nearbyRelic = relics.find((r) => r.active && distance(hero.x, hero.z, r.x, r.z) < 18);
      if (nearbyRelic) {
        actions.moveHeroToward(hero, nearbyRelic.x, nearbyRelic.z, dt);
        return;
      }
    }
    if (hpRatio < 0.28 && hero.battleSpellCooldown <= 0 && (hero.battleSpell === 'HEAL' || hero.battleSpell === 'HASTE')) {
      actions.castBattleSpell(hero, fountain.x, fountain.z);
    }
    const anyEnemyNear = allHeroes.some(
      (e) => e.alive && e.team !== hero.team && distance(e.x, e.z, hero.x, hero.z) < 14
    );
    const distBase = distance(hero.x, hero.z, fountain.x, fountain.z);
    if (!anyEnemyNear && !enemyTowerAggro && distBase > 30 && hpRatio < 0.36) {
      actions.startRecall(hero);
      return;
    }
    actions.moveHeroToward(hero, fountain.x, fountain.z, dt);
    return;
  }

  const visibleEnemies = allHeroes.filter(
    (e) =>
      e.alive &&
      e.team !== hero.team &&
      (e.visibleToEnemy || distance(e.x, e.z, hero.x, hero.z) < 18) &&
      matchTime >= e.untargetableUntil
  );

  if (hero.aiPingTarget && matchTime < hero.aiPingResponseUntil) {
    const distPing = distance(hero.x, hero.z, hero.aiPingTarget.x, hero.aiPingTarget.z);
    if (hero.aiPingType === 'BOSS') {
      const nearestBoss = monsters.find(
        (m) => m.alive && m.isBoss && distance(m.x, m.z, hero.aiPingTarget!.x, hero.aiPingTarget!.z) < 22
      );
      if (nearestBoss) {
        engageMonster(dt, hero, nearestBoss, actions);
        return;
      }
    }
    if (distPing > 10 && visibleEnemies.every((e) => distance(e.x, e.z, hero.x, hero.z) > 16)) {
      actions.moveHeroToward(hero, hero.aiPingTarget.x, hero.aiPingTarget.z, dt);
      return;
    }
  } else {
    hero.aiPingTarget = null;
    hero.aiPingType = null;
  }

  // Evaluate best hero target within expanded tactical awareness range (26m)
  const engageRadius = 26;
  let bestEnemy: HeroRuntimeState | null = null;
  let bestScore = -Infinity;
  for (const e of visibleEnemies) {
    const d = distance(hero.x, hero.z, e.x, e.z);
    if (d > engageRadius) continue;
    const enemyHpRatio = e.hp / e.stats.maxHp;
    const lowHpScore = (1 - enemyHpRatio) * 68;
    const distScore = (engageRadius - d) * 3.1;
    const roleBonus =
      (def.role === 'ASSASSIN' || def.role === 'WARRIOR') && e.stats.maxHp < 3400 ? 28 : 0;
    const executeBonus = enemyHpRatio < 0.35 ? 32 : 0;
    const score = lowHpScore + distScore + roleBonus + executeBonus;
    if (score > bestScore) {
      bestScore = score;
      bestEnemy = e;
    }
  }

  if (bestEnemy) {
    const enemyUnderUnsafeTower = towers.some(
      (t) =>
        t.alive &&
        t.team === bestEnemy!.team &&
        distance(bestEnemy!.x, bestEnemy!.z, t.x, t.z) <= t.attackRange &&
        !hasEnemyMinionsInTowerRange(t, minions)
    );
    if (enemyUnderUnsafeTower && bestEnemy.hp / bestEnemy.stats.maxHp > 0.24) {
      bestEnemy = null;
    }
  }

  if (bestEnemy) {
    const d = distance(hero.x, hero.z, bestEnemy.x, bestEnemy.z);
    const enemyHpRatio = bestEnemy.hp / bestEnemy.stats.maxHp;

    // Assassin / Warrior bush ambush setup when enemy is approaching at medium range
    if (
      (def.role === 'ASSASSIN' || def.role === 'WARRIOR') &&
      hpRatio > 0.65 &&
      d > 11.5 &&
      d < 20 &&
      matchTime - hero.lastAttackedOrCastTime > 3.5
    ) {
      const ambushBush = SHADOW_BUSHES.find(
        (b) =>
          distance(hero.x, hero.z, b.x, b.z) < 6.5 &&
          distance(bestEnemy!.x, bestEnemy!.z, b.x, b.z) < d
      );
      if (ambushBush) {
        hero.aiState = 'GANKING';
        if (distance(hero.x, hero.z, ambushBush.x, ambushBush.z) > 1.2) {
          actions.moveHeroToward(hero, ambushBush.x, ambushBush.z, dt);
        }
        return;
      }
    }

    hero.aiState = matchTime > 150 ? 'TEAMFIGHT' : 'LANING';

    if (def.role === 'SUPPORT') {
      const injuredAlly = allHeroes.find(
        (a) => a.alive && a.team === hero.team && a.hp / a.stats.maxHp < 0.74 && distance(a.x, a.z, hero.x, hero.z) <= 10
      );
      if (injuredAlly) {
        if (hero.skillCooldowns[1] <= 0) actions.castSkill(hero, 1, injuredAlly.x, injuredAlly.z);
        if (hero.skillCooldowns[2] <= 0 && injuredAlly.hp / injuredAlly.stats.maxHp < 0.55) {
          actions.castSkill(hero, 2, injuredAlly.x, injuredAlly.z);
        }
      }
    }

    // Lead with skill combos; save ultimate for <68% HP targets or multi-hero clumps
    const nearbyEnemiesCount = visibleEnemies.filter(
      (e) => distance(e.x, e.z, bestEnemy!.x, bestEnemy!.z) <= 7.5
    ).length;
    const skillPriority: Array<0 | 1 | 2> =
      enemyHpRatio < 0.68 || nearbyEnemiesCount >= 2 ? [2, 0, 1] : [0, 1, 2];

    for (const sIdx of skillPriority) {
      const skill = def.skills[sIdx];
      if (sIdx === 2 && enemyHpRatio > 0.78 && nearbyEnemiesCount < 2 && hpRatio > 0.5) continue;
      if (hero.skillCooldowns[sIdx] <= 0 && hero.mp >= skill.manaCost && d <= skill.range + 1.5) {
        // Slight target-velocity lead prediction for skillshots
        const leadX = bestEnemy.x + bestEnemy.vx * 0.16;
        const leadZ = bestEnemy.z + bestEnemy.vz * 0.16;
        actions.castSkill(hero, sIdx, leadX, leadZ);
        break;
      }
    }

    if (hero.battleSpellCooldown <= 0) {
      if (hero.battleSpell === 'HEAL' && hpRatio < 0.52) {
        actions.castBattleSpell(hero, hero.x, hero.z);
      } else if (hero.battleSpell === 'SMITE' && d <= 9.5 && enemyHpRatio < 0.45) {
        actions.castBattleSpell(hero, bestEnemy.x, bestEnemy.z);
      } else if (hero.battleSpell === 'HASTE' && d > def.attackRange + 1.5 && enemyHpRatio < 0.52) {
        actions.castBattleSpell(hero, bestEnemy.x, bestEnemy.z);
      } else if (hero.battleSpell === 'FLASH' && d > def.attackRange + 2.5 && enemyHpRatio < 0.28) {
        actions.castBattleSpell(hero, bestEnemy.x, bestEnemy.z);
      }
    }

    // Active orb-walking & tactical strafing between auto attacks
    const dx = bestEnemy.x - hero.x;
    const dz = bestEnemy.z - hero.z;
    const safeDist = Math.max(0.01, d);
    const nx = dx / safeDist;
    const nz = dz / safeDist;
    const strafeSign = (hero.id.charCodeAt(hero.id.length - 1) % 2 === 0 ? 1 : -1) *
      (Math.sin(matchTime * 1.7 + hero.x * 0.2) >= 0 ? 1 : -1);

    if (def.isRanged) {
      if (d <= def.attackRange && hero.attackCooldown <= 0.04) {
        actions.basicAttackTarget(hero, 'HERO', bestEnemy.id);
      } else if (d < def.attackRange * 0.66 && enemyHpRatio > 0.25) {
        // Kite backward + weave laterally
        const kiteX = hero.x - nx * 4.5 + -nz * strafeSign * 2.5;
        const kiteZ = hero.z - nz * 4.5 + nx * strafeSign * 2.5;
        actions.moveHeroToward(hero, kiteX, kiteZ, dt);
      } else if (d <= def.attackRange && hero.attackCooldown > 0.12) {
        // Lateral orb-walk weave while waiting for next shot
        const weaveX = hero.x + -nz * strafeSign * 3.0;
        const weaveZ = hero.z + nx * strafeSign * 3.0;
        actions.moveHeroToward(hero, weaveX, weaveZ, dt);
      } else {
        actions.moveHeroToward(hero, bestEnemy.x, bestEnemy.z, dt);
      }
    } else {
      if (d <= def.attackRange && hero.attackCooldown <= 0.04) {
        actions.basicAttackTarget(hero, 'HERO', bestEnemy.id);
      } else if (d <= def.attackRange && hero.attackCooldown > 0.14) {
        // Step forward/around target between melee swings to stick onto fleeing foes
        const stickX = bestEnemy.x + -nz * strafeSign * 1.4;
        const stickZ = bestEnemy.z + nx * strafeSign * 1.4;
        actions.moveHeroToward(hero, stickX, stickZ, dt);
      } else {
        actions.moveHeroToward(hero, bestEnemy.x, bestEnemy.z, dt);
      }
    }
    return;
  }

  // Roam to assist nearby ally skirmishing with an enemy hero (within 34m)
  const skirmishEnemy = visibleEnemies.find((e) => {
    const dToMe = distance(hero.x, hero.z, e.x, e.z);
    if (dToMe > 36) return false;
    return allHeroes.some(
      (ally) =>
        ally.alive &&
        ally.team === hero.team &&
        ally.id !== hero.id &&
        distance(ally.x, ally.z, e.x, e.z) <= 14
    );
  });
  if (skirmishEnemy && hpRatio > 0.55) {
    hero.aiState = 'GANKING';
    actions.moveHeroToward(hero, skirmishEnemy.x, skirmishEnemy.z, dt);
    return;
  }

  // Contest neutral River Sanctums within 28m
  for (const s of sanctums) {
    if (s.owner === null && s.cooldownRemaining <= 0 && distance(hero.x, hero.z, s.x, s.z) < 28) {
      hero.aiState = 'OBJECTIVE';
      actions.moveHeroToward(hero, s.x, s.z, dt);
      return;
    }
  }

  // Jungler clear + Boss contests + early gank rotations
  if (effectiveLane === 'JUNGLE' && matchTime < 220) {
    // Look for active River Boss when healthy
    const liveBoss = monsters.find(
      (m) => m.alive && m.isBoss && matchTime > 75 && hpRatio > 0.65 && distance(hero.x, hero.z, m.x, m.z) < 42
    );
    if (liveBoss) {
      hero.aiState = 'OBJECTIVE';
      engageMonster(dt, hero, liveBoss, actions);
      return;
    }
    hero.aiState = 'JUNGLING';
    const camp = monsters
      .filter((m) => m.alive && (!m.isBoss || matchTime > 95))
      .sort((a, b) => distanceSq(hero.x, hero.z, a.x, a.z) - distanceSq(hero.x, hero.z, b.x, b.z))[0];
    if (camp && distance(hero.x, hero.z, camp.x, camp.z) < 62) {
      engageMonster(dt, hero, camp, actions);
      return;
    }
  }

  hero.aiState = matchTime > 155 ? 'TEAMFIGHT' : 'LANING';

  const targetTower = towers
    .filter(
      (t) =>
        t.alive &&
        t.team !== hero.team &&
        isTowerVulnerable(t, towers) &&
        distance(hero.x, hero.z, t.x, t.z) < 28 &&
        hasEnemyMinionsInTowerRange(t, minions)
    )
    .sort((a, b) => distanceSq(hero.x, hero.z, a.x, a.z) - distanceSq(hero.x, hero.z, b.x, b.z))[0];

  if (targetTower) {
    const d = distance(hero.x, hero.z, targetTower.x, targetTower.z);
    if (d <= def.attackRange + targetTower.radius * 0.5) {
      actions.basicAttackTarget(hero, 'TOWER', targetTower.id);
    } else {
      actions.moveHeroToward(hero, targetTower.x, targetTower.z, dt);
    }
    return;
  }

  const targetMinion = minions
    .filter((m) => m.alive && m.team !== hero.team && distance(hero.x, hero.z, m.x, m.z) < 26)
    .sort((a, b) => {
      const aLow = a.hp < hero.stats.attackDamage * 1.2 ? -18 : 0;
      const bLow = b.hp < hero.stats.attackDamage * 1.2 ? -18 : 0;
      return distance(hero.x, hero.z, a.x, a.z) + aLow - (distance(hero.x, hero.z, b.x, b.z) + bLow);
    })[0];

  if (targetMinion) {
    const d = distance(hero.x, hero.z, targetMinion.x, targetMinion.z);
    if (d <= def.attackRange) {
      if (hero.skillCooldowns[0] <= 0 && hero.mp > hero.stats.maxMp * 0.4 && def.skills[0].targeting !== 'SELF') {
        actions.castSkill(hero, 0, targetMinion.x, targetMinion.z);
      }
      actions.basicAttackTarget(hero, 'MINION', targetMinion.id);
    } else {
      actions.moveHeroToward(hero, targetMinion.x, targetMinion.z, dt);
    }
    return;
  }

  if (def.role === 'SUPPORT' && !isDuelPractice) {
    const adc = allHeroes.find(
      (a) =>
        a.alive &&
        a.team === hero.team &&
        a.id !== hero.id &&
        (HERO_BY_ID[a.definitionId]?.role === 'MARKSMAN' || a.lane === 'BOT')
    );
    if (adc && distance(hero.x, hero.z, adc.x, adc.z) > 7.5) {
      actions.moveHeroToward(hero, adc.x - 2.5, adc.z + 2.5, dt);
      return;
    }
  }

  const enemyNexus = NEXUS_POSITIONS[hero.team === 'ORDER' ? 'ABYSS' : 'ORDER'];
  // Mid/late-game grouping toward Mid lane push / objective
  const groupPushLane = matchTime > 165 ? 'MID' : effectiveLane;
  const anchor =
    matchTime > 200
      ? { x: enemyNexus.x * 0.42, z: enemyNexus.z * 0.42 }
      : getLaneMeetPoint(groupPushLane, hero.team, matchTime);

  const alliedMinionLead = minions
    .filter((m) => m.alive && m.team === hero.team && m.lane === (groupPushLane === 'JUNGLE' ? 'MID' : groupPushLane))
    .sort(
      (a, b) =>
        distanceSq(a.x, a.z, enemyNexus.x, enemyNexus.z) -
        distanceSq(b.x, b.z, enemyNexus.x, enemyNexus.z)
    )[0];

  // Early game (first 25s): race directly to lane clash point ahead of minions using Homeguard
  const moveTarget =
    alliedMinionLead && matchTime > 20
      ? {
          x: alliedMinionLead.x + (hero.team === 'ORDER' ? -2.2 : 2.2),
          z: alliedMinionLead.z + (hero.team === 'ORDER' ? 2.2 : -2.2),
        }
      : anchor;

  if (distance(hero.x, hero.z, moveTarget.x, moveTarget.z) > 2.2) {
    actions.moveHeroToward(hero, moveTarget.x, moveTarget.z, dt);
  }
}

function engageMonster(
  dt: number,
  hero: HeroRuntimeState,
  monster: JungleMonsterEntity,
  actions: AIActionsSink
): void {
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return;
  const d = distance(hero.x, hero.z, monster.x, monster.z);
  if (d <= def.attackRange + monster.radius * 0.45) {
    if (hero.battleSpell === 'SMITE' && hero.battleSpellCooldown <= 0 && monster.hp <= 980) {
      actions.castBattleSpell(hero, monster.x, monster.z);
    }
    if (hero.skillCooldowns[0] <= 0 && hero.mp > 120) {
      actions.castSkill(hero, 0, monster.x, monster.z);
    }
    actions.basicAttackTarget(hero, 'MONSTER', monster.id);
  } else {
    actions.moveHeroToward(hero, monster.x, monster.z, dt);
  }
}
