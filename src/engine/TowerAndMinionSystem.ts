import { LANE_WAYPOINTS, TOWER_BLUEPRINTS } from '../data/mapConfig';
import type {
  FloatingTextEvent,
  HeroRuntimeState,
  MinionEntity,
  MinionType,
  ProjectileEntity,
  Team,
  TowerEntity,
} from '../types/game';
import { applyDamageToHero, distance, distanceSq, grantXpAndGold } from './CombatSystem';
import { resolveObstacleCollisions } from './MapCollisionSystem';

let nextMinionSeq = 1;

export function createTowers(): TowerEntity[] {
  return TOWER_BLUEPRINTS.map((bp) => ({
    id: bp.id,
    team: bp.team,
    lane: bp.lane,
    tier: bp.tier,
    name: bp.name,
    x: bp.x,
    z: bp.z,
    radius: bp.tier === 'NEXUS' ? 4.2 : 2.6,
    hp:
      bp.tier === 'NEXUS'
        ? 11000
        : bp.tier === 'HIGH_GROUND'
          ? 7400
          : bp.tier === 'INNER'
            ? 6200
            : 5200,
    maxHp:
      bp.tier === 'NEXUS'
        ? 11000
        : bp.tier === 'HIGH_GROUND'
          ? 7400
          : bp.tier === 'INNER'
            ? 6200
            : 5200,
    platings: bp.tier === 'OUTER' ? 4 : 0,
    attackDamage:
      bp.tier === 'NEXUS'
        ? 390
        : bp.tier === 'HIGH_GROUND'
          ? 340
          : bp.tier === 'INNER'
            ? 300
            : 270,
    attackRange: bp.tier === 'NEXUS' ? 12.2 : 10.6,
    attackCooldown: 0,
    alive: true,
    currentTargetId: null,
    consecutiveHeroShots: 0,
    backdoorShieldActive: true,
    alertHeroAggro: false,
  }));
}

export function isTowerVulnerable(tower: TowerEntity, allTowers: TowerEntity[]): boolean {
  if (!tower.alive) return false;
  if (tower.tier === 'OUTER') return true;
  if (tower.tier === 'INNER') {
    const outer = allTowers.find(
      (t) => t.team === tower.team && t.lane === tower.lane && t.tier === 'OUTER'
    );
    return !outer || !outer.alive;
  }
  if (tower.tier === 'HIGH_GROUND') {
    const inner = allTowers.find(
      (t) => t.team === tower.team && t.lane === tower.lane && t.tier === 'INNER'
    );
    return !inner || !inner.alive;
  }
  // NEXUS is vulnerable once at least 1 HIGH_GROUND tower of the same team has fallen
  return allTowers.some((t) => t.team === tower.team && t.tier === 'HIGH_GROUND' && !t.alive);
}

export function hasEnemyMinionsInTowerRange(
  tower: TowerEntity,
  minions: MinionEntity[]
): boolean {
  const rSq = tower.attackRange * tower.attackRange;
  for (const m of minions) {
    if (!m.alive || m.team === tower.team) continue;
    if (distanceSq(tower.x, tower.z, m.x, m.z) <= rSq) {
      return true;
    }
  }
  return false;
}

export function notifyHeroDamagedInTowerRange(
  victim: HeroRuntimeState,
  attacker: HeroRuntimeState,
  towers: TowerEntity[]
): void {
  if (victim.team === attacker.team) return;
  for (const tower of towers) {
    if (!tower.alive || tower.team !== victim.team) continue;
    const victimNearTower = distance(tower.x, tower.z, victim.x, victim.z) <= tower.attackRange + 2.5;
    const attackerInRange = distance(tower.x, tower.z, attacker.x, attacker.z) <= tower.attackRange;
    if (victimNearTower && attackerInRange) {
      if (tower.currentTargetId !== attacker.id) {
        tower.currentTargetId = attacker.id;
        tower.consecutiveHeroShots = 0;
      }
      tower.alertHeroAggro = true;
    }
  }
}

export function applyDamageToTower(
  tower: TowerEntity,
  rawDamage: number,
  attackerHero: HeroRuntimeState | null,
  minions: MinionEntity[],
  allTowers: TowerEntity[],
  floatingTexts?: FloatingTextEvent[],
  allHeroes?: HeroRuntimeState[]
): { actualDamage: number; destroyed: boolean; platesBroken: number } {
  if (!tower.alive || rawDamage <= 0) {
    return { actualDamage: 0, destroyed: false, platesBroken: 0 };
  }
  if (!isTowerVulnerable(tower, allTowers)) {
    return { actualDamage: 0, destroyed: false, platesBroken: 0 };
  }

  const hasMinions = hasEnemyMinionsInTowerRange(tower, minions);
  tower.backdoorShieldActive = !hasMinions;

  const mitigation = hasMinions ? 1.0 : 0.35;
  const actualDamage = Math.max(1, Math.round(rawDamage * mitigation));
  tower.hp = Math.max(0, tower.hp - actualDamage);

  if (attackerHero) {
    attackerHero.towerDamage += actualDamage;
    attackerHero.damageDealt += actualDamage;
  }

  // Outer tower Gold Plating shatter rewards
  let platesBroken = 0;
  if (tower.tier === 'OUTER' && tower.platings > 0) {
    const remainingThresholdPlates = Math.ceil((tower.hp / tower.maxHp) * 4);
    while (tower.platings > Math.max(0, remainingThresholdPlates)) {
      tower.platings -= 1;
      platesBroken += 1;
      if (attackerHero) {
        grantXpAndGold(attackerHero, 45, 120, 0);
      } else if (allHeroes) {
        const nearby = allHeroes.filter(
          (h) => h.alive && h.team !== tower.team && distance(h.x, h.z, tower.x, tower.z) <= 13
        );
        for (const nh of nearby) grantXpAndGold(nh, 35, Math.round(120 / Math.max(1, nearby.length)), 0);
      }
      if (floatingTexts) {
        floatingTexts.push({
          id: `ft-plt-${Math.random().toString(36).slice(2, 8)}`,
          x: tower.x,
          z: tower.z,
          text: '+120 镀层赏金!',
          kind: 'gold',
          age: 0,
          duration: 1.15,
        });
      }
    }
  }

  if (floatingTexts && actualDamage > 0) {
    floatingTexts.push({
      id: `ft-twr-${Math.random().toString(36).slice(2, 8)}`,
      x: tower.x,
      z: tower.z,
      text: hasMinions ? `-${actualDamage}` : `壁垒 -${actualDamage}`,
      kind: hasMinions ? 'phys' : 'true',
      age: 0,
      duration: 0.7,
    });
  }

  if (tower.hp <= 0) {
    tower.alive = false;
    tower.currentTargetId = null;
    tower.alertHeroAggro = false;
    return { actualDamage, destroyed: true, platesBroken };
  }

  return { actualDamage, destroyed: false, platesBroken };
}

export function spawnMinionWave(
  waveIndex: number,
  minions: MinionEntity[],
  titanTeam?: Team | null
): void {
  const lanes: Array<'TOP' | 'MID' | 'BOT'> = ['TOP', 'MID', 'BOT'];
  const includeSiege = waveIndex % 3 === 0;

  for (const team of ['ORDER', 'ABYSS'] as const) {
    for (const lane of lanes) {
      const waypoints = LANE_WAYPOINTS[lane];
      const spawnPt = team === 'ORDER' ? waypoints[0] : waypoints[waypoints.length - 1];
      const startWpIdx = team === 'ORDER' ? 1 : waypoints.length - 2;

      const templateList: MinionType[] = ['MELEE', 'MELEE', 'RANGED'];
      if (includeSiege) templateList.push('SIEGE');
      if (titanTeam === team && lane === 'MID') templateList.push('TITAN');

      templateList.forEach((mType, idx) => {
        const offset = (idx - 1) * 1.45;
        const hpScale = 1 + waveIndex * 0.06;
        const baseHp =
          mType === 'TITAN' ? 3600 : mType === 'SIEGE' ? 1400 : mType === 'MELEE' ? 720 : 480;
        const atk =
          mType === 'TITAN' ? 155 : mType === 'SIEGE' ? 82 : mType === 'MELEE' ? 38 : 50;
        const gold = mType === 'TITAN' ? 160 : mType === 'SIEGE' ? 92 : mType === 'MELEE' ? 45 : 52;

        minions.push({
          id: `m-${team.toLowerCase()}-${lane.toLowerCase()}-${nextMinionSeq++}`,
          team,
          lane,
          type: mType,
          x: spawnPt.x + offset,
          z: spawnPt.z - offset,
          facing: team === 'ORDER' ? -Math.PI / 4 : (3 * Math.PI) / 4,
          radius: mType === 'TITAN' ? 1.65 : mType === 'SIEGE' ? 1.1 : 0.78,
          airborneY: 0,
          airborneVelY: 0,
          hp: Math.round(baseHp * hpScale),
          maxHp: Math.round(baseHp * hpScale),
          attackDamage: Math.round(atk * (1 + waveIndex * 0.03)),
          armor: mType === 'TITAN' ? 95 : mType === 'SIEGE' ? 45 : 15,
          moveSpeed: mType === 'TITAN' ? 6.6 : 8.2,
          attackRange: mType === 'RANGED' ? 7.6 : mType === 'SIEGE' ? 8.6 : 2.4,
          attackCooldown: 0,
          goldValue: gold,
          xpValue: mType === 'TITAN' ? 130 : mType === 'SIEGE' ? 80 : 50,
          waypointIndex: startWpIdx,
          alive: true,
          inBushId: null,
          lastAttackedTime: -10,
          visibleToEnemy: true,
          targetId: null,
          hitFlashTimer: 0,
        });
      });
    }
  }
}

export function resolveMinionDeath(
  minion: MinionEntity,
  killerHero: HeroRuntimeState | null,
  allHeroes: HeroRuntimeState[],
  drakeStacksByTeam: Record<Team, number>,
  floatingTexts?: FloatingTextEvent[]
): void {
  if (minion.alive) return;
  const enemyTeam: Team = minion.team === 'ORDER' ? 'ABYSS' : 'ORDER';

  if (killerHero && killerHero.team === enemyTeam) {
    const bonusGold = Math.round(minion.goldValue * 1.4);
    grantXpAndGold(
      killerHero,
      minion.xpValue,
      bonusGold,
      drakeStacksByTeam[killerHero.team]
    );
    killerHero.creepScore += 1;
    if (floatingTexts) {
      floatingTexts.push({
        id: `ft-gold-${Math.random().toString(36).slice(2, 8)}`,
        x: minion.x,
        z: minion.z,
        text: `+${bonusGold} 金`,
        kind: 'gold',
        age: 0,
        duration: 0.9,
      });
    }
  }

  const soakRadiusSq = 18 * 18;
  for (const h of allHeroes) {
    if (!h.alive || h.team !== enemyTeam || h.id === killerHero?.id) continue;
    if (distanceSq(h.x, h.z, minion.x, minion.z) <= soakRadiusSq) {
      const passiveGold = Math.round(minion.goldValue * 0.45);
      grantXpAndGold(h, Math.round(minion.xpValue * 0.75), passiveGold, drakeStacksByTeam[h.team]);
    }
  }
}

export function updateTowers(
  dt: number,
  towers: TowerEntity[],
  minions: MinionEntity[],
  heroes: HeroRuntimeState[],
  projectiles: ProjectileEntity[],
  currentTime: number
): void {
  for (const tower of towers) {
    if (!tower.alive) continue;
    tower.attackCooldown = Math.max(0, tower.attackCooldown - dt);
    tower.backdoorShieldActive = !hasEnemyMinionsInTowerRange(tower, minions);

    const rSq = tower.attackRange * tower.attackRange;
    let chosenMinion: MinionEntity | null = null;
    let chosenHero: HeroRuntimeState | null = null;

    if (tower.currentTargetId) {
      const existingHero = heroes.find(
        (h) =>
          h.id === tower.currentTargetId &&
          h.alive &&
          h.team !== tower.team &&
          currentTime >= h.untargetableUntil &&
          distanceSq(tower.x, tower.z, h.x, h.z) <= rSq
      );
      if (existingHero) {
        chosenHero = existingHero;
      } else {
        const existingMinion = minions.find(
          (m) =>
            m.id === tower.currentTargetId &&
            m.alive &&
            m.team !== tower.team &&
            distanceSq(tower.x, tower.z, m.x, m.z) <= rSq
        );
        if (existingMinion) {
          chosenMinion = existingMinion;
        } else {
          tower.currentTargetId = null;
          tower.consecutiveHeroShots = 0;
          tower.alertHeroAggro = false;
        }
      }
    }

    if (!chosenHero && !chosenMinion) {
      let bestDistSq = rSq;
      for (const m of minions) {
        if (!m.alive || m.team === tower.team) continue;
        const dSq = distanceSq(tower.x, tower.z, m.x, m.z);
        if (dSq <= bestDistSq) {
          bestDistSq = dSq;
          chosenMinion = m;
        }
      }
      if (chosenMinion) {
        tower.currentTargetId = chosenMinion.id;
        tower.alertHeroAggro = false;
        tower.consecutiveHeroShots = 0;
      } else {
        let bestHeroDistSq = rSq;
        for (const h of heroes) {
          if (!h.alive || h.team === tower.team || currentTime < h.untargetableUntil) continue;
          const dSq = distanceSq(tower.x, tower.z, h.x, h.z);
          if (dSq <= bestHeroDistSq) {
            bestHeroDistSq = dSq;
            chosenHero = h;
          }
        }
        if (chosenHero) {
          tower.currentTargetId = chosenHero.id;
          tower.alertHeroAggro = true;
          tower.consecutiveHeroShots = 0;
        }
      }
    }

    if (tower.attackCooldown <= 0 && (chosenHero || chosenMinion)) {
      tower.attackCooldown = 1.1;
      const targetX = chosenHero ? chosenHero.x : chosenMinion!.x;
      const targetZ = chosenHero ? chosenHero.z : chosenMinion!.z;
      const targetId = chosenHero ? chosenHero.id : chosenMinion!.id;

      let damage = tower.attackDamage;
      if (chosenHero) {
        const mult = 1 + Math.min(3, tower.consecutiveHeroShots) * 0.35;
        damage = Math.round(damage * mult);
        tower.consecutiveHeroShots += 1;
      }

      projectiles.push({
        id: `prj-twr-${Math.random().toString(36).slice(2, 9)}`,
        ownerId: tower.id,
        team: tower.team,
        kind: 'TOWER_LASER',
        x: tower.x,
        z: tower.z,
        vx: 0,
        vz: 0,
        targetId,
        targetX,
        targetZ,
        speed: 36,
        radius: 0.45,
        maxRange: 34,
        traveled: 0,
        pierce: false,
        hitIds: new Set(),
        damage,
        damageType: 'PHYSICAL',
        color: tower.team === 'ORDER' ? 0x38bdf8 : 0xef4444,
        alive: true,
      });
    }
  }
}

export function updateMinions(
  dt: number,
  minions: MinionEntity[],
  heroes: HeroRuntimeState[],
  towers: TowerEntity[],
  allTowers: TowerEntity[],
  drakeStacksByTeam: Record<Team, number>,
  floatingTexts: FloatingTextEvent[],
  currentTime: number
): void {
  for (const m of minions) {
    if (!m.alive) continue;
    m.attackCooldown = Math.max(0, m.attackCooldown - dt);
    if (m.hitFlashTimer && m.hitFlashTimer > 0) {
      m.hitFlashTimer = Math.max(0, m.hitFlashTimer - dt);
    }

    if (m.airborneY > 0 || m.airborneVelY !== 0) {
      m.airborneY += m.airborneVelY * dt;
      m.airborneVelY -= 32 * dt;
      if (m.airborneY <= 0) {
        m.airborneY = 0;
        m.airborneVelY = 0;
      }
    }

    const searchRange = Math.max(m.attackRange + 2.5, 9.5);
    const searchSq = searchRange * searchRange;

    let targetMinion: MinionEntity | null = null;
    let bestMinionDist = searchSq;
    for (const other of minions) {
      if (!other.alive || other.team === m.team) continue;
      const dSq = distanceSq(m.x, m.z, other.x, other.z);
      if (dSq <= bestMinionDist) {
        bestMinionDist = dSq;
        targetMinion = other;
      }
    }

    let targetTower: TowerEntity | null = null;
    if (!targetMinion) {
      let bestTowerDist = searchSq;
      for (const twr of towers) {
        if (!twr.alive || twr.team === m.team || !isTowerVulnerable(twr, allTowers)) continue;
        const dSq = distanceSq(m.x, m.z, twr.x, twr.z);
        if (dSq <= bestTowerDist) {
          bestTowerDist = dSq;
          targetTower = twr;
        }
      }
    }

    let targetHero: HeroRuntimeState | null = null;
    if (!targetMinion && !targetTower) {
      let bestHeroDist = searchSq;
      for (const h of heroes) {
        if (!h.alive || h.team === m.team || !h.visibleToEnemy || currentTime < h.untargetableUntil) {
          continue;
        }
        const dSq = distanceSq(m.x, m.z, h.x, h.z);
        if (dSq <= bestHeroDist) {
          bestHeroDist = dSq;
          targetHero = h;
        }
      }
    }

    const activeTarget = targetMinion ?? targetTower ?? targetHero;
    if (activeTarget) {
      const dist = distance(m.x, m.z, activeTarget.x, activeTarget.z);
      const effectiveRange =
        m.attackRange + (targetTower ? targetTower.radius * 0.7 : 0.45);
      m.facing = Math.atan2(activeTarget.x - m.x, activeTarget.z - m.z);

      if (dist <= effectiveRange) {
        if (m.attackCooldown <= 0) {
          m.attackCooldown = 1.15;
          m.lastAttackedTime = currentTime;
          if (targetMinion) {
            targetMinion.hp -= m.attackDamage;
            targetMinion.hitFlashTimer = 0.09;
            if (targetMinion.hp <= 0) {
              targetMinion.hp = 0;
              targetMinion.alive = false;
              resolveMinionDeath(targetMinion, null, heroes, drakeStacksByTeam, floatingTexts);
            }
          } else if (targetTower) {
            applyDamageToTower(targetTower, m.attackDamage, null, minions, allTowers, undefined, heroes);
          } else if (targetHero) {
            applyDamageToHero(targetHero, m.attackDamage, 'PHYSICAL', currentTime, null);
          }
        }
        continue;
      }

      const nx = (activeTarget.x - m.x) / dist;
      const nz = (activeTarget.z - m.z) / dist;
      const moved = resolveObstacleCollisions(m.x + nx * m.moveSpeed * dt, m.z + nz * m.moveSpeed * dt, m.radius);
      m.x = moved.x;
      m.z = moved.z;
      continue;
    }

    const laneKey = m.lane === 'JUNGLE' ? 'MID' : m.lane;
    const waypoints = LANE_WAYPOINTS[laneKey];
    const wp = waypoints[m.waypointIndex];
    if (!wp) continue;

    const distToWp = distance(m.x, m.z, wp.x, wp.z);
    if (distToWp < 3.0) {
      if (m.team === 'ORDER' && m.waypointIndex < waypoints.length - 1) {
        m.waypointIndex += 1;
      } else if (m.team === 'ABYSS' && m.waypointIndex > 0) {
        m.waypointIndex -= 1;
      }
    } else {
      m.facing = Math.atan2(wp.x - m.x, wp.z - m.z);
      const moved = resolveObstacleCollisions(
        m.x + ((wp.x - m.x) / distToWp) * m.moveSpeed * dt,
        m.z + ((wp.z - m.z) / distToWp) * m.moveSpeed * dt,
        m.radius
      );
      m.x = moved.x;
      m.z = moved.z;
    }
  }
}
