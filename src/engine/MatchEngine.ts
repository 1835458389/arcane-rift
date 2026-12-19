import { HERO_BY_ID } from '../data/heroes';
import {
  BATTLE_SPELLS,
  FOUNTAIN_POSITIONS,
  LEVEL_XP_THRESHOLDS,
  createInitialHealingRelics,
  createInitialInteractivePlants,
  getHeroSpawnPosition,
} from '../data/mapConfig';
import type {
  AnnouncementEvent,
  AttackPriority,
  DraftSlot,
  FloatingTextEvent,
  GameMode,
  HazardZoneEntity,
  HealingRelicState,
  HeroRuntimeState,
  InteractivePlantState,
  JungleMonsterEntity,
  KillFeedEvent,
  MatchSummary,
  MinionEntity,
  PingSignal,
  PingType,
  ProjectileEntity,
  RiverSanctumState,
  Team,
  TowerEntity,
} from '../types/game';
import {
  applyControlEffect,
  applyDamageToHero,
  createMultiKillState,
  distance,
  distanceSq,
  getEffectiveMoveSpeed,
  grantShield,
  grantXpAndGold,
  healHero,
  recalculateHeroStats,
  resolveHeroKill,
} from './CombatSystem';
import { createHeroRuntimeState } from './HeroStateFactory';
import {
  applyDamageToMonster,
  createJungleMonsters,
  createRiverSanctums,
  updateJungleMonsters,
  updateRiverSanctums,
} from './JungleAndSanctumSystem';
import { resolveDashOrFlashDestination, resolveObstacleCollisions } from './MapCollisionSystem';
import {
  activateTeleportGate,
  findNearbyTeleportGate,
  triggerInteractivePlant,
  updateMapInteractions,
} from './MapInteractionsSystem';
import { buildMatchSummaryData } from './MatchSummaryBuilder';
import {
  getEffectiveSkillCooldown,
  selectEvolution,
} from './ShopAndEvolutionSystem';
import { respondToPing, updateAIHero } from './TacticalAISystem';
import {
  applyDamageToTower,
  createTowers,
  isTowerVulnerable,
  notifyHeroDamagedInTowerRange,
  resolveMinionDeath,
  spawnMinionWave,
  updateMinions,
  updateTowers,
} from './TowerAndMinionSystem';
import { updateVision } from './VisionSystem';

export interface EngineAudioEvent {
  type:
    | 'ATTACK'
    | 'SKILL'
    | 'HIT'
    | 'KILL'
    | 'TOWER_LOCK'
    | 'TOWER_DESTROY'
    | 'GOLD'
    | 'LEVEL_UP'
    | 'EVOLVE'
    | 'VICTORY';
  heroDefId?: string;
  skillIndex?: number;
  isCrit?: boolean;
  heavy?: boolean;
  streakCount?: number;
}

export interface EngineVFXEvent {
  type:
    | 'CLEAVE'
    | 'DASH'
    | 'METEOR'
    | 'SANCTUM'
    | 'GRAVITY'
    | 'HYMN'
    | 'FLASH'
    | 'DEATH'
    | 'SWORD_FALL'
    | 'ARROW_FALL'
    | 'PLANT_BURST'
    | 'OMNISLASH'
    | 'SPIRIT_SLASH'
    | 'HIT_SPARK'
    | 'CRIT_BURST'
    | 'LEVEL_UP'
    | 'HEAL_PULSE'
    | 'HOMEGUARD_TRAIL'
    | 'TOWER_EXPLODE';
  x: number;
  z: number;
  dirX?: number;
  dirZ?: number;
  radius: number;
  color: number;
}

export class MatchEngine {
  public readonly mode: GameMode;
  public matchTime = 0;
  public waveIndex = 0;
  public nextWaveTimer = 1.0;
  public finished = false;
  public winner: Team | null = null;
  public zeroCooldownCheat = false;

  public heroes: HeroRuntimeState[] = [];
  public minions: MinionEntity[] = [];
  public towers: TowerEntity[] = [];
  public monsters: JungleMonsterEntity[] = [];
  public sanctums: RiverSanctumState[] = [];
  public healingRelics: HealingRelicState[] = [];
  public interactivePlants: InteractivePlantState[] = [];
  public projectiles: ProjectileEntity[] = [];
  public hazards: HazardZoneEntity[] = [];
  public pings: PingSignal[] = [];
  public floatingTexts: FloatingTextEvent[] = [];
  public announcements: AnnouncementEvent[] = [];
  public killFeed: KillFeedEvent[] = [];

  public drakeStacksByTeam: Record<Team, number> = { ORDER: 0, ABYSS: 0 };
  public titanTeamQueued: Team | null = null;
  public streakState = createMultiKillState();

  public audioQueue: EngineAudioEvent[] = [];
  public vfxQueue: EngineVFXEvent[] = [];
  public screenShakeTrauma = 0;
  public hitStopTimer = 0;
  public cameraZoomImpulse = 0;
  public playerDamageFlash = 0;

  public playerMoveTarget: { x: number; z: number } | null = null;
  public playerAttackTarget: { kind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER' | 'PLANT'; id: string } | null = null;
  public moveCommandSeq = 0;

  private queuedPlayerSkill: {
    skillIndex: 0 | 1 | 2;
    targetX: number;
    targetZ: number;
    expiresAt: number;
  } | null = null;
  private dummyCounter = 1;
  private homeguardTrailAcc = 0;

  constructor(slots: DraftSlot[], mode: GameMode = 'STANDARD') {
    this.mode = mode;
    this.towers = createTowers();
    this.monsters = createJungleMonsters(mode !== 'STANDARD');
    this.sanctums = createRiverSanctums();
    this.healingRelics = createInitialHealingRelics();
    this.interactivePlants = createInitialInteractivePlants();

    const activeSlots =
      mode === 'PRACTICE'
        ? slots.filter((s, idx) => s.isPlayer || (!s.isPlayer && s.team === 'ABYSS' && idx === 5))
        : slots;

    for (const slot of activeSlots) {
      this.heroes.push(this.createHeroFromSlot(slot, mode));
    }

    if (mode === 'PRACTICE' && !this.heroes.some((h) => h.team === 'ABYSS')) {
      const fallbackSlot = slots.find((s) => s.team === 'ABYSS');
      if (fallbackSlot) {
        this.heroes.push(this.createHeroFromSlot(fallbackSlot, mode));
      }
    }

    this.announcements.push({
      id: 'ann-welcome',
      title: '欢迎来到奥术裂谷 · 圣殿之战',
      subtitle: '全军出击！占领河道圣坛与防御塔镀层抢占先机',
      tone: 'GOLD',
      remaining: 4.0,
    });

    updateVision(this.heroes, this.minions, this.towers, this.sanctums, 0);
  }

  private createHeroFromSlot(slot: DraftSlot, mode: GameMode): HeroRuntimeState {
    return createHeroRuntimeState(slot, mode);
  }

  public grantHomeguard(hero: HeroRuntimeState, duration = 5.5): void {
    const existing = hero.buffs.find((b) => b.id === 'HOMEGUARD');
    if (existing) {
      existing.remaining = Math.max(existing.remaining, duration);
    } else {
      hero.buffs.push({ id: 'HOMEGUARD', remaining: duration });
    }
  }

  private triggerCombatImpact(
    attacker: HeroRuntimeState | null,
    targetX: number,
    targetZ: number,
    options: {
      isCrit?: boolean;
      heavy?: boolean;
      color?: number;
      targetIsPlayer?: boolean;
    } = {}
  ): void {
    const involvesPlayer = Boolean(attacker?.isPlayer || options.targetIsPlayer);
    if (options.targetIsPlayer) {
      this.playerDamageFlash = Math.min(1, this.playerDamageFlash + (options.heavy ? 0.65 : 0.35));
    }
    if (options.isCrit) {
      this.vfxQueue.push({
        type: 'CRIT_BURST',
        x: targetX,
        z: targetZ,
        radius: 2.3,
        color: options.color ?? 0xfacc15,
      });
    } else {
      this.vfxQueue.push({
        type: 'HIT_SPARK',
        x: targetX,
        z: targetZ,
        radius: options.heavy ? 1.9 : 1.15,
        color: options.color ?? 0xfef08a,
      });
    }

    if (involvesPlayer) {
      this.audioQueue.push({
        type: 'HIT',
        isCrit: options.isCrit,
        heavy: options.heavy,
      });
      if (options.isCrit || options.heavy) {
        this.hitStopTimer = Math.max(this.hitStopTimer, options.heavy ? 0.048 : 0.032);
        this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + (options.heavy ? 0.28 : 0.16));
      } else {
        this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.07);
      }
    }
  }

  public getPlayerHero(): HeroRuntimeState {
    return this.heroes.find((h) => h.isPlayer) ?? this.heroes[0];
  }

  public step(rawDt: number): void {
    if (this.finished) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.matchTime += dt;
    this.screenShakeTrauma = Math.max(0, this.screenShakeTrauma - dt * 2.1);
    this.cameraZoomImpulse = Math.max(0, this.cameraZoomImpulse - dt * 2.4);
    this.playerDamageFlash = Math.max(0, this.playerDamageFlash - dt * 2.6);
    this.homeguardTrailAcc += dt;

    const passiveGoldPerSec = this.mode === 'AWAKENING' ? 14 : 6;
    const passiveXpPerSec = this.mode === 'AWAKENING' ? 16 : 6;

    // 1. Spawn Minion Waves
    this.nextWaveTimer -= dt;
    if (this.nextWaveTimer <= 0) {
      this.waveIndex += 1;
      spawnMinionWave(this.waveIndex, this.minions, this.titanTeamQueued);
      this.titanTeamQueued = null;
      this.nextWaveTimer = this.mode === 'AWAKENING' ? 16 : 22;
    }

    // 2. Update Heroes (physics, dash, omnislash, timers, regen)
    const velDecay = Math.exp(-16 * dt);
    const emitHomeguardTrails = this.homeguardTrailAcc >= 0.24;
    if (emitHomeguardTrails) this.homeguardTrailAcc = 0;

    for (const hero of this.heroes) {
      hero.hitFlashTimer = Math.max(0, hero.hitFlashTimer - dt);
      hero.isMoving = false;
      hero.vx *= velDecay;
      hero.vz *= velDecay;
      if (Math.abs(hero.vx) < 0.05) hero.vx = 0;
      if (Math.abs(hero.vz) < 0.05) hero.vz = 0;

      if (!hero.alive) {
        hero.vx = 0;
        hero.vz = 0;
        hero.deathAnimTimer = Math.max(0, hero.deathAnimTimer - dt);
        if (hero.isDummy) continue;
        hero.respawnTimer -= dt;
        if (hero.respawnTimer <= 0) {
          this.respawnHero(hero);
        }
        continue;
      }

      hero.skillCooldowns[0] = Math.max(0, hero.skillCooldowns[0] - dt);
      hero.skillCooldowns[1] = Math.max(0, hero.skillCooldowns[1] - dt);
      hero.skillCooldowns[2] = Math.max(0, hero.skillCooldowns[2] - dt);
      hero.battleSpellCooldown = Math.max(0, hero.battleSpellCooldown - dt);
      hero.flaskCooldown = Math.max(0, hero.flaskCooldown - dt);
      hero.teleportCooldown = Math.max(0, hero.teleportCooldown - dt);
      hero.attackCooldown = Math.max(0, hero.attackCooldown - dt);
      hero.reviveCooldown = Math.max(0, hero.reviveCooldown - dt);

      if (hero.animTimer > 0) {
        hero.animTimer -= dt;
        if (hero.animTimer <= 0) {
          hero.animState = 'IDLE';
        }
      }

      if (hero.comboSkill0Window > 0) {
        hero.comboSkill0Window -= dt;
        if (hero.comboSkill0Window <= 0) {
          hero.comboSkill0Stage = 0;
          hero.skillCooldowns[0] = getEffectiveSkillCooldown(hero, 0);
        }
      }

      // Airborne knockup/jump gravity arc
      if (hero.airborneY > 0 || hero.airborneVelY !== 0) {
        hero.airborneY += hero.airborneVelY * dt;
        hero.airborneVelY -= 32 * dt;
        if (hero.airborneY <= 0) {
          hero.airborneY = 0;
          hero.airborneVelY = 0;
        }
      }

      // Active Dash / Parabolic Leap interpolation
      if (hero.dash) {
        this.stepHeroDash(hero, dt);
      }

      // Active Morgath Omnislash
      if (hero.omnislash) {
        this.stepHeroOmnislash(hero, dt);
      }

      // Buffs & Flask Healing
      let buffsChanged = false;
      for (let i = hero.buffs.length - 1; i >= 0; i--) {
        const b = hero.buffs[i];
        if (b.id === 'FLASK_REGEN') {
          hero.hp = Math.min(hero.stats.maxHp, hero.hp + hero.stats.maxHp * 0.065 * dt);
          hero.mp = Math.min(hero.stats.maxMp, hero.mp + hero.stats.maxMp * 0.055 * dt);
        }
        b.remaining -= dt;
        if (b.remaining <= 0) {
          hero.buffs.splice(i, 1);
          buffsChanged = true;
        }
      }
      if (buffsChanged) {
        recalculateHeroStats(hero, this.drakeStacksByTeam[hero.team]);
      }

      if (hero.shield > 0 && this.matchTime > hero.shieldUntil) {
        hero.shield = 0;
      }

      if (!hero.isDummy) {
        const leveled = grantXpAndGold(
          hero,
          passiveXpPerSec * dt,
          passiveGoldPerSec * dt,
          this.drakeStacksByTeam[hero.team]
        );
        if (leveled && hero.isPlayer) {
          this.audioQueue.push({ type: 'LEVEL_UP' });
          this.vfxQueue.push({ type: 'LEVEL_UP', x: hero.x, z: hero.z, radius: 2.6, color: 0xfacc15 });
        }
      }

      const fountain = FOUNTAIN_POSITIONS[hero.team];
      if (distance(hero.x, hero.z, fountain.x, fountain.z) <= 11.5) {
        hero.hp = Math.min(hero.stats.maxHp, hero.hp + hero.stats.maxHp * 0.25 * dt);
        hero.mp = Math.min(hero.stats.maxMp, hero.mp + hero.stats.maxMp * 0.3 * dt);
        this.grantHomeguard(hero, 5.5);
      } else {
        hero.hp = Math.min(hero.stats.maxHp, hero.hp + hero.stats.hpRegen * dt);
        hero.mp = Math.min(hero.stats.maxMp, hero.mp + hero.stats.mpRegen * dt);
      }

      if (
        emitHomeguardTrails &&
        hero.isPlayer &&
        Math.hypot(hero.vx, hero.vz) > 4 &&
        hero.buffs.some((b) => b.id === 'HOMEGUARD')
      ) {
        this.vfxQueue.push({
          type: 'HOMEGUARD_TRAIL',
          x: hero.x,
          z: hero.z,
          dirX: Math.sin(hero.facing),
          dirZ: Math.cos(hero.facing),
          radius: 1.5,
          color: 0x38bdf8,
        });
      }

      if (hero.recallChanneling > 0) {
        hero.recallChanneling -= dt;
        if (hero.recallChanneling <= 0) {
          hero.recallChanneling = 0;
          hero.x = fountain.x;
          hero.z = fountain.z;
          hero.hp = hero.stats.maxHp;
          hero.mp = hero.stats.maxMp;
          this.grantHomeguard(hero, 5.5);
          if (hero.isPlayer) this.playerMoveTarget = null;
          this.vfxQueue.push({ type: 'FLASH', x: hero.x, z: hero.z, radius: 2.6, color: 0x38bdf8 });
        }
      }

      if (hero.definitionId === 'aurelia' && !hero.isDummy) {
        for (const ally of this.heroes) {
          if (!ally.alive || ally.team !== hero.team) continue;
          if (distanceSq(hero.x, hero.z, ally.x, ally.z) <= 100) {
            ally.hp = Math.min(ally.stats.maxHp, ally.hp + (18 + hero.stats.abilityPower * 0.08) * dt);
          }
        }
      }
    }

    // 3. Player buffered skill + click-to-move / chase execution
    const player = this.getPlayerHero();
    if (this.queuedPlayerSkill) {
      if (!player.alive || this.matchTime >= this.queuedPlayerSkill.expiresAt) {
        this.queuedPlayerSkill = null;
      } else if (
        !player.dash &&
        !player.omnislash &&
        this.matchTime >= player.cc.stunUntil &&
        player.skillCooldowns[this.queuedPlayerSkill.skillIndex] <= 0.01
      ) {
        const q = this.queuedPlayerSkill;
        this.queuedPlayerSkill = null;
        this.castHeroSkill(player, q.skillIndex, q.targetX, q.targetZ);
      }
    }
    if (player.alive && player.recallChanneling <= 0 && !player.dash && !player.omnislash) {
      if (this.playerAttackTarget) {
        const tgt = this.resolveTargetPosition(this.playerAttackTarget.kind, this.playerAttackTarget.id);
        if (!tgt) {
          this.playerAttackTarget = null;
        } else {
          const def = HERO_BY_ID[player.definitionId]!;
          const dist = distance(player.x, player.z, tgt.x, tgt.z);
          if (dist <= def.attackRange + tgt.radius * 0.55) {
            this.performBasicAttack(player, this.playerAttackTarget.kind, this.playerAttackTarget.id);
          } else {
            this.moveHeroToward(player, tgt.x, tgt.z, dt);
          }
        }
      } else if (this.playerMoveTarget) {
        const d = distance(player.x, player.z, this.playerMoveTarget.x, this.playerMoveTarget.z);
        if (d <= 0.55) {
          this.playerMoveTarget = null;
        } else {
          this.moveHeroToward(player, this.playerMoveTarget.x, this.playerMoveTarget.z, dt);
        }
      }
    }

    // 4. AI Hero Decisions
    for (const hero of this.heroes) {
      if (!hero.isPlayer && !hero.isDummy && hero.alive) {
        updateAIHero(
          dt,
          hero,
          this.heroes,
          this.minions,
          this.towers,
          this.monsters,
          this.sanctums,
          this.matchTime,
          this.drakeStacksByTeam[hero.team],
          {
            moveHeroToward: (h, tx, tz, stepDt) => this.moveHeroToward(h, tx, tz, stepDt),
            basicAttackTarget: (h, kind, id) => this.performBasicAttack(h, kind, id),
            castSkill: (h, idx, tx, tz) => this.castHeroSkill(h, idx, tx, tz),
            castBattleSpell: (h, tx, tz) => this.castBattleSpell(h, tx, tz),
            startRecall: (h) => this.startRecall(h),
          },
          this.healingRelics
        );
      }
    }

    // 5. Update World Systems
    updateMinions(
      dt,
      this.minions,
      this.heroes,
      this.towers,
      this.towers,
      this.drakeStacksByTeam,
      this.floatingTexts,
      this.matchTime
    );
    updateTowers(dt, this.towers, this.minions, this.heroes, this.projectiles, this.matchTime);
    updateJungleMonsters(dt, this.monsters, this.heroes, this.matchTime);
    updateRiverSanctums(dt, this.sanctums, this.heroes, this.announcements);
    updateMapInteractions(
      dt,
      this.healingRelics,
      this.interactivePlants,
      this.heroes,
      this.floatingTexts,
      this.matchTime
    );

    this.updateProjectiles(dt);
    this.updateHazards(dt);
    this.cleanupTransientEntities(dt);

    // 6. Vision & Fog of War
    updateVision(this.heroes, this.minions, this.towers, this.sanctums, this.matchTime);

    // 7. Victory Condition Check
    const orderNexus = this.towers.find((t) => t.id === 'order-nexus');
    const abyssNexus = this.towers.find((t) => t.id === 'abyss-nexus');
    if (abyssNexus && !abyssNexus.alive) {
      this.finishMatch('ORDER');
    } else if (orderNexus && !orderNexus.alive) {
      this.finishMatch('ABYSS');
    }
  }

  private stepHeroDash(hero: HeroRuntimeState, dt: number): void {
    const d = hero.dash;
    if (!d) return;
    d.elapsed += dt;
    const t = Math.min(1, d.elapsed / Math.max(0.01, d.duration));
    hero.x = d.startX + (d.endX - d.startX) * t;
    hero.z = d.startZ + (d.endZ - d.startZ) * t;
    hero.isMoving = true;
    const dashSpeed = distance(d.startX, d.startZ, d.endX, d.endZ) / Math.max(0.05, d.duration);
    hero.vx = Math.sin(hero.facing) * dashSpeed;
    hero.vz = Math.cos(hero.facing) * dashSpeed;

    if (d.leapPeakY && d.leapPeakY > 0) {
      hero.airborneY = Math.sin(t * Math.PI) * d.leapPeakY;
      hero.airborneVelY = 0;
    }

    // Sweep damage along path during dash (Valen Q, Lingxiao Q)
    if (d.damage > 0 && d.onArriveKind !== 'VALEN_R') {
      this.sweepDashDamage(hero, d);
    }

    if (t >= 1) {
      hero.dash = null;
      hero.airborneY = 0;
      const safe = resolveObstacleCollisions(hero.x, hero.z, hero.radius);
      hero.x = safe.x;
      hero.z = safe.z;

      if (d.onArriveKind === 'VALEN_R') {
        const res = this.applyAreaSkillHit(
          hero,
          hero.x,
          hero.z,
          d.radius,
          d.damage,
          d.damageType,
          d.stunDuration,
          d.slowPercent,
          d.slowDuration,
          0,
          0,
          10.5 // knockup enemies!
        );
        void res;
        this.hazards.push({
          id: `hz-val-${Math.random().toString(36).slice(2, 8)}`,
          ownerId: hero.id,
          team: hero.team,
          kind: 'SANCTUM_ZONE',
          x: hero.x,
          z: hero.z,
          radius: d.radius,
          remaining: 3.5,
          tickInterval: 0.7,
          tickTimer: 0.35,
          damagePerTick: Math.round(75 + hero.stats.attackDamage * 0.35),
          damageType: 'MAGIC',
          trueDamagePercent: d.trueDmgPercent ?? 0,
          allyShieldRatio: d.allyShieldRatio ?? 0,
        });
        this.vfxQueue.push({ type: 'SANCTUM', x: hero.x, z: hero.z, radius: d.radius, color: 0xfacc15 });
        this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.55);
      } else if (d.onArriveKind === 'MORGATH_Q' || d.onArriveKind === 'KAELEN_W') {
        const hitOrigin = d.onArriveKind === 'KAELEN_W' ? { x: d.startX, z: d.startZ } : { x: hero.x, z: hero.z };
        this.applyAreaSkillHit(
          hero,
          hitOrigin.x,
          hitOrigin.z,
          d.radius,
          d.damage,
          d.damageType,
          d.stunDuration,
          d.slowPercent,
          d.slowDuration,
          d.extraArmorPen ?? 0,
          d.extraLifesteal ?? 0
        );
        this.vfxQueue.push({
          type: 'CLEAVE',
          x: hero.x,
          z: hero.z,
          dirX: Math.sin(hero.facing),
          dirZ: Math.cos(hero.facing),
          radius: d.radius,
          color: d.onArriveKind === 'MORGATH_Q' ? 0xef4444 : 0xf97316,
        });
      }
    }
  }

  private sweepDashDamage(hero: HeroRuntimeState, d: NonNullable<HeroRuntimeState['dash']>): void {
    const rSq = d.radius * d.radius;
    const isKnockup = d.onArriveKind === 'VALEN_Q' || (d.onArriveKind === 'LINGXIAO_Q' && d.stunDuration > 0);
    for (const target of this.heroes) {
      if (!target.alive || target.team === hero.team || d.hitIds.has(target.id)) continue;
      if (distanceSq(hero.x, hero.z, target.x, target.z) <= rSq) {
        d.hitIds.add(target.id);
        notifyHeroDamagedInTowerRange(target, hero, this.towers);
        if (d.stunDuration > 0) applyControlEffect(target.cc, 'STUN', d.stunDuration, this.matchTime);
        if (isKnockup) target.airborneVelY = Math.max(target.airborneVelY, 9.5);
        const res = applyDamageToHero(target, d.damage, d.damageType, this.matchTime, hero, {
          extraArmorPenPercent: d.extraArmorPen ?? 0,
          lifestealBonus: d.extraLifesteal ?? 0,
          floatingTexts: this.floatingTexts,
        });
        this.triggerCombatImpact(hero, target.x, target.z, {
          heavy: isKnockup || d.stunDuration > 0,
          isCrit: res.isCrit,
          color: d.onArriveKind === 'LINGXIAO_Q' ? 0x2dd4bf : 0xfacc15,
          targetIsPlayer: target.isPlayer,
        });
        if (res.killed) this.handleHeroKilled(target, hero);
      }
    }
    for (const m of this.minions) {
      if (!m.alive || m.team === hero.team || d.hitIds.has(m.id)) continue;
      if (distanceSq(hero.x, hero.z, m.x, m.z) <= rSq) {
        d.hitIds.add(m.id);
        if (isKnockup) m.airborneVelY = Math.max(m.airborneVelY, 8.5);
        m.hp -= Math.round(d.damage * 0.9);
        m.hitFlashTimer = 0.09;
        if (m.hp <= 0) {
          m.hp = 0;
          m.alive = false;
          resolveMinionDeath(m, hero, this.heroes, this.drakeStacksByTeam, this.floatingTexts);
          if (hero.isPlayer) this.audioQueue.push({ type: 'GOLD' });
        }
      }
    }
    for (const mon of this.monsters) {
      if (!mon.alive || d.hitIds.has(mon.id)) continue;
      if (distanceSq(hero.x, hero.z, mon.x, mon.z) <= (d.radius + mon.radius) * (d.radius + mon.radius)) {
        d.hitIds.add(mon.id);
        const kr = applyDamageToMonster(
          mon,
          d.damage,
          hero,
          this.heroes,
          this.drakeStacksByTeam,
          this.announcements,
          this.floatingTexts
        );
        this.triggerCombatImpact(hero, mon.x, mon.z, { heavy: isKnockup, color: 0x38bdf8 });
        if (kr.titanSummonedForTeam) this.titanTeamQueued = kr.titanSummonedForTeam;
      }
    }
  }

  private stepHeroOmnislash(hero: HeroRuntimeState, dt: number): void {
    const omni = hero.omnislash;
    if (!omni) return;
    omni.timer -= dt;
    if (omni.timer > 0) return;

    omni.timer = 0.12;
    omni.strikesLeft -= 1;

    const angle = (omni.strikesLeft * 1.25) % (Math.PI * 2);
    const sx = omni.cx + Math.cos(angle) * 2.3;
    const sz = omni.cz + Math.sin(angle) * 2.3;
    const safe = resolveObstacleCollisions(sx, sz, hero.radius);
    hero.x = safe.x;
    hero.z = safe.z;
    hero.facing = Math.atan2(omni.cx - hero.x, omni.cz - hero.z);

    this.applyAreaSkillHit(
      hero,
      omni.cx,
      omni.cz,
      omni.radius,
      omni.damagePerStrike,
      'PHYSICAL',
      0.15,
      0.25,
      1.0,
      omni.extraArmorPen,
      0.12
    );
    this.vfxQueue.push({ type: 'OMNISLASH', x: omni.cx, z: omni.cz, radius: omni.radius, color: 0xef4444 });

    if (omni.strikesLeft <= 0) {
      hero.omnislash = null;
      const fin = resolveObstacleCollisions(omni.cx, omni.cz, hero.radius);
      hero.x = fin.x;
      hero.z = fin.z;
    }
  }

  private respawnHero(hero: HeroRuntimeState): void {
    const spawn = getHeroSpawnPosition(hero.team, hero.lane);
    hero.alive = true;
    hero.respawnTimer = 0;
    hero.deathAnimTimer = 0;
    hero.animState = 'IDLE';
    hero.airborneY = 0;
    hero.airborneVelY = 0;
    hero.dash = null;
    hero.omnislash = null;
    hero.x = spawn.x;
    hero.z = spawn.z;
    hero.hp = hero.stats.maxHp;
    hero.mp = hero.stats.maxMp;
    hero.shield = 0;
    hero.cc = { stunUntil: 0, rootUntil: 0, slowUntil: 0, slowFactor: 0 };
    this.grantHomeguard(hero, 6.0);
  }

  public moveHeroByVector(hero: HeroRuntimeState, dirX: number, dirZ: number, dt: number): void {
    if (!hero.alive || hero.dash || hero.omnislash) return;
    const len = Math.hypot(dirX, dirZ);
    if (len < 0.05) return;
    const speed = getEffectiveMoveSpeed(hero, this.matchTime);
    if (speed <= 0) return;

    if (hero.recallChanneling > 0) hero.recallChanneling = 0;
    if (hero.isPlayer) {
      this.playerMoveTarget = null;
      this.playerAttackTarget = null;
    }

    const nx = dirX / len;
    const nz = dirZ / len;
    hero.facing = Math.atan2(nx, nz);
    hero.isMoving = true;
    const vBlend = 1 - Math.exp(-22 * dt);
    hero.vx += (nx * speed - hero.vx) * vBlend;
    hero.vz += (nz * speed - hero.vz) * vBlend;
    if (hero.animState === 'IDLE' || (hero.animState === 'ATTACK' && hero.animTimer < 0.16)) {
      hero.animState = 'RUN';
    }

    const next = resolveObstacleCollisions(hero.x + nx * speed * dt, hero.z + nz * speed * dt, hero.radius);
    hero.x = next.x;
    hero.z = next.z;
  }

  public moveHeroToward(hero: HeroRuntimeState, tx: number, tz: number, dt: number): void {
    if (!hero.alive || hero.dash || hero.omnislash) return;
    const dx = tx - hero.x;
    const dz = tz - hero.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.15) return;
    const speed = getEffectiveMoveSpeed(hero, this.matchTime);
    if (speed <= 0) return;

    if (hero.recallChanneling > 0) hero.recallChanneling = 0;
    const nx = dx / dist;
    const nz = dz / dist;
    hero.facing = Math.atan2(dx, dz);
    hero.isMoving = true;
    const vBlend = 1 - Math.exp(-22 * dt);
    hero.vx += (nx * speed - hero.vx) * vBlend;
    hero.vz += (nz * speed - hero.vz) * vBlend;
    if (hero.animState === 'IDLE' || (hero.animState === 'ATTACK' && hero.animTimer < 0.16)) {
      hero.animState = 'RUN';
    }

    const stepLen = Math.min(dist, speed * dt);
    const next = resolveObstacleCollisions(
      hero.x + nx * stepLen,
      hero.z + nz * stepLen,
      hero.radius
    );
    hero.x = next.x;
    hero.z = next.z;
  }

  public setPlayerClickMove(x: number, z: number, triggerPulse = true): void {
    const player = this.getPlayerHero();
    if (!player.alive) return;
    this.playerAttackTarget = null;
    if (triggerPulse) this.moveCommandSeq += 1;
    const resolved = resolveObstacleCollisions(x, z, player.radius);
    this.playerMoveTarget = resolved;
  }

  public triggerPlayerAttack(priority: AttackPriority = 'AUTO'): void {
    const player = this.getPlayerHero();
    if (!player.alive) return;
    const def = HERO_BY_ID[player.definitionId]!;
    const searchRange = def.attackRange + 6.5;

    const findEnemyHero = () =>
      this.heroes
        .filter(
          (h) =>
            h.alive &&
            h.team !== player.team &&
            (h.visibleToEnemy || distance(player.x, player.z, h.x, h.z) <= def.attackRange + 2.5) &&
            this.matchTime >= h.untargetableUntil &&
            distance(player.x, player.z, h.x, h.z) <= searchRange
        )
        .sort((a, b) => a.hp - b.hp)[0];

    const findMinion = () =>
      this.minions
        .filter(
          (m) =>
            m.alive &&
            m.team !== player.team &&
            distance(player.x, player.z, m.x, m.z) <= searchRange
        )
        .sort((a, b) => distanceSq(player.x, player.z, a.x, a.z) - distanceSq(player.x, player.z, b.x, b.z))[0];

    const findTower = () =>
      this.towers
        .filter(
          (t) =>
            t.alive &&
            t.team !== player.team &&
            isTowerVulnerable(t, this.towers) &&
            distance(player.x, player.z, t.x, t.z) <= searchRange + t.radius
        )
        .sort((a, b) => distanceSq(player.x, player.z, a.x, a.z) - distanceSq(player.x, player.z, b.x, b.z))[0];

    const findMonster = () =>
      this.monsters
        .filter((m) => m.alive && distance(player.x, player.z, m.x, m.z) <= searchRange)
        .sort((a, b) => distanceSq(player.x, player.z, a.x, a.z) - distanceSq(player.x, player.z, b.x, b.z))[0];

    const findPlant = () =>
      this.interactivePlants
        .filter((pl) => pl.alive && distance(player.x, player.z, pl.x, pl.z) <= searchRange)
        .sort((a, b) => distanceSq(player.x, player.z, a.x, a.z) - distanceSq(player.x, player.z, b.x, b.z))[0];

    if (priority === 'TOWER') {
      const twr = findTower();
      if (twr) {
        this.playerAttackTarget = { kind: 'TOWER', id: twr.id };
        return;
      }
    } else if (priority === 'MINION') {
      const min = findMinion() ?? findMonster();
      if (min) {
        this.playerAttackTarget = { kind: 'kind' in min && 'homeX' in min ? 'MONSTER' : 'MINION', id: min.id };
        return;
      }
    }

    const hero = findEnemyHero();
    if (hero) {
      this.playerAttackTarget = { kind: 'HERO', id: hero.id };
      return;
    }
    const min = findMinion();
    if (min) {
      this.playerAttackTarget = { kind: 'MINION', id: min.id };
      return;
    }
    const mon = findMonster();
    if (mon) {
      this.playerAttackTarget = { kind: 'MONSTER', id: mon.id };
      return;
    }
    const pl = findPlant();
    if (pl) {
      this.playerAttackTarget = { kind: 'PLANT', id: pl.id };
      return;
    }
    const twr = findTower();
    if (twr) {
      this.playerAttackTarget = { kind: 'TOWER', id: twr.id };
    }
  }

  public resolveTargetPosition(
    kind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER' | 'PLANT',
    id: string
  ): { x: number; z: number; radius: number } | null {
    if (kind === 'HERO') {
      const h = this.heroes.find((x) => x.id === id && x.alive);
      return h ? { x: h.x, z: h.z, radius: h.radius } : null;
    }
    if (kind === 'MINION') {
      const m = this.minions.find((x) => x.id === id && x.alive);
      return m ? { x: m.x, z: m.z, radius: m.radius } : null;
    }
    if (kind === 'TOWER') {
      const t = this.towers.find((x) => x.id === id && x.alive);
      return t ? { x: t.x, z: t.z, radius: t.radius } : null;
    }
    if (kind === 'PLANT') {
      const pl = this.interactivePlants.find((p) => p.id === id && p.alive);
      return pl ? { x: pl.x, z: pl.z, radius: pl.radius } : null;
    }
    const mon = this.monsters.find((x) => x.id === id && x.alive);
    return mon ? { x: mon.x, z: mon.z, radius: mon.radius } : null;
  }

  public performBasicAttack(
    attacker: HeroRuntimeState,
    kind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER' | 'PLANT',
    targetId: string
  ): boolean {
    if (!attacker.alive || attacker.attackCooldown > 0 || this.matchTime < attacker.cc.stunUntil) {
      return false;
    }
    const def = HERO_BY_ID[attacker.definitionId]!;
    const targetInfo = this.resolveTargetPosition(kind, targetId);
    if (!targetInfo) return false;

    const d = distance(attacker.x, attacker.z, targetInfo.x, targetInfo.z);
    if (d > def.attackRange + targetInfo.radius * 0.7) return false;

    attacker.attackCooldown = 1 / Math.max(0.5, attacker.stats.attackSpeed);
    attacker.facing = Math.atan2(targetInfo.x - attacker.x, targetInfo.z - attacker.z);
    attacker.lastAttackedOrCastTime = this.matchTime;
    attacker.basicAttackCounter += 1;
    attacker.recallChanneling = 0;
    attacker.animState = 'ATTACK';
    attacker.animTimer = 0.28;
    attacker.buffs = attacker.buffs.filter((b) => b.id !== 'HOMEGUARD');

    if (attacker.isPlayer) {
      this.audioQueue.push({ type: 'ATTACK', heroDefId: def.id });
    }

    if (kind === 'PLANT') {
      const plant = this.interactivePlants.find((p) => p.id === targetId && p.alive);
      if (plant) {
        triggerInteractivePlant(
          plant,
          attacker,
          this.heroes,
          this.announcements,
          this.floatingTexts,
          this.matchTime
        );
        this.vfxQueue.push({
          type: 'PLANT_BURST',
          x: plant.x,
          z: plant.z,
          radius: 5.5,
          color: plant.kind === 'BLAST_CONE' ? 0xf97316 : 0x38bdf8,
        });
      }
      return true;
    }

    let rawDmg = attacker.stats.attackDamage;
    let forceCrit = false;
    let triggerValenCleave = false;

    if (def.id === 'valen' && attacker.basicAttackCounter % 3 === 0) {
      rawDmg *= 1.3;
      triggerValenCleave = true;
      const missingHp = attacker.stats.maxHp - attacker.hp;
      grantShield(attacker, 90 + missingHp * 0.12, 3.0, this.matchTime);
    } else if (def.id === 'morgath' && (attacker.passiveStacks['empowered'] ?? 0) > 0) {
      rawDmg *= 1.45;
      forceCrit = true;
      attacker.passiveStacks['empowered'] = 0;
    } else if (def.id === 'lingxiao' && (attacker.passiveStacks['spiritBlades'] ?? 0) > 0) {
      attacker.passiveStacks['spiritBlades'] -= 1;
      rawDmg *= 1.35;
      attacker.buffs.push({ id: 'SANCTUM_HASTE', remaining: 1.4 });
      this.vfxQueue.push({
        type: 'SPIRIT_SLASH',
        x: attacker.x + Math.sin(attacker.facing) * 2.2,
        z: attacker.z + Math.cos(attacker.facing) * 2.2,
        dirX: Math.sin(attacker.facing),
        dirZ: Math.cos(attacker.facing),
        radius: 4.5,
        color: 0x2dd4bf,
      });
    }

    if (def.isRanged) {
      this.projectiles.push({
        id: `prj-ba-${Math.random().toString(36).slice(2, 9)}`,
        ownerId: attacker.id,
        team: attacker.team,
        kind: 'BASIC',
        x: attacker.x,
        z: attacker.z,
        vx: 0,
        vz: 0,
        targetId,
        targetX: targetInfo.x,
        targetZ: targetInfo.z,
        speed: 36,
        radius: 0.4,
        maxRange: 28,
        traveled: 0,
        pierce: false,
        hitIds: new Set(),
        damage: rawDmg,
        damageType: 'PHYSICAL',
        color: def.primaryColor,
        alive: true,
      });
      return true;
    }

    this.vfxQueue.push({
      type: 'CLEAVE',
      x: attacker.x + Math.sin(attacker.facing) * 1.8,
      z: attacker.z + Math.cos(attacker.facing) * 1.8,
      dirX: Math.sin(attacker.facing),
      dirZ: Math.cos(attacker.facing),
      radius: triggerValenCleave ? 3.8 : 2.3,
      color: def.primaryColor,
    });

    this.applyDirectAttackDamage(attacker, kind, targetId, rawDmg, forceCrit);
    return true;
  }

  private applyDirectAttackDamage(
    attacker: HeroRuntimeState,
    kind: 'HERO' | 'MINION' | 'TOWER' | 'MONSTER',
    targetId: string,
    rawDmg: number,
    forceCrit = false
  ): void {
    const hasRedBuff = attacker.buffs.some((b) => b.id === 'RED_BUFF');
    const atkDef = HERO_BY_ID[attacker.definitionId];

    if (kind === 'HERO') {
      const target = this.heroes.find((h) => h.id === targetId && h.alive);
      if (!target) return;

      notifyHeroDamagedInTowerRange(target, attacker, this.towers);

      const morgathPen = attacker.chosenEvolutions.some((e) => e?.modifiers.armorPenBonus) ? 0.45 : 0;
      const res = applyDamageToHero(target, rawDmg, 'PHYSICAL', this.matchTime, attacker, {
        canCrit: true,
        forceCrit,
        extraArmorPenPercent: morgathPen,
        floatingTexts: this.floatingTexts,
      });
      this.triggerCombatImpact(attacker, target.x, target.z, {
        isCrit: res.isCrit || forceCrit,
        heavy: attacker.basicAttackCounter % 3 === 0,
        color: atkDef?.accentColor ?? 0xfacc15,
        targetIsPlayer: target.isPlayer,
      });

      if (hasRedBuff && target.alive) {
        applyControlEffect(target.cc, 'SLOW', 1.5, this.matchTime, 0.25);
        applyDamageToHero(target, 48 + attacker.level * 6, 'TRUE', this.matchTime, attacker, {
          floatingTexts: this.floatingTexts,
        });
      }

      if (attacker.definitionId === 'kaelen' && target.alive) {
        const key = `kaelen-${target.id}`;
        const nextCount = (attacker.passiveStacks[key] ?? 0) + 1;
        if (nextCount >= 3) {
          attacker.passiveStacks[key] = 0;
          const trueDmg = Math.round(target.stats.maxHp * 0.07);
          const passiveRes = applyDamageToHero(target, trueDmg, 'TRUE', this.matchTime, attacker, {
            floatingTexts: this.floatingTexts,
          });
          this.triggerCombatImpact(attacker, target.x, target.z, {
            isCrit: true,
            heavy: true,
            color: 0xf97316,
            targetIsPlayer: target.isPlayer,
          });
          if (passiveRes.killed) this.handleHeroKilled(target, attacker);
        } else {
          attacker.passiveStacks[key] = nextCount;
        }
      }

      if (attacker.definitionId === 'seraphina' && target.alive) {
        this.addSeraphinaMark(attacker, target);
      }

      if (res.killed || (!target.alive && target.hp <= 0)) {
        this.handleHeroKilled(target, attacker);
      }
      return;
    }

    if (kind === 'MINION') {
      const m = this.minions.find((x) => x.id === targetId && x.alive);
      if (!m) return;
      m.hp -= Math.round(rawDmg * (600 / (600 + m.armor)));
      m.hitFlashTimer = 0.09;
      if (attacker.isPlayer) {
        this.triggerCombatImpact(attacker, m.x, m.z, { color: atkDef?.primaryColor ?? 0xfef08a });
      }
      if (m.hp <= 0) {
        m.hp = 0;
        m.alive = false;
        resolveMinionDeath(m, attacker, this.heroes, this.drakeStacksByTeam, this.floatingTexts);
        if (attacker.isPlayer) this.audioQueue.push({ type: 'GOLD' });
      }
      return;
    }

    if (kind === 'TOWER') {
      const twr = this.towers.find((t) => t.id === targetId && t.alive);
      if (!twr) return;
      const res = applyDamageToTower(twr, rawDmg, attacker, this.minions, this.towers, this.floatingTexts, this.heroes);
      if (attacker.isPlayer) {
        this.triggerCombatImpact(attacker, twr.x, twr.z, {
          heavy: res.platesBroken > 0,
          color: 0xfacc15,
        });
        if (res.platesBroken > 0) this.audioQueue.push({ type: 'GOLD' });
      }
      if (res.destroyed) {
        this.handleTowerDestroyed(twr, attacker);
      }
      return;
    }

    if (kind === 'MONSTER') {
      const mon = this.monsters.find((m) => m.id === targetId && m.alive);
      if (!mon) return;
      const killRes = applyDamageToMonster(
        mon,
        rawDmg,
        attacker,
        this.heroes,
        this.drakeStacksByTeam,
        this.announcements,
        this.floatingTexts
      );
      if (attacker.isPlayer) {
        this.triggerCombatImpact(attacker, mon.x, mon.z, {
          heavy: killRes.killed,
          color: atkDef?.accentColor ?? 0x38bdf8,
        });
        if (killRes.killed) this.audioQueue.push({ type: 'GOLD' });
      }
      if (killRes.titanSummonedForTeam) {
        this.titanTeamQueued = killRes.titanSummonedForTeam;
      }
      if (killRes.drakeGrantedForTeam) {
        for (const ally of this.heroes) {
          recalculateHeroStats(ally, this.drakeStacksByTeam[ally.team]);
        }
      }
    }
  }

  private addSeraphinaMark(attacker: HeroRuntimeState, target: HeroRuntimeState): void {
    const key = `sera-${target.id}`;
    const stacks = (attacker.passiveStacks[key] ?? 0) + 1;
    if (stacks >= 3) {
      attacker.passiveStacks[key] = 0;
      const burstDmg = 115 + attacker.stats.abilityPower * 0.45;
      attacker.mp = Math.min(attacker.stats.maxMp, attacker.mp + 35);
      const r = applyDamageToHero(target, burstDmg, 'MAGIC', this.matchTime, attacker, {
        floatingTexts: this.floatingTexts,
      });
      if (r.killed) this.handleHeroKilled(target, attacker);
    } else {
      attacker.passiveStacks[key] = stacks;
    }
  }

  public useHealingFlask(hero: HeroRuntimeState): boolean {
    if (!hero.alive || hero.flaskCooldown > 0) return false;
    hero.flaskCooldown = 35;
    hero.buffs = hero.buffs.filter((b) => b.id !== 'FLASK_REGEN');
    hero.buffs.push({ id: 'FLASK_REGEN', remaining: 3.0 });
    this.vfxQueue.push({ type: 'HYMN', x: hero.x, z: hero.z, radius: 2.5, color: 0x4ade80 });
    this.floatingTexts.push({
      id: `ft-flk-${Math.random().toString(36).slice(2, 8)}`,
      x: hero.x,
      z: hero.z,
      text: '圣泉灵药!',
      kind: 'heal',
      age: 0,
      duration: 1.0,
    });
    return true;
  }

  public tryUseTeleportGate(hero: HeroRuntimeState): boolean {
    const gate = findNearbyTeleportGate(hero);
    if (!gate) return false;
    const ok = activateTeleportGate(hero, gate, this.floatingTexts);
    if (ok) {
      if (hero.isPlayer) this.playerMoveTarget = null;
      this.vfxQueue.push({ type: 'FLASH', x: gate.destX, z: gate.destZ, radius: 4.5, color: 0x38bdf8 });
    }
    return ok;
  }

  public castHeroSkill(
    hero: HeroRuntimeState,
    skillIndex: 0 | 1 | 2,
    targetX: number,
    targetZ: number
  ): boolean {
    if (!hero.alive || this.matchTime < hero.cc.stunUntil) return false;
    if (hero.dash || hero.omnislash) {
      if (hero.isPlayer) {
        this.queuedPlayerSkill = {
          skillIndex,
          targetX,
          targetZ,
          expiresAt: this.matchTime + 0.35,
        };
      }
      return false;
    }
    const def = HERO_BY_ID[hero.definitionId];
    if (!def) return false;
    const skill = def.skills[skillIndex];

    const cd = hero.skillCooldowns[skillIndex];
    if (cd > 0) {
      if (hero.isPlayer && cd <= 0.35) {
        this.queuedPlayerSkill = {
          skillIndex,
          targetX,
          targetZ,
          expiresAt: this.matchTime + 0.35,
        };
      }
      return false;
    }
    if (!this.zeroCooldownCheat && hero.mp < skill.manaCost) return false;

    // Lingxiao Q 3-stage combo logic
    let lingxiaoKnockup = 0;
    if (def.id === 'lingxiao' && skillIndex === 0) {
      if (hero.comboSkill0Stage < 2) {
        hero.comboSkill0Stage = (hero.comboSkill0Stage + 1) as 1 | 2;
        hero.comboSkill0Window = 3.8;
        hero.skillCooldowns[0] = 0.3;
      } else {
        hero.comboSkill0Stage = 0;
        hero.comboSkill0Window = 0;
        lingxiaoKnockup = 0.75;
        hero.skillCooldowns[0] = this.zeroCooldownCheat ? 0.25 : getEffectiveSkillCooldown(hero, 0);
      }
      if (!this.zeroCooldownCheat) hero.mp -= skill.manaCost;
    } else {
      if (!this.zeroCooldownCheat) {
        hero.mp -= skill.manaCost;
        hero.skillCooldowns[skillIndex] = getEffectiveSkillCooldown(hero, skillIndex);
      } else {
        hero.skillCooldowns[skillIndex] = 0.25;
      }
    }

    hero.lastAttackedOrCastTime = this.matchTime;
    hero.recallChanneling = 0;
    hero.animState = skillIndex === 0 ? 'SKILL_0' : skillIndex === 1 ? 'SKILL_1' : 'SKILL_2';
    hero.animTimer = 0.42;
    hero.buffs = hero.buffs.filter((b) => b.id !== 'HOMEGUARD');
    if (hero.isPlayer && skillIndex === 2) {
      this.cameraZoomImpulse = Math.max(this.cameraZoomImpulse, 0.85);
    }

    if (def.id === 'morgath') {
      hero.passiveStacks['empowered'] = 1;
    } else if (def.id === 'lingxiao') {
      hero.passiveStacks['spiritBlades'] = Math.min(3, (hero.passiveStacks['spiritBlades'] ?? 0) + 1);
    } else if (def.id === 'aurelia') {
      const shieldVal = 110 + hero.stats.abilityPower * 0.45;
      grantShield(hero, shieldVal, 3.0, this.matchTime);
    }

    let dx = targetX - hero.x;
    let dz = targetZ - hero.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      dx = Math.sin(hero.facing);
      dz = Math.cos(hero.facing);
      dist = 1;
    }
    const dirX = dx / dist;
    const dirZ = dz / dist;
    hero.facing = Math.atan2(dirX, dirZ);

    const clampedRange = Math.min(dist, skill.range);
    const dest = resolveDashOrFlashDestination(
      hero.x,
      hero.z,
      hero.x + dirX * clampedRange,
      hero.z + dirZ * clampedRange,
      hero.radius
    );

    let dmgMult = 1.0;
    let radiusMult = 1.0;
    let extraStun = 0;
    let trueDmgPercent = 0;
    let allyShieldRatio = skill.shieldRatio ?? 0;
    let secondaryBurst = 0;
    let slowZonePercent = 0;
    let extraArmorPen = 0;
    let extraLifesteal = 0;
    let extraMoveSpeed = 0;
    let zoneHealDuration = 0;
    let applyThreeRing = false;

    for (const evo of hero.chosenEvolutions) {
      if (!evo || evo.skillIndex !== skillIndex) continue;
      if (evo.modifiers.damageBonusRatio) dmgMult += evo.modifiers.damageBonusRatio;
      if (evo.modifiers.aoeRadiusScale) radiusMult *= evo.modifiers.aoeRadiusScale;
      if (evo.modifiers.stunDurationBonus) extraStun += evo.modifiers.stunDurationBonus;
      if (evo.modifiers.trueDamagePercent) trueDmgPercent += evo.modifiers.trueDamagePercent;
      if (evo.modifiers.allyShieldRatio) allyShieldRatio += evo.modifiers.allyShieldRatio;
      if (evo.modifiers.secondaryBurstRatio) secondaryBurst += evo.modifiers.secondaryBurstRatio;
      if (evo.modifiers.slowZonePercent) slowZonePercent = Math.max(slowZonePercent, evo.modifiers.slowZonePercent);
      if (evo.modifiers.armorPenBonus) extraArmorPen += evo.modifiers.armorPenBonus;
      if (evo.modifiers.lifestealBonus) extraLifesteal += evo.modifiers.lifestealBonus;
      if (evo.modifiers.moveSpeedBonus) extraMoveSpeed += evo.modifiers.moveSpeedBonus;
      if (evo.modifiers.zoneHealDuration) zoneHealDuration += evo.modifiers.zoneHealDuration;
      if (evo.modifiers.applyThreeRingPassive) applyThreeRing = true;
    }

    const baseTotal =
      (skill.baseDamage +
        hero.stats.attackDamage * skill.adRatio +
        hero.stats.abilityPower * skill.apRatio) *
      dmgMult;

    if (hero.isPlayer) {
      this.audioQueue.push({ type: 'SKILL', heroDefId: def.id, skillIndex });
      if (skillIndex === 2) {
        this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.45);
      }
    }

    // 1. Animated Dashes (Valen Q, Morgath Q, Kaelen W Spin Roll, Lingxiao Q 3-Stage)
    if (skill.dashDistance && skill.dashDistance > 0) {
      const dashLen = Math.min(dist > 0.2 ? clampedRange : skill.dashDistance, skill.dashDistance);
      const dashDest = resolveDashOrFlashDestination(
        hero.x,
        hero.z,
        hero.x + dirX * dashLen,
        hero.z + dirZ * dashLen,
        hero.radius
      );
      if (hero.isPlayer) this.playerMoveTarget = null;

      if (allyShieldRatio > 0) {
        grantShield(hero, hero.stats.maxHp * allyShieldRatio, 3.0, this.matchTime);
      }
      if (extraMoveSpeed > 0) {
        hero.buffs.push({ id: 'SANCTUM_HASTE', remaining: 2.5 });
        recalculateHeroStats(hero, this.drakeStacksByTeam[hero.team]);
      }

      const kind =
        def.id === 'valen'
          ? 'VALEN_Q'
          : def.id === 'morgath'
            ? 'MORGATH_Q'
            : def.id === 'kaelen'
              ? 'KAELEN_W'
              : 'LINGXIAO_Q';

      hero.dash = {
        startX: hero.x,
        startZ: hero.z,
        endX: dashDest.x,
        endZ: dashDest.z,
        duration: def.id === 'kaelen' ? 0.26 : 0.22,
        elapsed: 0,
        spinRoll: def.id === 'kaelen',
        onArriveKind: kind,
        radius: skill.radius * radiusMult + 0.9,
        damage: baseTotal,
        damageType: skill.damageType,
        stunDuration: (def.id === 'lingxiao' ? lingxiaoKnockup : skill.stunDuration ?? 0) + extraStun,
        slowPercent: skill.slowPercent ?? 0,
        slowDuration: skill.slowDuration ?? 0,
        hitIds: new Set(),
        extraArmorPen,
        extraLifesteal,
      };
      this.vfxQueue.push({
        type: 'DASH',
        x: (hero.x + dashDest.x) / 2,
        z: (hero.z + dashDest.z) / 2,
        dirX,
        dirZ,
        radius: dashLen,
        color: def.primaryColor,
      });
      return true;
    }

    // 2. Morgath W: 5 Fan-Spread Shadow Daggers
    if (def.id === 'morgath' && skillIndex === 1) {
      const baseAngle = Math.atan2(dirX, dirZ);
      const offsets = [-0.42, -0.21, 0, 0.21, 0.42];
      for (const angOff of offsets) {
        const a = baseAngle + angOff;
        this.projectiles.push({
          id: `prj-dag-${Math.random().toString(36).slice(2, 9)}`,
          ownerId: hero.id,
          team: hero.team,
          kind: 'SKILL_DAGGER',
          x: hero.x + Math.sin(a) * 0.9,
          z: hero.z + Math.cos(a) * 0.9,
          vx: Math.sin(a) * (skill.projectileSpeed ?? 28),
          vz: Math.cos(a) * (skill.projectileSpeed ?? 28),
          speed: skill.projectileSpeed ?? 28,
          radius: 1.35,
          maxRange: skill.range,
          traveled: 0,
          pierce: true,
          hitIds: new Set(),
          damage: baseTotal * 0.42,
          damageType: 'PHYSICAL',
          armorPenPercent: extraArmorPen,
          slowPercent: skill.slowPercent,
          slowDuration: skill.slowDuration,
          healAllyAmount: (skill.healBase ?? 190) * 0.22,
          color: 0xef4444,
          skillIndex,
          alive: true,
        });
      }
      return true;
    }

    // 3. Linear Projectile Skills (Seraphina Q, Kaelen Q, Aurelia Q)
    if (skill.projectileSpeed && skill.projectileSpeed > 0) {
      const healAmount =
        skill.healBase ? (skill.healBase + hero.stats.abilityPower * (skill.healApRatio ?? 0)) * dmgMult : 0;
      this.projectiles.push({
        id: `prj-sk-${Math.random().toString(36).slice(2, 9)}`,
        ownerId: hero.id,
        team: hero.team,
        kind: 'SKILL_LINE',
        x: hero.x + dirX * 0.9,
        z: hero.z + dirZ * 0.9,
        vx: dirX * skill.projectileSpeed,
        vz: dirZ * skill.projectileSpeed,
        speed: skill.projectileSpeed,
        radius: skill.radius * radiusMult,
        maxRange: skill.range,
        traveled: 0,
        pierce: true,
        hitIds: new Set(),
        damage: baseTotal,
        damageType: skill.damageType,
        armorPenPercent: extraArmorPen,
        stunDuration: (skill.stunDuration ?? 0) + extraStun,
        slowPercent: skill.slowPercent,
        slowDuration: skill.slowDuration,
        healAllyAmount: healAmount,
        color: def.primaryColor,
        skillIndex,
        alive: true,
      });
      return true;
    }

    // 4. Valen R: True Parabolic Leap + Sanctuary Cathedral Dome
    if (def.id === 'valen' && skillIndex === 2) {
      if (hero.isPlayer) this.playerMoveTarget = null;
      hero.dash = {
        startX: hero.x,
        startZ: hero.z,
        endX: dest.x,
        endZ: dest.z,
        duration: 0.38,
        elapsed: 0,
        leapPeakY: 4.5,
        onArriveKind: 'VALEN_R',
        radius: skill.radius * radiusMult,
        damage: baseTotal,
        damageType: 'PHYSICAL',
        stunDuration: (skill.stunDuration ?? 1.1) + extraStun,
        slowPercent: 0.3,
        slowDuration: 2.0,
        hitIds: new Set(),
        trueDmgPercent,
        allyShieldRatio,
      };
      return true;
    }

    // 5. Morgath R: 5-Strike Untargetable Omnislash
    if (def.id === 'morgath' && skillIndex === 2) {
      hero.untargetableUntil = this.matchTime + 0.72;
      if (hero.isPlayer) this.playerMoveTarget = null;
      hero.omnislash = {
        cx: dest.x,
        cz: dest.z,
        strikesLeft: 5,
        timer: 0.02,
        radius: skill.radius * radiusMult,
        damagePerStrike: baseTotal * 0.25,
        extraArmorPen,
      };
      return true;
    }

    // 6. Seraphina W: Gravity Black Hole (real pull!)
    if (def.id === 'seraphina' && skillIndex === 1) {
      const rad = skill.radius * radiusMult;
      this.hazards.push({
        id: `hz-grav-${Math.random().toString(36).slice(2, 8)}`,
        ownerId: hero.id,
        team: hero.team,
        kind: 'GRAVITY_WELL',
        x: dest.x,
        z: dest.z,
        radius: rad,
        remaining: 0.85,
        tickInterval: 0.4,
        tickTimer: 0.35,
        damagePerTick: baseTotal * 0.55,
        damageType: 'MAGIC',
        pullStrength: 10.5,
        stunDuration: (skill.stunDuration ?? 1.0) + extraStun,
      });
      this.vfxQueue.push({ type: 'GRAVITY', x: dest.x, z: dest.z, radius: rad, color: 0x38bdf8 });
      return true;
    }

    // 7. Seraphina R: Sky Meteor + Optional Secondary Burst / Frost Rift
    if (def.id === 'seraphina' && skillIndex === 2) {
      const rad = skill.radius * radiusMult;
      this.hazards.push({
        id: `hz-met-${Math.random().toString(36).slice(2, 8)}`,
        ownerId: hero.id,
        team: hero.team,
        kind: 'METEOR_DELAY',
        x: dest.x,
        z: dest.z,
        radius: rad,
        remaining: secondaryBurst > 0 ? 1.45 : 0.65,
        tickInterval: 0.55,
        tickTimer: 0.55,
        damagePerTick: baseTotal,
        damageType: 'MAGIC',
        stunDuration: (skill.stunDuration ?? 0.5) + extraStun,
        slowPercent: slowZonePercent,
        exploded: false,
      });
      if (secondaryBurst > 0) {
        this.hazards.push({
          id: `hz-met2-${Math.random().toString(36).slice(2, 8)}`,
          ownerId: hero.id,
          team: hero.team,
          kind: 'METEOR_DELAY',
          x: dest.x,
          z: dest.z,
          radius: rad * 0.9,
          remaining: 1.4,
          tickInterval: 1.35,
          tickTimer: 1.35,
          damagePerTick: baseTotal * secondaryBurst,
          damageType: 'MAGIC',
          stunDuration: 0.35,
          exploded: false,
        });
      }
      if (slowZonePercent > 0) {
        this.hazards.push({
          id: `hz-fr-${Math.random().toString(36).slice(2, 8)}`,
          ownerId: hero.id,
          team: hero.team,
          kind: 'FROST_RIFT',
          x: dest.x,
          z: dest.z,
          radius: rad,
          remaining: 4.1,
          tickInterval: 0.6,
          tickTimer: 0.65,
          damagePerTick: Math.round(55 + hero.stats.abilityPower * 0.25),
          damageType: 'MAGIC',
          slowPercent: slowZonePercent,
        });
      }
      this.vfxQueue.push({ type: 'METEOR', x: dest.x, z: dest.z, radius: rad, color: 0x38bdf8 });
      return true;
    }

    // 8. Kaelen R: Continuous Arrow Storm
    if (def.id === 'kaelen' && skillIndex === 2) {
      const rad = skill.radius * radiusMult;
      if (extraLifesteal > 0 || extraMoveSpeed > 0) {
        hero.buffs.push({ id: 'SANCTUM_HASTE', remaining: 3.0 });
        recalculateHeroStats(hero, this.drakeStacksByTeam[hero.team]);
      }
      this.hazards.push({
        id: `hz-arr-${Math.random().toString(36).slice(2, 8)}`,
        ownerId: hero.id,
        team: hero.team,
        kind: 'ARROW_STORM',
        x: dest.x,
        z: dest.z,
        radius: rad,
        remaining: 3.0,
        tickInterval: 0.5,
        tickTimer: 0.05,
        vfxTimer: 0,
        damagePerTick: baseTotal / 5.5,
        damageType: 'PHYSICAL',
        slowPercent: skill.slowPercent ?? 0.3,
        applyThreeRing,
      });
      this.vfxQueue.push({ type: 'METEOR', x: dest.x, z: dest.z, radius: rad, color: 0xf97316 });
      return true;
    }

    // 9. Lingxiao R: 12 Falling Celestial Spirit Swords Storm
    if (def.id === 'lingxiao' && skillIndex === 2) {
      const rad = skill.radius * radiusMult;
      if (extraMoveSpeed > 0) {
        hero.buffs.push({ id: 'SANCTUM_HASTE', remaining: 3.2 });
        recalculateHeroStats(hero, this.drakeStacksByTeam[hero.team]);
      }
      hero.airborneVelY = 7.5;
      this.hazards.push({
        id: `hz-swd-${Math.random().toString(36).slice(2, 8)}`,
        ownerId: hero.id,
        team: hero.team,
        kind: 'SWORD_RAIN',
        x: dest.x,
        z: dest.z,
        radius: rad,
        remaining: 2.4,
        tickInterval: 0.4,
        tickTimer: 0.05,
        vfxTimer: 0,
        damagePerTick: baseTotal / 5.2,
        damageType: 'PHYSICAL',
        trueDamagePercent: trueDmgPercent,
        armorPenPercent: extraArmorPen,
        slowPercent: skill.slowPercent ?? 0.35,
        stunDuration: 0.25,
      });
      this.vfxQueue.push({ type: 'SWORD_FALL', x: dest.x, z: dest.z, radius: rad, color: 0x2dd4bf });
      return true;
    }

    // 10. Aurelia R: Radiant Hymn Sanctuary
    if (def.id === 'aurelia' && skillIndex === 2) {
      const rad = skill.radius * radiusMult;
      const healVal = (skill.healBase ?? 520) + hero.stats.abilityPower * (skill.healApRatio ?? 1.15);
      for (const ally of this.heroes) {
        if (!ally.alive || ally.team !== hero.team) continue;
        if (distance(hero.x, hero.z, ally.x, ally.z) <= rad) {
          healHero(ally, healVal, hero, this.matchTime, this.floatingTexts);
        }
      }
      this.applyAreaSkillHit(
        hero,
        hero.x,
        hero.z,
        rad,
        baseTotal,
        'MAGIC',
        (skill.stunDuration ?? 0.85) + extraStun,
        0.3,
        1.5
      );
      if (zoneHealDuration > 0) {
        this.hazards.push({
          id: `hz-aur-${Math.random().toString(36).slice(2, 8)}`,
          ownerId: hero.id,
          team: hero.team,
          kind: 'ORACLE_HYMN',
          x: hero.x,
          z: hero.z,
          radius: rad,
          remaining: zoneHealDuration,
          tickInterval: 0.75,
          tickTimer: 0.5,
          damagePerTick: 0,
          damageType: 'MAGIC',
          allyHealPerTick: Math.round(145 + hero.stats.abilityPower * 0.35),
        });
      }
      this.vfxQueue.push({ type: 'HYMN', x: hero.x, z: hero.z, radius: rad, color: 0xfde047 });
      return true;
    }

    // 11. Self/Area AoE Skills (Valen W, Lingxiao W, Aurelia W)
    const centerX = skill.targeting === 'SELF' ? hero.x : dest.x;
    const centerZ = skill.targeting === 'SELF' ? hero.z : dest.z;
    const rad = skill.radius * radiusMult;

    if (allyShieldRatio > 0) {
      if (def.id === 'lingxiao') {
        grantShield(hero, hero.stats.maxHp * allyShieldRatio, 3.5, this.matchTime);
      } else {
        for (const ally of this.heroes) {
          if (!ally.alive || ally.team !== hero.team) continue;
          if (distance(centerX, centerZ, ally.x, ally.z) <= rad) {
            grantShield(ally, ally.stats.maxHp * allyShieldRatio, 3.5, this.matchTime);
            ally.buffs.push({ id: 'SANCTUM_HASTE', remaining: 2.0 });
          }
        }
      }
    }

    const hits = this.applyAreaSkillHit(
      hero,
      centerX,
      centerZ,
      rad,
      baseTotal,
      skill.damageType,
      (skill.stunDuration ?? 0) + extraStun,
      skill.slowPercent ?? 0,
      skill.slowDuration ?? 0,
      extraArmorPen,
      extraLifesteal
    );

    if (def.id === 'valen' && skillIndex === 1 && hits.hitEnemyHero) {
      healHero(hero, hero.stats.maxHp * 0.09 + (skill.healBase ?? 0), hero, this.matchTime, this.floatingTexts);
    }

    this.vfxQueue.push({
      type: 'SANCTUM',
      x: centerX,
      z: centerZ,
      radius: rad,
      color: def.primaryColor,
    });

    return true;
  }

  private applyAreaSkillHit(
    attacker: HeroRuntimeState,
    cx: number,
    cz: number,
    radius: number,
    rawDmg: number,
    damageType: 'PHYSICAL' | 'MAGIC' | 'TRUE',
    stunDuration = 0,
    slowPercent = 0,
    slowDuration = 0,
    extraArmorPen = 0,
    extraLifesteal = 0,
    knockupVelY = 0
  ): { hitEnemyHero: boolean } {
    let hitEnemyHero = false;
    const rSq = radius * radius;
    const atkDef = HERO_BY_ID[attacker.definitionId];

    for (const target of this.heroes) {
      if (!target.alive || target.team === attacker.team) continue;
      if (distanceSq(cx, cz, target.x, target.z) <= rSq) {
        hitEnemyHero = true;
        notifyHeroDamagedInTowerRange(target, attacker, this.towers);
        if (stunDuration > 0) applyControlEffect(target.cc, 'STUN', stunDuration, this.matchTime);
        if (knockupVelY > 0) target.airborneVelY = Math.max(target.airborneVelY, knockupVelY);
        if (slowPercent > 0 && slowDuration > 0) {
          applyControlEffect(target.cc, 'SLOW', slowDuration, this.matchTime, slowPercent);
        }
        const res = applyDamageToHero(target, rawDmg, damageType, this.matchTime, attacker, {
          extraArmorPenPercent: extraArmorPen,
          lifestealBonus: extraLifesteal,
          floatingTexts: this.floatingTexts,
        });
        this.triggerCombatImpact(attacker, target.x, target.z, {
          heavy: stunDuration > 0 || knockupVelY > 0 || rawDmg >= 240,
          isCrit: res.isCrit,
          color: atkDef?.primaryColor ?? 0x38bdf8,
          targetIsPlayer: target.isPlayer,
        });
        if (attacker.definitionId === 'seraphina' && target.alive) {
          this.addSeraphinaMark(attacker, target);
        }
        if (res.killed) this.handleHeroKilled(target, attacker);
      }
    }

    for (const m of this.minions) {
      if (!m.alive || m.team === attacker.team) continue;
      if (distanceSq(cx, cz, m.x, m.z) <= rSq) {
        if (knockupVelY > 0) m.airborneVelY = Math.max(m.airborneVelY, knockupVelY * 0.85);
        m.hp -= Math.round(rawDmg * 0.9);
        m.hitFlashTimer = 0.09;
        if (m.hp <= 0) {
          m.hp = 0;
          m.alive = false;
          resolveMinionDeath(m, attacker, this.heroes, this.drakeStacksByTeam, this.floatingTexts);
          if (attacker.isPlayer) this.audioQueue.push({ type: 'GOLD' });
        }
      }
    }

    for (const mon of this.monsters) {
      if (!mon.alive) continue;
      if (distanceSq(cx, cz, mon.x, mon.z) <= (radius + mon.radius) * (radius + mon.radius)) {
        const kr = applyDamageToMonster(
          mon,
          rawDmg,
          attacker,
          this.heroes,
          this.drakeStacksByTeam,
          this.announcements,
          this.floatingTexts
        );
        if (kr.titanSummonedForTeam) this.titanTeamQueued = kr.titanSummonedForTeam;
        if (kr.drakeGrantedForTeam) {
          for (const h of this.heroes) recalculateHeroStats(h, this.drakeStacksByTeam[h.team]);
        }
      }
    }

    return { hitEnemyHero };
  }

  public castBattleSpell(hero: HeroRuntimeState, targetX: number, targetZ: number): boolean {
    if (!hero.alive || hero.battleSpellCooldown > 0) return false;
    const spell = BATTLE_SPELLS[hero.battleSpell];
    hero.battleSpellCooldown = this.zeroCooldownCheat ? 1.5 : spell.cooldown;
    hero.recallChanneling = 0;

    if (hero.battleSpell === 'FLASH') {
      let dx = targetX - hero.x;
      let dz = targetZ - hero.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.05) {
        dx = Math.sin(hero.facing);
        dz = Math.cos(hero.facing);
      } else {
        dx /= d;
        dz /= d;
      }
      const dist = Math.min(11.0, d > 0.2 ? d : 11.0);
      const dest = resolveDashOrFlashDestination(
        hero.x,
        hero.z,
        hero.x + dx * dist,
        hero.z + dz * dist,
        hero.radius
      );
      hero.x = dest.x;
      hero.z = dest.z;
      if (hero.isPlayer) this.playerMoveTarget = null;
      this.vfxQueue.push({ type: 'FLASH', x: hero.x, z: hero.z, radius: 2.5, color: 0xfacc15 });
    } else if (hero.battleSpell === 'HASTE') {
      hero.buffs.push({ id: 'SANCTUM_HASTE', remaining: 6.0 });
      recalculateHeroStats(hero, this.drakeStacksByTeam[hero.team]);
    } else if (hero.battleSpell === 'HEAL') {
      for (const ally of this.heroes) {
        if (!ally.alive || ally.team !== hero.team) continue;
        if (distance(hero.x, hero.z, ally.x, ally.z) <= 9.0) {
          healHero(ally, ally.stats.maxHp * 0.22, hero, this.matchTime, this.floatingTexts);
          ally.buffs.push({ id: 'SANCTUM_HASTE', remaining: 2.0 });
        }
      }
      this.vfxQueue.push({ type: 'HYMN', x: hero.x, z: hero.z, radius: 5.5, color: 0x4ade80 });
    } else if (hero.battleSpell === 'SMITE') {
      const mon = this.monsters
        .filter((m) => m.alive && distance(hero.x, hero.z, m.x, m.z) <= 11.0)
        .sort((a, b) => distanceSq(hero.x, hero.z, a.x, a.z) - distanceSq(hero.x, hero.z, b.x, b.z))[0];
      if (mon) {
        const kr = applyDamageToMonster(
          mon,
          950,
          hero,
          this.heroes,
          this.drakeStacksByTeam,
          this.announcements,
          this.floatingTexts
        );
        healHero(hero, (hero.stats.maxHp - hero.hp) * 0.15, hero, this.matchTime, this.floatingTexts);
        if (kr.titanSummonedForTeam) this.titanTeamQueued = kr.titanSummonedForTeam;
        if (kr.drakeGrantedForTeam) {
          for (const h of this.heroes) recalculateHeroStats(h, this.drakeStacksByTeam[h.team]);
        }
      } else {
        const enemy = this.heroes
          .filter((h) => h.alive && h.team !== hero.team && distance(hero.x, hero.z, h.x, h.z) <= 10.0)
          .sort((a, b) => a.hp - b.hp)[0];
        if (enemy) {
          applyControlEffect(enemy.cc, 'SLOW', 2.0, this.matchTime, 0.4);
          const res = applyDamageToHero(enemy, 260, 'TRUE', this.matchTime, hero, {
            floatingTexts: this.floatingTexts,
          });
          if (res.killed) this.handleHeroKilled(enemy, hero);
        }
      }
    }

    if (hero.isPlayer) this.audioQueue.push({ type: 'SKILL', heroDefId: hero.definitionId, skillIndex: 2 });
    return true;
  }

  public startRecall(hero: HeroRuntimeState): void {
    if (!hero.alive || hero.recallChanneling > 0) return;
    hero.recallChanneling = 3.5;
    if (hero.isPlayer) {
      this.playerMoveTarget = null;
      this.playerAttackTarget = null;
    }
  }

  public emitPing(team: Team, senderName: string, type: PingType, x: number, z: number): void {
    const safe = resolveObstacleCollisions(x, z, 0.5);
    const ping: PingSignal = {
      id: `ping-${Math.random().toString(36).slice(2, 8)}`,
      team,
      senderName,
      type,
      x: safe.x,
      z: safe.z,
      remaining: 4.5,
    };
    this.pings.push(ping);
    respondToPing(this.heroes, ping, this.matchTime);
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;

      if (p.targetId) {
        const tgt = this.resolveTargetPosition(
          p.kind === 'TOWER_LASER'
            ? this.heroes.some((h) => h.id === p.targetId)
              ? 'HERO'
              : 'MINION'
            : this.heroes.some((h) => h.id === p.targetId)
              ? 'HERO'
              : this.minions.some((m) => m.id === p.targetId)
                ? 'MINION'
                : this.towers.some((t) => t.id === p.targetId)
                  ? 'TOWER'
                  : 'MONSTER',
          p.targetId
        );
        if (!tgt) {
          p.alive = false;
          continue;
        }
        const dx = tgt.x - p.x;
        const dz = tgt.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= p.speed * dt + tgt.radius * 0.5) {
          p.alive = false;
          if (p.kind === 'TOWER_LASER') {
            const targetHero = this.heroes.find((h) => h.id === p.targetId && h.alive);
            if (targetHero) {
              const res = applyDamageToHero(targetHero, p.damage, 'PHYSICAL', this.matchTime, null, {
                floatingTexts: this.floatingTexts,
              });
              if (res.killed) this.handleHeroKilled(targetHero, null);
            } else {
              const targetMinion = this.minions.find((m) => m.id === p.targetId && m.alive);
              if (targetMinion) {
                targetMinion.hp -= p.damage;
                if (targetMinion.hp <= 0) {
                  targetMinion.hp = 0;
                  targetMinion.alive = false;
                }
              }
            }
          } else {
            const attacker = this.heroes.find((h) => h.id === p.ownerId);
            if (attacker) {
              const kind = this.heroes.some((h) => h.id === p.targetId)
                ? 'HERO'
                : this.minions.some((m) => m.id === p.targetId)
                  ? 'MINION'
                  : this.towers.some((t) => t.id === p.targetId)
                    ? 'TOWER'
                    : 'MONSTER';
              this.applyDirectAttackDamage(attacker, kind, p.targetId, p.damage);
            }
          }
          continue;
        }
        p.x += (dx / dist) * p.speed * dt;
        p.z += (dz / dist) * p.speed * dt;
        continue;
      }

      const stepDist = p.speed * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.traveled += stepDist;
      if (p.traveled >= p.maxRange) {
        p.alive = false;
        continue;
      }

      const attacker = this.heroes.find((h) => h.id === p.ownerId) ?? null;
      if (p.healAllyAmount && p.healAllyAmount > 0 && attacker) {
        for (const ally of this.heroes) {
          if (!ally.alive || ally.team !== p.team || p.hitIds.has(ally.id)) continue;
          if (distance(p.x, p.z, ally.x, ally.z) <= p.radius + ally.radius) {
            p.hitIds.add(ally.id);
            healHero(ally, p.healAllyAmount, attacker, this.matchTime, this.floatingTexts);
            this.vfxQueue.push({ type: 'HEAL_PULSE', x: ally.x, z: ally.z, radius: 1.8, color: 0x4ade80 });
          }
        }
      }

      for (const target of this.heroes) {
        if (!target.alive || target.team === p.team || p.hitIds.has(target.id)) continue;
        if (distance(p.x, p.z, target.x, target.z) <= p.radius + target.radius) {
          p.hitIds.add(target.id);
          if (attacker) notifyHeroDamagedInTowerRange(target, attacker, this.towers);
          if (p.stunDuration) applyControlEffect(target.cc, 'STUN', p.stunDuration, this.matchTime);
          if (p.slowPercent && p.slowDuration) {
            applyControlEffect(target.cc, 'SLOW', p.slowDuration, this.matchTime, p.slowPercent);
          }
          const res = applyDamageToHero(target, p.damage, p.damageType, this.matchTime, attacker, {
            extraArmorPenPercent: p.armorPenPercent,
            floatingTexts: this.floatingTexts,
          });
          this.triggerCombatImpact(attacker, target.x, target.z, {
            heavy: Boolean(p.stunDuration && p.stunDuration > 0) || p.damage >= 220,
            isCrit: res.isCrit,
            color: p.color,
            targetIsPlayer: target.isPlayer,
          });
          if (attacker?.definitionId === 'seraphina' && target.alive) {
            this.addSeraphinaMark(attacker, target);
          }
          if (res.killed) this.handleHeroKilled(target, attacker);
          if (!p.pierce) {
            p.alive = false;
            break;
          }
        }
      }

      if (p.alive) {
        for (const m of this.minions) {
          if (!m.alive || m.team === p.team || p.hitIds.has(m.id)) continue;
          if (distance(p.x, p.z, m.x, m.z) <= p.radius + m.radius) {
            p.hitIds.add(m.id);
            m.hp -= Math.round(p.damage * 0.9);
            m.hitFlashTimer = 0.09;
            if (m.hp <= 0) {
              m.hp = 0;
              m.alive = false;
              resolveMinionDeath(m, attacker, this.heroes, this.drakeStacksByTeam, this.floatingTexts);
              if (attacker?.isPlayer) this.audioQueue.push({ type: 'GOLD' });
            }
          }
        }
        for (const mon of this.monsters) {
          if (!mon.alive || p.hitIds.has(mon.id)) continue;
          if (distance(p.x, p.z, mon.x, mon.z) <= p.radius + mon.radius) {
            p.hitIds.add(mon.id);
            const kr = applyDamageToMonster(
              mon,
              p.damage,
              attacker,
              this.heroes,
              this.drakeStacksByTeam,
              this.announcements,
              this.floatingTexts
            );
            if (kr.titanSummonedForTeam) this.titanTeamQueued = kr.titanSummonedForTeam;
            if (kr.drakeGrantedForTeam) {
              for (const h of this.heroes) recalculateHeroStats(h, this.drakeStacksByTeam[h.team]);
            }
          }
        }
      }
    }
  }

  private updateHazards(dt: number): void {
    for (const hz of this.hazards) {
      hz.remaining -= dt;

      // Continuous gravity pull (Seraphina W)
      if (hz.pullStrength && hz.pullStrength > 0) {
        for (const target of this.heroes) {
          if (!target.alive || target.team === hz.team || target.isDummy) continue;
          const dist = distance(target.x, target.z, hz.x, hz.z);
          if (dist <= hz.radius && dist > 0.35) {
            target.buffs = target.buffs.filter((b) => b.id !== 'HOMEGUARD');
            applyControlEffect(target.cc, 'SLOW', 0.25, this.matchTime, 0.45);
            const next = resolveObstacleCollisions(
              target.x + ((hz.x - target.x) / dist) * hz.pullStrength * dt,
              target.z + ((hz.z - target.z) / dist) * hz.pullStrength * dt,
              target.radius
            );
            target.x = next.x;
            target.z = next.z;
          }
        }
      }

      // Continuous falling arrow/sword VFX
      if (hz.kind === 'ARROW_STORM' || hz.kind === 'SWORD_RAIN') {
        hz.vfxTimer = (hz.vfxTimer ?? 0) - dt;
        if (hz.vfxTimer <= 0) {
          hz.vfxTimer = 0.14;
          const ang = Math.random() * Math.PI * 2;
          const rad = Math.random() * hz.radius * 0.85;
          this.vfxQueue.push({
            type: hz.kind === 'SWORD_RAIN' ? 'SWORD_FALL' : 'ARROW_FALL',
            x: hz.x + Math.cos(ang) * rad,
            z: hz.z + Math.sin(ang) * rad,
            radius: 1.5,
            color: hz.kind === 'SWORD_RAIN' ? 0x2dd4bf : 0xf97316,
          });
        }
      }

      hz.tickTimer -= dt;
      if (hz.tickTimer > 0) continue;
      hz.tickTimer = hz.tickInterval;

      const owner = this.heroes.find((h) => h.id === hz.ownerId) ?? null;

      if (hz.allyShieldRatio || hz.allyHealPerTick) {
        for (const ally of this.heroes) {
          if (!ally.alive || ally.team !== hz.team) continue;
          if (distance(hz.x, hz.z, ally.x, ally.z) <= hz.radius) {
            if (hz.allyShieldRatio) {
              grantShield(ally, ally.stats.maxHp * (hz.allyShieldRatio * 0.45), 1.5, this.matchTime);
            }
            if (hz.allyHealPerTick) {
              healHero(ally, hz.allyHealPerTick, owner, this.matchTime, this.floatingTexts);
              ally.mp = Math.min(ally.stats.maxMp, ally.mp + 24);
            }
          }
        }
      }

      if (hz.kind === 'METEOR_DELAY') {
        if (hz.exploded) continue;
        hz.exploded = true;
        this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.55);
      }

      if (hz.damagePerTick > 0 || (hz.trueDamagePercent ?? 0) > 0) {
        for (const target of this.heroes) {
          if (!target.alive || target.team === hz.team) continue;
          if (distance(hz.x, hz.z, target.x, target.z) <= hz.radius) {
            if (owner) notifyHeroDamagedInTowerRange(target, owner, this.towers);
            if (hz.stunDuration) applyControlEffect(target.cc, 'STUN', hz.stunDuration, this.matchTime);
            if (hz.slowPercent) applyControlEffect(target.cc, 'SLOW', 1.1, this.matchTime, hz.slowPercent);

            if (hz.damagePerTick > 0) {
              const res = applyDamageToHero(target, hz.damagePerTick, hz.damageType, this.matchTime, owner, {
                extraArmorPenPercent: hz.armorPenPercent ?? 0,
                floatingTexts: this.floatingTexts,
              });
              if (res.killed) this.handleHeroKilled(target, owner);
            }
            if ((hz.trueDamagePercent ?? 0) > 0 && target.alive) {
              const res2 = applyDamageToHero(
                target,
                target.stats.maxHp * hz.trueDamagePercent!,
                'TRUE',
                this.matchTime,
                owner,
                { floatingTexts: this.floatingTexts }
              );
              if (res2.killed) this.handleHeroKilled(target, owner);
            }
            if (hz.applyThreeRing && owner && target.alive) {
              const key = `kaelen-${target.id}`;
              const nextC = (owner.passiveStacks[key] ?? 0) + 1;
              if (nextC >= 3) {
                owner.passiveStacks[key] = 0;
                const r3 = applyDamageToHero(
                  target,
                  target.stats.maxHp * 0.07,
                  'TRUE',
                  this.matchTime,
                  owner,
                  { floatingTexts: this.floatingTexts }
                );
                if (r3.killed) this.handleHeroKilled(target, owner);
              } else {
                owner.passiveStacks[key] = nextC;
              }
            }
          }
        }
      }
    }
  }

  private pushKillFeed(entry: Omit<KillFeedEvent, 'id' | 'remaining'>): void {
    this.killFeed.push({
      ...entry,
      id: `kf-${Math.random().toString(36).slice(2, 8)}`,
      remaining: 6.5,
    });
    if (this.killFeed.length > 4) {
      this.killFeed.shift();
    }
  }

  private handleHeroKilled(victim: HeroRuntimeState, killer: HeroRuntimeState | null): void {
    this.vfxQueue.push({ type: 'DEATH', x: victim.x, z: victim.z, radius: 3.4, color: 0xef4444 });
    if (victim.isDummy) {
      victim.deaths += 1;
      victim.respawnTimer = 3;
      return;
    }

    const outcome = resolveHeroKill(
      victim,
      killer,
      this.heroes,
      this.streakState,
      this.matchTime
    );

    if (killer?.isPlayer || victim.isPlayer) {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.068);
      this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.55);
      this.cameraZoomImpulse = Math.max(this.cameraZoomImpulse, 1.0);
    }

    const killerPortrait = killer ? HERO_BY_ID[killer.definitionId]?.portrait : undefined;
    const victimPortrait = HERO_BY_ID[victim.definitionId]?.portrait;

    this.announcements.push({
      id: `ann-k-${Math.random().toString(36).slice(2, 8)}`,
      title: outcome.announcementTitle,
      subtitle: outcome.announcementSub,
      tone: killer?.team ?? 'GOLD',
      remaining: 3.6,
      killerPortrait,
      victimPortrait,
    });

    this.pushKillFeed({
      killerName: killer?.name ?? '防御塔/兵线',
      killerPortrait,
      victimName: victim.name,
      victimPortrait,
      team: killer?.team ?? (victim.team === 'ORDER' ? 'ABYSS' : 'ORDER'),
      label: outcome.streakCount >= 2 ? outcome.announcementTitle : '击败',
    });

    this.audioQueue.push({ type: 'KILL', streakCount: outcome.streakCount });
  }

  private handleTowerDestroyed(tower: TowerEntity, killer: HeroRuntimeState | null): void {
    for (const h of this.heroes) {
      if (h.team !== tower.team) {
        grantXpAndGold(h, 110, 160, this.drakeStacksByTeam[h.team]);
      }
    }
    const teamLabel = tower.team === 'ORDER' ? '破晓圣堂' : '深渊契约';
    this.vfxQueue.push({
      type: 'TOWER_EXPLODE',
      x: tower.x,
      z: tower.z,
      radius: 7.5,
      color: tower.team === 'ORDER' ? 0x38bdf8 : 0xf97316,
    });
    this.audioQueue.push({ type: 'TOWER_DESTROY' });
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.06);
    const killerPortrait = killer ? HERO_BY_ID[killer.definitionId]?.portrait : undefined;
    const attackTeam: Team = tower.team === 'ORDER' ? 'ABYSS' : 'ORDER';
    this.announcements.push({
      id: `ann-t-${Math.random().toString(36).slice(2, 8)}`,
      title: `${tower.name} 已被摧毁!`,
      subtitle: killer ? `${killer.name} 带队攻破 ${teamLabel} 防线` : `${teamLabel} 防御塔沦陷`,
      tone: attackTeam,
      remaining: 4.0,
      killerPortrait,
    });
    this.pushKillFeed({
      killerName: killer?.name ?? (attackTeam === 'ORDER' ? '破晓军团' : '深渊军团'),
      killerPortrait,
      victimName: tower.name,
      team: attackTeam,
      label: '摧毁',
    });
    this.screenShakeTrauma = Math.min(1, this.screenShakeTrauma + 0.72);
  }

  private cleanupTransientEntities(dt: number): void {
    this.minions = this.minions.filter((m) => m.alive);
    this.projectiles = this.projectiles.filter((p) => p.alive);
    this.hazards = this.hazards.filter((h) => h.remaining > 0);
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].remaining -= dt;
      if (this.pings[i].remaining <= 0) this.pings.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      this.floatingTexts[i].age += dt;
      if (this.floatingTexts[i].age >= this.floatingTexts[i].duration) this.floatingTexts.splice(i, 1);
    }
    for (let i = this.announcements.length - 1; i >= 0; i--) {
      this.announcements[i].remaining -= dt;
      if (this.announcements[i].remaining <= 0) this.announcements.splice(i, 1);
    }
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].remaining -= dt;
      if (this.killFeed[i].remaining <= 0) this.killFeed.splice(i, 1);
    }
  }

  public cheatLevelUp(levels = 1): void {
    const p = this.getPlayerHero();
    for (let i = 0; i < levels; i++) {
      if (p.level >= LEVEL_XP_THRESHOLDS.length) break;
      const needed = Math.max(10, LEVEL_XP_THRESHOLDS[p.level] - p.xp);
      grantXpAndGold(p, needed, 0, this.drakeStacksByTeam[p.team]);
    }
    this.vfxQueue.push({ type: 'LEVEL_UP', x: p.x, z: p.z, radius: 2.8, color: 0xfacc15 });
    this.audioQueue.push({ type: 'LEVEL_UP' });
  }

  public cheatAddGold(amount = 5000): void {
    const p = this.getPlayerHero();
    p.gold += amount;
    this.audioQueue.push({ type: 'GOLD' });
  }

  public cheatSpawnDummy(): void {
    const p = this.getPlayerHero();
    const def = HERO_BY_ID['valen']!;
    const rawX = p.x + Math.sin(p.facing) * 6;
    const rawZ = p.z + Math.cos(p.facing) * 6;
    const safe = resolveObstacleCollisions(rawX, rawZ, 0.95);
    this.heroes.push({
      ...this.createHeroFromSlot(
        {
          slotIndex: 90 + this.dummyCounter,
          team: 'ABYSS',
          lane: 'MID',
          heroId: 'valen',
          battleSpell: 'HEAL',
          isPlayer: false,
          displayName: `木桩假人 #${this.dummyCounter++}`,
        },
        this.mode
      ),
      id: `dummy-${this.dummyCounter}`,
      isDummy: true,
      buffs: [],
      x: safe.x,
      z: safe.z,
      hp: 8000,
      stats: { ...def.baseStats, maxHp: 8000, hpRegen: 220 },
    });
  }

  public pickPlayerEvolution(optionIndex: 0 | 1): boolean {
    const p = this.getPlayerHero();
    const chosen = selectEvolution(p, optionIndex, this.drakeStacksByTeam[p.team]);
    if (chosen) {
      this.announcements.push({
        id: `ann-evo-${Math.random().toString(36).slice(2, 8)}`,
        title: `奥术觉醒 · ${chosen.name}`,
        subtitle: chosen.description,
        tone: 'GOLD',
        remaining: 3.5,
      });
      this.vfxQueue.push({ type: 'LEVEL_UP', x: p.x, z: p.z, radius: 3.2, color: 0x38bdf8 });
      this.audioQueue.push({ type: 'EVOLVE' });
      return true;
    }
    return false;
  }

  public finishMatch(winner: Team): void {
    if (this.finished) return;
    this.finished = true;
    this.winner = winner;
    this.audioQueue.push({ type: 'VICTORY' });
  }

  public buildMatchSummary(): MatchSummary {
    return buildMatchSummaryData(this.heroes, this.winner, this.matchTime, this.mode);
  }
}
