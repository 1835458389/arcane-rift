import { TELEPORT_GATES } from '../data/mapConfig';
import type {
  AnnouncementEvent,
  FloatingTextEvent,
  HealingRelicState,
  HeroRuntimeState,
  InteractivePlantState,
  TeleportGateState,
} from '../types/game';
import { distance, healHero } from './CombatSystem';
import { resolveDashOrFlashDestination } from './MapCollisionSystem';

export function updateMapInteractions(
  dt: number,
  relics: HealingRelicState[],
  plants: InteractivePlantState[],
  heroes: HeroRuntimeState[],
  floatingTexts: FloatingTextEvent[],
  currentTime: number
): void {
  // 1. Behind-tower Healing Relics
  for (const relic of relics) {
    if (!relic.active) {
      relic.respawnTimer -= dt;
      if (relic.respawnTimer <= 0) {
        relic.active = true;
        relic.respawnTimer = 0;
      }
      continue;
    }

    for (const hero of heroes) {
      if (!hero.alive || hero.isDummy) continue;
      if (distance(hero.x, hero.z, relic.x, relic.z) <= 2.3) {
        if (hero.hp < hero.stats.maxHp * 0.98 || hero.mp < hero.stats.maxMp * 0.98) {
          relic.active = false;
          relic.respawnTimer = 45;
          const hpHeal = 280 + hero.stats.maxHp * 0.12;
          const mpHeal = 140 + hero.stats.maxMp * 0.18;
          healHero(hero, hpHeal, hero, currentTime, floatingTexts);
          hero.mp = Math.min(hero.stats.maxMp, hero.mp + mpHeal);
          floatingTexts.push({
            id: `ft-rel-${Math.random().toString(36).slice(2, 8)}`,
            x: relic.x,
            z: relic.z,
            text: '圣果恢复!',
            kind: 'heal',
            age: 0,
            duration: 1.0,
          });
          break;
        }
      }
    }
  }

  // 2. Interactive Plant Respawns
  for (const plant of plants) {
    if (!plant.alive) {
      plant.respawnTimer -= dt;
      if (plant.respawnTimer <= 0) {
        plant.alive = true;
        plant.respawnTimer = 0;
      }
    }
  }
}

export function findNearbyTeleportGate(hero: HeroRuntimeState): TeleportGateState | null {
  if (!hero.alive) return null;
  for (const gate of TELEPORT_GATES) {
    if (distance(hero.x, hero.z, gate.x, gate.z) <= gate.radius) {
      return gate;
    }
  }
  return null;
}

export function activateTeleportGate(
  hero: HeroRuntimeState,
  gate: TeleportGateState,
  floatingTexts: FloatingTextEvent[]
): boolean {
  if (!hero.alive || hero.teleportCooldown > 0) return false;
  hero.teleportCooldown = 35;
  hero.x = gate.destX;
  hero.z = gate.destZ;
  hero.airborneY = 1.6;
  hero.airborneVelY = -4;
  floatingTexts.push({
    id: `ft-tp-${Math.random().toString(36).slice(2, 8)}`,
    x: gate.destX,
    z: gate.destZ,
    text: '裂谷传送!',
    kind: 'magic',
    age: 0,
    duration: 1.1,
  });
  return true;
}

export function triggerInteractivePlant(
  plant: InteractivePlantState,
  attacker: HeroRuntimeState,
  allHeroes: HeroRuntimeState[],
  announcements: AnnouncementEvent[],
  floatingTexts: FloatingTextEvent[],
  currentTime: number
): boolean {
  if (!plant.alive) return false;
  plant.alive = false;
  plant.respawnTimer = 50;

  if (plant.kind === 'BLAST_CONE') {
    for (const h of allHeroes) {
      if (!h.alive || h.isDummy) continue;
      const d = distance(h.x, h.z, plant.x, plant.z);
      if (d <= 6.0) {
        const dx = d > 0.05 ? (h.x - plant.x) / d : Math.sin(attacker.facing);
        const dz = d > 0.05 ? (h.z - plant.z) / d : Math.cos(attacker.facing);
        const dest = resolveDashOrFlashDestination(h.x, h.z, h.x + dx * 10, h.z + dz * 10, h.radius);
        h.dash = {
          startX: h.x,
          startZ: h.z,
          endX: dest.x,
          endZ: dest.z,
          duration: 0.42,
          elapsed: 0,
          leapPeakY: 4.0,
          onArriveKind: 'BLAST_CONE',
          radius: 0,
          damage: 0,
          damageType: 'TRUE',
          stunDuration: 0,
          slowPercent: 0,
          slowDuration: 0,
          hitIds: new Set(),
        };
        h.airborneVelY = 11.5;
        floatingTexts.push({
          id: `ft-bl-${Math.random().toString(36).slice(2, 8)}`,
          x: h.x,
          z: h.z,
          text: '爆裂弹射!',
          kind: 'gold',
          age: 0,
          duration: 0.9,
        });
      }
    }
    return true;
  }

  // SCRYER_BLOOM: Reveals enemies within 32m for 6s
  let spotted = 0;
  for (const h of allHeroes) {
    if (!h.alive || h.team === attacker.team) continue;
    if (distance(h.x, h.z, plant.x, plant.z) <= 32) {
      h.lastAttackedOrCastTime = currentTime + 4.5; // keeps visible for 6s
      h.visibleToEnemy = true;
      spotted += 1;
    }
  }
  floatingTexts.push({
    id: `ft-scr-${Math.random().toString(36).slice(2, 8)}`,
    x: plant.x,
    z: plant.z,
    text: spotted > 0 ? `探测到 ${spotted} 名敌军!` : '视野侦测',
    kind: 'magic',
    age: 0,
    duration: 1.1,
  });
  if (spotted > 0 && attacker.isPlayer) {
    announcements.push({
      id: `ann-scr-${Math.random().toString(36).slice(2, 8)}`,
      title: '探照魔花 · 视野点亮',
      subtitle: `揭示了河道及草丛附近 ${spotted} 名敌方英雄位置`,
      tone: attacker.team,
      remaining: 2.8,
    });
  }
  return true;
}
