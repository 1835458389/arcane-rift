import { JUNGLE_CAMPS, RIVER_SANCTUMS, isPointInRiver } from '../data/mapConfig';
import type {
  AnnouncementEvent,
  FloatingTextEvent,
  HeroRuntimeState,
  JungleCampKind,
  JungleMonsterEntity,
  RiverSanctumState,
  Team,
} from '../types/game';
import { applyDamageToHero, distance, distanceSq, grantXpAndGold, healHero } from './CombatSystem';
import { resolveObstacleCollisions } from './MapCollisionSystem';

function getMonsterStats(kind: JungleCampKind): {
  hp: number;
  damage: number;
  armor: number;
  range: number;
  radius: number;
  gold: number;
  xp: number;
} {
  switch (kind) {
    case 'ARCANE_LORD':
      return { hp: 7800, damage: 210, armor: 85, range: 4.8, radius: 2.5, gold: 320, xp: 350 };
    case 'ABYSSAL_DRAKE':
      return { hp: 6000, damage: 170, armor: 70, range: 4.5, radius: 2.2, gold: 260, xp: 300 };
    case 'BLUE_BUFF':
    case 'RED_BUFF':
      return { hp: 2450, damage: 98, armor: 35, range: 3.4, radius: 1.5, gold: 145, xp: 175 };
    case 'RIVER_SPIRIT':
      return { hp: 1450, damage: 0, armor: 22, range: 2.5, radius: 1.05, gold: 115, xp: 135 };
    case 'BOAR':
      return { hp: 1400, damage: 56, armor: 22, range: 2.7, radius: 1.05, gold: 90, xp: 112 };
    case 'GARGOYLE':
      return { hp: 1600, damage: 68, armor: 28, range: 2.9, radius: 1.1, gold: 98, xp: 122 };
    case 'WOLF':
    default:
      return { hp: 1380, damage: 60, armor: 20, range: 2.7, radius: 1.05, gold: 92, xp: 115 };
  }
}

export function createJungleMonsters(fastMode = false): JungleMonsterEntity[] {
  return JUNGLE_CAMPS.map((camp, idx) => {
    const st = getMonsterStats(camp.kind);
    return {
      id: camp.id,
      kind: camp.kind,
      name: camp.name,
      isBoss: camp.isBoss,
      isPassiveSpirit: camp.isPassiveSpirit,
      homeX: camp.x,
      homeZ: camp.z,
      x: camp.x,
      z: camp.z,
      facing: Math.atan2(-camp.x, -camp.z),
      radius: st.radius,
      patrolPhase: idx * 1.1,
      hp: st.hp,
      maxHp: st.hp,
      attackDamage: st.damage,
      armor: st.armor,
      attackRange: st.range,
      attackCooldown: 0,
      moveSpeed: camp.isPassiveSpirit ? 4.2 : 5.4,
      goldValue: st.gold,
      xpValue: st.xp,
      alive: false,
      respawnTimer: fastMode ? Math.min(14, camp.initialSpawnDelay * 0.35) : camp.initialSpawnDelay,
      leashResetting: false,
      aggroTargetId: null,
      hitFlashTimer: 0,
    };
  });
}

export function createRiverSanctums(): RiverSanctumState[] {
  return RIVER_SANCTUMS.map((s) => ({
    id: s.id,
    name: s.name,
    x: s.x,
    z: s.z,
    captureRadius: 4.5,
    visionRadius: 22,
    owner: null,
    capturingTeam: null,
    progress: 0,
    activeRemaining: 0,
    cooldownRemaining: 0,
  }));
}

export interface JungleKillResult {
  killed: boolean;
  titanSummonedForTeam: Team | null;
  drakeGrantedForTeam: Team | null;
}

export function applyDamageToMonster(
  monster: JungleMonsterEntity,
  rawDamage: number,
  attacker: HeroRuntimeState | null,
  allHeroes: HeroRuntimeState[],
  drakeStacksByTeam: Record<Team, number>,
  announcements: AnnouncementEvent[],
  floatingTexts?: FloatingTextEvent[]
): JungleKillResult {
  if (!monster.alive || rawDamage <= 0) {
    return { killed: false, titanSummonedForTeam: null, drakeGrantedForTeam: null };
  }

  const mitigated = rawDamage * (600 / (600 + monster.armor));
  const dmg = Math.max(1, Math.round(mitigated));
  monster.hp = Math.max(0, monster.hp - dmg);
  monster.hitFlashTimer = 0.12;
  if (attacker && !monster.leashResetting) {
    monster.aggroTargetId = attacker.id;
  }

  if (floatingTexts) {
    floatingTexts.push({
      id: `ft-jg-${Math.random().toString(36).slice(2, 8)}`,
      x: monster.x,
      z: monster.z,
      text: `-${dmg}`,
      kind: 'phys',
      age: 0,
      duration: 0.65,
    });
  }

  if (monster.hp > 0) {
    return { killed: false, titanSummonedForTeam: null, drakeGrantedForTeam: null };
  }

  monster.alive = false;
  monster.aggroTargetId = null;
  monster.leashResetting = false;
  const campDef = JUNGLE_CAMPS.find((c) => c.id === monster.id);
  monster.respawnTimer = campDef?.respawnDelay ?? 55;

  let titanSummonedForTeam: Team | null = null;
  let drakeGrantedForTeam: Team | null = null;

  if (attacker) {
    grantXpAndGold(
      attacker,
      monster.xpValue,
      monster.goldValue,
      drakeStacksByTeam[attacker.team]
    );
    attacker.creepScore += 1;

    if (monster.kind === 'RIVER_SPIRIT') {
      healHero(attacker, attacker.stats.maxHp * 0.14, attacker, 0, floatingTexts);
      attacker.buffs.push({ id: 'SANCTUM_HASTE', remaining: 12 });
    } else if (monster.kind === 'RED_BUFF') {
      attacker.buffs = attacker.buffs.filter((b) => b.id !== 'RED_BUFF');
      attacker.buffs.push({ id: 'RED_BUFF', remaining: 65 });
    } else if (monster.kind === 'BLUE_BUFF') {
      attacker.buffs = attacker.buffs.filter((b) => b.id !== 'BLUE_BUFF');
      attacker.buffs.push({ id: 'BLUE_BUFF', remaining: 65 });
    } else if (monster.kind === 'ARCANE_LORD') {
      titanSummonedForTeam = attacker.team;
      for (const ally of allHeroes) {
        if (ally.team === attacker.team) {
          grantXpAndGold(ally, 180, 200, drakeStacksByTeam[ally.team]);
        }
      }
      announcements.push({
        id: `ann-lord-${Math.random().toString(36).slice(2, 8)}`,
        title: `${attacker.team === 'ORDER' ? '破晓圣堂' : '深渊契约'} 击败了奥术领主!`,
        subtitle: '中路已召唤奥术泰坦先锋助战推塔',
        tone: attacker.team,
        remaining: 4.5,
      });
    } else if (monster.kind === 'ABYSSAL_DRAKE') {
      drakeGrantedForTeam = attacker.team;
      drakeStacksByTeam[attacker.team] += 1;
      for (const ally of allHeroes) {
        if (ally.team === attacker.team) {
          grantXpAndGold(ally, 160, 175, drakeStacksByTeam[ally.team]);
        }
      }
      announcements.push({
        id: `ann-drake-${Math.random().toString(36).slice(2, 8)}`,
        title: `${attacker.team === 'ORDER' ? '破晓圣堂' : '深渊契约'} 斩获深渊巨龙!`,
        subtitle: `全队获得巨龙之力加成（当前第 ${drakeStacksByTeam[attacker.team]} 层）`,
        tone: attacker.team,
        remaining: 4.5,
      });
    }
  }

  return { killed: true, titanSummonedForTeam, drakeGrantedForTeam };
}

export function updateJungleMonsters(
  dt: number,
  monsters: JungleMonsterEntity[],
  heroes: HeroRuntimeState[],
  currentTime: number
): void {
  for (const m of monsters) {
    if (!m.alive) {
      m.respawnTimer -= dt;
      if (m.respawnTimer <= 0) {
        m.alive = true;
        m.hp = m.maxHp;
        m.x = m.homeX;
        m.z = m.homeZ;
        m.aggroTargetId = null;
        m.leashResetting = false;
        m.hitFlashTimer = 0;
      }
      continue;
    }

    m.attackCooldown = Math.max(0, m.attackCooldown - dt);
    if (m.hitFlashTimer && m.hitFlashTimer > 0) {
      m.hitFlashTimer = Math.max(0, m.hitFlashTimer - dt);
    }

    // Patrolling River Spirit peacefully glides along river diagonal
    if (m.isPassiveSpirit) {
      m.patrolPhase += dt * 0.55;
      const offset = Math.sin(m.patrolPhase) * 8.5;
      const nx = m.homeX + offset;
      const nz = m.homeZ + offset;
      m.facing = Math.atan2(nx - m.x, nz - m.z);
      m.x = nx;
      m.z = nz;
      continue;
    }

    const distFromHome = distance(m.x, m.z, m.homeX, m.homeZ);
    if (distFromHome > 11.5) {
      m.leashResetting = true;
      m.aggroTargetId = null;
    }

    if (m.leashResetting) {
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.28 * dt);
      if (distFromHome < 0.8) {
        m.x = m.homeX;
        m.z = m.homeZ;
        m.hp = m.maxHp;
        m.leashResetting = false;
      } else {
        const dx = (m.homeX - m.x) / distFromHome;
        const dz = (m.homeZ - m.z) / distFromHome;
        m.x += dx * m.moveSpeed * 1.45 * dt;
        m.z += dz * m.moveSpeed * 1.45 * dt;
      }
      continue;
    }

    if (!m.aggroTargetId) continue;

    const target = heroes.find((h) => h.id === m.aggroTargetId && h.alive);
    if (!target || distance(m.homeX, m.homeZ, target.x, target.z) > 12.0) {
      m.leashResetting = true;
      m.aggroTargetId = null;
      continue;
    }

    const distToTarget = distance(m.x, m.z, target.x, target.z);
    m.facing = Math.atan2(target.x - m.x, target.z - m.z);

    if (distToTarget <= m.attackRange) {
      if (m.attackCooldown <= 0) {
        m.attackCooldown = 1.25;
        applyDamageToHero(target, m.attackDamage, 'PHYSICAL', currentTime, null);
      }
    } else {
      const next = resolveObstacleCollisions(
        m.x + ((target.x - m.x) / distToTarget) * m.moveSpeed * dt,
        m.z + ((target.z - m.z) / distToTarget) * m.moveSpeed * dt,
        m.radius
      );
      m.x = next.x;
      m.z = next.z;
    }
  }
}

export function updateRiverSanctums(
  dt: number,
  sanctums: RiverSanctumState[],
  heroes: HeroRuntimeState[],
  announcements: AnnouncementEvent[]
): void {
  for (const sanctum of sanctums) {
    if (sanctum.owner !== null) {
      sanctum.activeRemaining -= dt;
      if (sanctum.activeRemaining <= 0) {
        sanctum.owner = null;
        sanctum.activeRemaining = 0;
        sanctum.cooldownRemaining = 25;
        sanctum.progress = 0;
        sanctum.capturingTeam = null;
      }
      continue;
    }

    if (sanctum.cooldownRemaining > 0) {
      sanctum.cooldownRemaining = Math.max(0, sanctum.cooldownRemaining - dt);
      continue;
    }

    const rSq = sanctum.captureRadius * sanctum.captureRadius;
    let orderInRing = 0;
    let abyssInRing = 0;

    for (const h of heroes) {
      if (!h.alive) continue;
      if (distanceSq(sanctum.x, sanctum.z, h.x, h.z) <= rSq) {
        if (h.team === 'ORDER') orderInRing += 1;
        else abyssInRing += 1;
      }
    }

    if (orderInRing > 0 && abyssInRing === 0) {
      if (sanctum.capturingTeam !== 'ORDER') {
        sanctum.capturingTeam = 'ORDER';
        sanctum.progress = 0;
      }
      sanctum.progress = Math.min(1, sanctum.progress + dt / 2.5);
    } else if (abyssInRing > 0 && orderInRing === 0) {
      if (sanctum.capturingTeam !== 'ABYSS') {
        sanctum.capturingTeam = 'ABYSS';
        sanctum.progress = 0;
      }
      sanctum.progress = Math.min(1, sanctum.progress + dt / 2.5);
    } else if (orderInRing === 0 && abyssInRing === 0) {
      sanctum.progress = Math.max(0, sanctum.progress - dt * 0.25);
      if (sanctum.progress === 0) sanctum.capturingTeam = null;
    }

    if (sanctum.progress >= 1 && sanctum.capturingTeam) {
      sanctum.owner = sanctum.capturingTeam;
      sanctum.activeRemaining = 45;
      sanctum.progress = 1;
      announcements.push({
        id: `ann-sanc-${Math.random().toString(36).slice(2, 8)}`,
        title: `${sanctum.owner === 'ORDER' ? '破晓圣堂' : '深渊契约'} 占领了 ${sanctum.name}!`,
        subtitle: '河道战略视野已点亮，友军获得河道跃迁加速加成',
        tone: sanctum.owner,
        remaining: 3.5,
      });
    }
  }

  for (const h of heroes) {
    if (!h.alive) continue;
    const teamOwnsSanctum = sanctums.some((s) => s.owner === h.team);
    if (teamOwnsSanctum && isPointInRiver(h.x, h.z)) {
      const existing = h.buffs.find((b) => b.id === 'SANCTUM_HASTE');
      if (existing) {
        existing.remaining = 0.6;
      } else {
        h.buffs.push({ id: 'SANCTUM_HASTE', remaining: 0.6 });
      }
    }
  }
}
