import { findBushAt } from '../data/mapConfig';
import type {
  HeroRuntimeState,
  MinionEntity,
  RiverSanctumState,
  Team,
  TowerEntity,
} from '../types/game';
import { distanceSq } from './CombatSystem';

export function isUnitVisibleToTeam(
  unitX: number,
  unitZ: number,
  unitBushId: string | null,
  lastAttackTime: number,
  viewerTeam: Team,
  heroes: HeroRuntimeState[],
  minions: MinionEntity[],
  towers: TowerEntity[],
  sanctums: RiverSanctumState[],
  currentTime: number
): boolean {
  // Check captured River Sanctum vision
  for (const s of sanctums) {
    if (s.owner !== viewerTeam) continue;
    if (distanceSq(unitX, unitZ, s.x, s.z) <= s.visionRadius * s.visionRadius) {
      if (!unitBushId || currentTime - lastAttackTime <= 1.5) {
        return true;
      }
    }
  }

  // Check alive allied towers (radius 14)
  for (const t of towers) {
    if (!t.alive || t.team !== viewerTeam) continue;
    if (distanceSq(unitX, unitZ, t.x, t.z) <= 196) {
      return true;
    }
  }

  // Check allied heroes (radius 17)
  let inVisionRange = false;
  let viewerInSameBush = false;

  for (const h of heroes) {
    if (!h.alive || h.team !== viewerTeam) continue;
    if (distanceSq(unitX, unitZ, h.x, h.z) <= 289) {
      inVisionRange = true;
      if (unitBushId && h.inBushId === unitBushId) {
        viewerInSameBush = true;
      }
    }
  }

  // Check allied minions (radius 11)
  for (const m of minions) {
    if (!m.alive || m.team !== viewerTeam) continue;
    if (distanceSq(unitX, unitZ, m.x, m.z) <= 121) {
      inVisionRange = true;
      if (unitBushId && m.inBushId === unitBushId) {
        viewerInSameBush = true;
      }
    }
  }

  if (!inVisionRange) return false;
  if (!unitBushId) return true;

  // Inside Shadow Veil bush: hidden unless revealed by attack/cast within 1.5s or viewer in same bush
  if (viewerInSameBush) return true;
  return currentTime - lastAttackTime <= 1.5;
}

export function updateVision(
  heroes: HeroRuntimeState[],
  minions: MinionEntity[],
  towers: TowerEntity[],
  sanctums: RiverSanctumState[],
  currentTime: number,
  playerTeam: Team = 'ORDER'
): void {
  for (const h of heroes) {
    h.inBushId = findBushAt(h.x, h.z);
  }
  for (const m of minions) {
    m.inBushId = findBushAt(m.x, m.z);
  }

  for (const h of heroes) {
    if (!h.alive) {
      h.visibleToEnemy = false;
      continue;
    }
    const enemyTeam: Team = h.team === 'ORDER' ? 'ABYSS' : 'ORDER';
    h.visibleToEnemy = isUnitVisibleToTeam(
      h.x,
      h.z,
      h.inBushId,
      h.lastAttackedOrCastTime,
      enemyTeam,
      heroes,
      minions,
      towers,
      sanctums,
      currentTime
    );
  }

  for (const m of minions) {
    if (!m.alive) {
      m.visibleToEnemy = false;
      continue;
    }
    const enemyTeam: Team = m.team === 'ORDER' ? 'ABYSS' : 'ORDER';
    m.visibleToEnemy = isUnitVisibleToTeam(
      m.x,
      m.z,
      m.inBushId,
      m.lastAttackedTime,
      enemyTeam,
      heroes,
      minions,
      towers,
      sanctums,
      currentTime
    );
  }

  // Note: for player's own team, rendering always shows allies; player sees enemy heroes whose visibleToEnemy === true
  void playerTeam;
}
