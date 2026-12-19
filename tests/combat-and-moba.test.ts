import { describe, expect, it } from 'vitest';
import { HEROES } from '../src/data/heroes';
import { MAP_OBSTACLES, SHADOW_BUSHES, TELEPORT_GATES } from '../src/data/mapConfig';
import {
  applyDamageToHero,
  computeMitigatedDamage,
  getEffectiveMoveSpeed,
  grantShield,
  grantXpAndGold,
} from '../src/engine/CombatSystem';
import { updateRiverSanctums } from '../src/engine/JungleAndSanctumSystem';
import { resolveDashOrFlashDestination, resolveObstacleCollisions } from '../src/engine/MapCollisionSystem';
import { triggerInteractivePlant, updateMapInteractions } from '../src/engine/MapInteractionsSystem';
import { MatchEngine } from '../src/engine/MatchEngine';
import {
  buyItem,
  getEffectiveItemCost,
  getQuickBuyRecommendations,
  selectEvolution,
} from '../src/engine/ShopAndEvolutionSystem';
import { buildBalancedTeam, updateAIHero } from '../src/engine/TacticalAISystem';
import {
  applyDamageToTower,
  isTowerVulnerable,
  notifyHeroDamagedInTowerRange,
  resolveMinionDeath,
  spawnMinionWave,
  updateTowers,
} from '../src/engine/TowerAndMinionSystem';
import { updateVision } from '../src/engine/VisionSystem';
import { animateHeroRig, createHeroMesh } from '../src/render/HeroMeshFactory';
import {
  createBeamGradientTexture,
  createEnvironmentTexture,
  createSoftGlowTexture,
} from '../src/render/ProceduralTextures';

describe('Combat, Armor Mitigation, Shields & Hero Passives', () => {
  it('computes armor/MR mitigation, 45% armor penetration, and shield absorption priority', () => {
    const dmgNoPen = computeMitigatedDamage(1000, 'PHYSICAL', 600, 0);
    expect(dmgNoPen).toBeCloseTo(500, 2);

    const dmgWith45Pen = computeMitigatedDamage(1000, 'PHYSICAL', 600, 0, undefined, 0.45);
    expect(dmgWith45Pen).toBeCloseTo(645.16, 1);

    const trueDmg = computeMitigatedDamage(400, 'TRUE', 1200, 1200);
    expect(trueDmg).toBe(400);

    const slots = buildBalancedTeam('valen', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const hero = engine.getPlayerHero();
    const startHp = hero.hp;
    grantShield(hero, 300, 5, engine.matchTime);
    const res = applyDamageToHero(hero, 200, 'TRUE', engine.matchTime, null);
    expect(res.shieldAbsorbed).toBe(200);
    expect(res.hpLost).toBe(0);
    expect(hero.hp).toBe(startHp);
    expect(hero.shield).toBe(100);
  });

  it('triggers Kaelen 3-hit Silver Bolts % MaxHP true damage', () => {
    const slots = buildBalancedTeam('kaelen', 'HASTE', 'ORDER');
    const engine = new MatchEngine(slots, 'PRACTICE');
    const kaelen = engine.getPlayerHero();
    kaelen.x = 0;
    kaelen.z = 0;
    engine.cheatSpawnDummy();
    const target = engine.heroes.find((h) => h.isDummy)!;
    target.x = 4;
    target.z = 0;
    target.stats.armor = 5000;
    target.stats.hpRegen = 0;

    const hpBefore = target.hp;
    for (let i = 0; i < 3; i++) {
      kaelen.attackCooldown = 0;
      engine.performBasicAttack(kaelen, 'HERO', target.id);
      for (let s = 0; s < 10; s++) engine.step(0.05);
    }

    const expectedTruePortion = Math.round(target.stats.maxHp * 0.07);
    expect(hpBefore - target.hp).toBeGreaterThanOrEqual(expectedTruePortion);
  });

  it('executes Lingxiao 3-stage Q dash combo, Valen R parabolic leap/knockup, and Seraphina Gravity pull', () => {
    const slots = buildBalancedTeam('lingxiao', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'PRACTICE');
    const lx = engine.getPlayerHero();
    lx.x = 0;
    lx.z = 0;
    engine.cheatSpawnDummy();
    const dummy = engine.heroes.find((h) => h.isDummy)!;
    dummy.x = 3;
    dummy.z = 0;

    // Stage 1 -> 2 -> 3 knockup
    expect(engine.castHeroSkill(lx, 0, 5, 0)).toBe(true);
    expect(lx.comboSkill0Stage).toBe(1);
    expect(lx.dash).not.toBeNull();
    for (let i = 0; i < 10; i++) engine.step(0.05);

    expect(engine.castHeroSkill(lx, 0, 5, 0)).toBe(true);
    expect(lx.comboSkill0Stage).toBe(2);
    for (let i = 0; i < 10; i++) engine.step(0.05);

    expect(engine.castHeroSkill(lx, 0, 3, 0)).toBe(true);
    expect(lx.comboSkill0Stage).toBe(0);
    for (let i = 0; i < 5; i++) engine.step(0.05);
    expect(dummy.airborneY).toBeGreaterThan(0);

    // Valen R parabolic leap
    const valSlots = buildBalancedTeam('valen', 'FLASH', 'ORDER');
    const valEng = new MatchEngine(valSlots, 'PRACTICE');
    const valen = valEng.getPlayerHero();
    valen.x = 0;
    valen.z = 0;
    valEng.castHeroSkill(valen, 2, 6, 0);
    expect(valen.dash?.leapPeakY).toBeGreaterThan(3);
    for (let i = 0; i < 4; i++) valEng.step(0.05);
    expect(valen.airborneY).toBeGreaterThan(2);

    // Seraphina W gravity pull
    const seraSlots = buildBalancedTeam('seraphina', 'FLASH', 'ORDER');
    const seraEng = new MatchEngine(seraSlots, 'PRACTICE');
    const sera = seraEng.getPlayerHero();
    sera.x = 0;
    sera.z = 0;
    const abyssEnemy = seraEng.heroes.find((h) => h.team === 'ABYSS')!;
    abyssEnemy.x = 7;
    abyssEnemy.z = 0;
    const distBefore = Math.abs(abyssEnemy.x - 4);
    seraEng.castHeroSkill(sera, 1, 4, 0);
    for (let i = 0; i < 5; i++) seraEng.step(0.05);
    expect(Math.abs(abyssEnemy.x - 4)).toBeLessThan(distBefore);
  });
});

describe('3-Tier Towers, Gold Platings, Aggro & Minion Last-Hit Economy', () => {
  it('enforces 3-tier tower progression, Gold Plating +120g rewards, backdoor shield, and hero aggro', () => {
    const slots = buildBalancedTeam('valen', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();
    const enemyOuterMid = engine.towers.find((t) => t.id === 'abyss-mid-outer')!;
    const enemyInnerMid = engine.towers.find((t) => t.id === 'abyss-mid-inner')!;
    const enemyHgMid = engine.towers.find((t) => t.id === 'abyss-mid-hg')!;
    const enemyHero = engine.heroes.find((h) => h.team === 'ABYSS')!;

    expect(isTowerVulnerable(enemyOuterMid, engine.towers)).toBe(true);
    expect(isTowerVulnerable(enemyInnerMid, engine.towers)).toBe(false);
    expect(isTowerVulnerable(enemyHgMid, engine.towers)).toBe(false);
    expect(enemyOuterMid.platings).toBe(4);

    player.x = enemyOuterMid.x - 3;
    player.z = enemyOuterMid.z + 3;
    enemyHero.x = enemyOuterMid.x + 1;
    enemyHero.z = enemyOuterMid.z - 1;

    // Backdoor shield active without minions -> 65% reduction
    const backdoorHit = applyDamageToTower(enemyOuterMid, 1000, player, engine.minions, engine.towers);
    expect(enemyOuterMid.backdoorShieldActive).toBe(true);
    expect(backdoorHit.actualDamage).toBe(350);

    // Spawn allied minion inside tower range -> full damage + breaks gold plating for +120g
    spawnMinionWave(1, engine.minions);
    const alliedMidMinion = engine.minions.find((m) => m.team === 'ORDER' && m.lane === 'MID')!;
    alliedMidMinion.x = enemyOuterMid.x - 4;
    alliedMidMinion.z = enemyOuterMid.z + 4;

    updateTowers(0.1, engine.towers, engine.minions, engine.heroes, engine.projectiles, engine.matchTime);
    expect(enemyOuterMid.currentTargetId).toBe(alliedMidMinion.id);

    const goldBeforePlate = player.gold;
    const plateHit = applyDamageToTower(enemyOuterMid, 1200, player, engine.minions, engine.towers);
    expect(enemyOuterMid.backdoorShieldActive).toBe(false);
    expect(plateHit.actualDamage).toBe(1200);
    expect(plateHit.platesBroken).toBe(1);
    expect(player.gold - goldBeforePlate).toBe(120);

    // Damaging enemy hero under tower triggers aggro switch & ramping damage
    notifyHeroDamagedInTowerRange(enemyHero, player, engine.towers);
    expect(enemyOuterMid.currentTargetId).toBe(player.id);
    expect(enemyOuterMid.alertHeroAggro).toBe(true);

    enemyOuterMid.attackCooldown = 0;
    updateTowers(0.05, engine.towers, engine.minions, engine.heroes, engine.projectiles, engine.matchTime);
    const shot1 = engine.projectiles[engine.projectiles.length - 1];
    enemyOuterMid.attackCooldown = 0;
    updateTowers(0.05, engine.towers, engine.minions, engine.heroes, engine.projectiles, engine.matchTime);
    const shot2 = engine.projectiles[engine.projectiles.length - 1];
    expect(shot2.damage).toBe(Math.round(shot1.damage * 1.35));
  });

  it('awards +40% bonus gold on minion last-hit compared to base value', () => {
    const slots = buildBalancedTeam('seraphina', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();
    const ally = engine.heroes.find((h) => h.team === 'ORDER' && !h.isPlayer)!;
    spawnMinionWave(1, engine.minions);
    const enemyMinion = engine.minions.find((m) => m.team === 'ABYSS' && m.lane === 'MID')!;
    player.x = enemyMinion.x;
    player.z = enemyMinion.z;
    ally.x = enemyMinion.x + 2;
    ally.z = enemyMinion.z;

    const playerGoldBefore = player.gold;
    const allyGoldBefore = ally.gold;
    enemyMinion.alive = false;
    resolveMinionDeath(enemyMinion, player, engine.heroes, engine.drakeStacksByTeam);

    expect(player.gold - playerGoldBefore).toBe(Math.round(enemyMinion.goldValue * 1.4));
    expect(ally.gold - allyGoldBefore).toBe(Math.round(enemyMinion.goldValue * 0.45));
  });
});

describe('Equipment Shop Deduction & Lv.4 / Lv.8 Skill Evolutions (6 Heroes)', () => {
  it('deducts owned sub-component cost cleanly and respects 6-slot inventory limit', () => {
    const slots = buildBalancedTeam('valen', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();
    player.gold = 5000;

    const compRes = buyItem(player, 'swift-boots');
    expect(compRes.success).toBe(true);
    expect(player.gold).toBe(4750);

    const upgradeRes = buyItem(player, 'sanctum-sabatons');
    expect(upgradeRes.success).toBe(true);
    expect(upgradeRes.netCost).toBe(470);
    expect(player.items).toEqual(['sanctum-sabatons']);
    expect(player.gold).toBe(4280);

    const recs = getQuickBuyRecommendations(player);
    expect(recs.length).toBeGreaterThan(0);

    player.gold = 20000;
    buyItem(player, 'dawnbreaker-greatsword');
    buyItem(player, 'immortal-aegis');
    buyItem(player, 'executioner-fang');
    buyItem(player, 'phoenix-resurrection');
    buyItem(player, 'crimson-reaver');
    expect(player.items.length).toBe(6);

    const overflow = buyItem(player, 'iron-blade');
    expect(overflow.success).toBe(false);
    void getEffectiveItemCost;
  });

  it('unlocks Lv.4 and Lv.8 Arcane Skill Evolutions across all 6 heroes without duplicate selection', () => {
    expect(HEROES).toHaveLength(6);
    for (const def of HEROES) {
      const slots = buildBalancedTeam(def.id, 'FLASH', 'ORDER');
      const engine = new MatchEngine(slots, 'STANDARD');
      const hero = engine.getPlayerHero();

      expect(hero.pendingEvolutionTier).toBeNull();
      grantXpAndGold(hero, 1500, 0);
      expect(hero.level).toBeGreaterThanOrEqual(4);
      expect(hero.pendingEvolutionTier).toBe(1);

      const t1 = selectEvolution(hero, 0);
      expect(t1?.id).toBe(def.evolutions[0][0].id);
      expect(hero.pendingEvolutionTier).toBeNull();
      expect(selectEvolution(hero, 1)).toBeNull();

      grantXpAndGold(hero, 3000, 0);
      expect(hero.level).toBeGreaterThanOrEqual(8);
      expect(hero.pendingEvolutionTier).toBe(2);

      const t2 = selectEvolution(hero, 1);
      expect(t2?.id).toBe(def.evolutions[1][1].id);
      expect(hero.chosenEvolutions[0]?.id).toBe(def.evolutions[0][0].id);
      expect(hero.chosenEvolutions[1]?.id).toBe(def.evolutions[1][1].id);
    }
  });
});

describe('220x220 Map Obstacles, Interactive Relics/Plants/Gates, AI & Vision', () => {
  it('blocks walking through fortress walls and supports Flash vaulting over vaultable cliffs', () => {
    const wall = MAP_OBSTACLES.find((o) => o.id === 'wall-ord-top-mid')!;
    const pushed = resolveObstacleCollisions(wall.x, wall.z, 0.95);
    // Hero must be pushed outside wall depth
    expect(Math.abs(pushed.z - wall.z)).toBeGreaterThanOrEqual((wall.halfD ?? 1.6) + 0.9);

    // Flash aiming into the middle of a vaultable wall hops cleanly to the far side
    const vaulted = resolveDashOrFlashDestination(wall.x, wall.z + 4, wall.x, wall.z, 0.95);
    expect(vaulted.vaultedWall).toBe(true);
    expect(vaulted.z).toBeLessThan(wall.z);
  });

  it('activates Healing Relics, Blast Cones, Scryer Blooms, Teleport Gates, and Healing Flask', () => {
    const slots = buildBalancedTeam('lingxiao', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();

    // Healing Relic
    const relic = engine.healingRelics[0];
    player.hp = player.stats.maxHp * 0.5;
    player.x = relic.x;
    player.z = relic.z;
    updateMapInteractions(0.1, engine.healingRelics, engine.interactivePlants, engine.heroes, engine.floatingTexts, 10);
    expect(relic.active).toBe(false);
    expect(player.hp).toBeGreaterThan(player.stats.maxHp * 0.5);

    // Blast Cone airborne launch
    const cone = engine.interactivePlants.find((p) => p.kind === 'BLAST_CONE')!;
    player.x = cone.x + 2;
    player.z = cone.z;
    expect(triggerInteractivePlant(cone, player, engine.heroes, engine.announcements, engine.floatingTexts, 10)).toBe(true);
    expect(cone.alive).toBe(false);
    expect(player.airborneVelY).toBeGreaterThan(8);

    // Teleport Gate warp
    player.dash = null;
    player.x = TELEPORT_GATES[0].x;
    player.z = TELEPORT_GATES[0].z;
    expect(engine.tryUseTeleportGate(player)).toBe(true);
    expect(player.x).toBe(TELEPORT_GATES[0].destX);
    expect(player.z).toBe(TELEPORT_GATES[0].destZ);

    // Healing Flask
    expect(engine.useHealingFlask(player)).toBe(true);
    expect(player.buffs.some((b) => b.id === 'FLASK_REGEN')).toBe(true);
  });

  it('auto-fills balanced 5v5 lane compositions and handles AI, River Sanctums, and Shadow Veil bushes', () => {
    const slots = buildBalancedTeam('seraphina', 'FLASH', 'ORDER');
    expect(slots).toHaveLength(10);
    const orderSlots = slots.filter((s) => s.team === 'ORDER');
    const abyssSlots = slots.filter((s) => s.team === 'ABYSS');
    expect(new Set(orderSlots.map((s) => s.heroId)).size).toBe(5);
    expect(new Set(abyssSlots.map((s) => s.heroId)).size).toBe(5);

    const engine = new MatchEngine(slots, 'STANDARD');
    const alliedAI = engine.heroes.find((h) => h.team === 'ORDER' && !h.isPlayer)!;

    engine.emitPing('ORDER', 'Player', 'BOSS', -34, -34);
    expect(alliedAI.aiState).toBe('OBJECTIVE');

    alliedAI.hp = alliedAI.stats.maxHp * 0.15;
    updateAIHero(
      0.1,
      alliedAI,
      engine.heroes,
      engine.minions,
      engine.towers,
      engine.monsters,
      engine.sanctums,
      engine.matchTime,
      0,
      {
        moveHeroToward: () => undefined,
        basicAttackTarget: () => undefined,
        castSkill: () => undefined,
        castBattleSpell: () => undefined,
        startRecall: () => undefined,
      }
    );
    expect(alliedAI.aiState).toBe('RETREAT');

    const player = engine.getPlayerHero();
    const enemy = engine.heroes.find((h) => h.team === 'ABYSS')!;
    const northSanctum = engine.sanctums[0];

    player.x = northSanctum.x;
    player.z = northSanctum.z;
    updateRiverSanctums(2.6, engine.sanctums, engine.heroes, engine.announcements);
    expect(northSanctum.owner).toBe('ORDER');

    const bush = SHADOW_BUSHES[6]; // top-corner bush far from towers/sanctum
    player.x = bush.x;
    player.z = bush.z;
    player.lastAttackedOrCastTime = -10;
    enemy.x = bush.x + 8.5;
    enemy.z = bush.z;

    updateVision(engine.heroes, engine.minions, engine.towers, engine.sanctums, 10);
    expect(player.inBushId).toBe(bush.id);
    expect(player.visibleToEnemy).toBe(false);

    player.lastAttackedOrCastTime = 9.5;
    updateVision(engine.heroes, engine.minions, engine.towers, engine.sanctums, 10);
    expect(player.visibleToEnemy).toBe(true);
  });

  it('animates 14-joint rigs smoothly without NaN across all 6 heroes and buffers skills mid-dash', () => {
    for (const def of HEROES) {
      const slots = buildBalancedTeam(def.id, 'FLASH', 'ORDER');
      const engine = new MatchEngine(slots, 'PRACTICE');
      const hero = engine.getPlayerHero();
      const rig = createHeroMesh(def.id, hero.team, true);

      expect(rig.leftKneePivot).toBeDefined();
      expect(rig.rightKneePivot).toBeDefined();
      expect(rig.leftElbowPivot).toBeDefined();
      expect(rig.rightElbowPivot).toBeDefined();
      expect(rig.weaponPivot).toBeDefined();
      expect(rig.capeTailPivot).toBeDefined();

      // Idle -> Run -> Turn momentum & knee/cape articulation
      hero.x = 0;
      hero.z = 0;
      animateHeroRig(rig, hero, 0.016, 0.5);
      expect(rig.moveBlend).toBeCloseTo(0, 3);

      hero.facing = Math.PI * 0.65;
      engine.moveHeroByVector(hero, 1, 0, 0.05);
      expect(Math.hypot(hero.vx, hero.vz)).toBeGreaterThan(2);
      for (let i = 0; i < 6; i++) {
        engine.moveHeroByVector(hero, 1, 0, 0.03);
        animateHeroRig(rig, hero, 0.03, 0.5 + i * 0.03);
      }
      expect(rig.moveBlend).toBeGreaterThan(0.5);

      // 3-hit combo cycling + Airborne landing squash
      for (let hit = 0; hit < 3; hit++) {
        hero.animState = 'ATTACK';
        hero.animTimer = 0.22;
        hero.basicAttackCounter = hit;
        animateHeroRig(rig, hero, 0.03, 1.0 + hit * 0.1);
      }
      hero.airborneY = 2.4;
      animateHeroRig(rig, hero, 0.03, 1.5);
      expect(rig.wasAirborne).toBe(true);
      hero.airborneY = 0;
      animateHeroRig(rig, hero, 0.03, 1.55);
      expect(rig.landingSquash).toBeGreaterThan(0);

      for (const val of Object.values(rig.pose)) {
        expect(Number.isFinite(val)).toBe(true);
      }
    }

    // Skill input buffer during Lingxiao Q dash auto-fires second cast when dash completes
    const lxSlots = buildBalancedTeam('lingxiao', 'FLASH', 'ORDER');
    const lxEng = new MatchEngine(lxSlots, 'PRACTICE');
    const lx = lxEng.getPlayerHero();
    lx.x = 0;
    lx.z = 0;
    expect(lxEng.castHeroSkill(lx, 0, 6, 0)).toBe(true);
    expect(lx.dash).not.toBeNull();
    // Press Q again while still mid-dash -> returns false now, buffers for completion
    expect(lxEng.castHeroSkill(lx, 0, 10, 0)).toBe(false);
    for (let i = 0; i < 12; i++) lxEng.step(0.05);
    expect(lx.comboSkill0Stage).toBe(2);
  });
});

describe('v3 Upgrades: Homeguard Pacing, Hit-Stop/Hit-Flash & Active 5v5 AI Clash', () => {
  it('grants Fountain Homeguard speed rush at start and cancels it when entering combat', () => {
    const slots = buildBalancedTeam('lingxiao', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();

    expect(player.buffs.some((b) => b.id === 'HOMEGUARD')).toBe(true);
    const boostedSpeed = getEffectiveMoveSpeed(player, engine.matchTime);
    expect(boostedSpeed).toBeGreaterThan(player.stats.moveSpeed * 1.5);

    // Move out of fountain and attack a dummy -> Homeguard cancels cleanly
    player.x = 0;
    player.z = 0;
    engine.cheatSpawnDummy();
    const dummy = engine.heroes.find((h) => h.isDummy)!;
    dummy.x = 2;
    dummy.z = 0;
    expect(engine.performBasicAttack(player, 'HERO', dummy.id)).toBe(true);
    expect(player.buffs.some((b) => b.id === 'HOMEGUARD')).toBe(false);
    expect(getEffectiveMoveSpeed(player, engine.matchTime)).toBeCloseTo(player.stats.moveSpeed, 2);
  });

  it('triggers hit-stop, hit-sparks, and true white hit-flash that cleanly restores base emissive', () => {
    const slots = buildBalancedTeam('valen', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'PRACTICE');
    const valen = engine.getPlayerHero();
    valen.x = 0;
    valen.z = 0;
    engine.cheatSpawnDummy();
    const dummy = engine.heroes.find((h) => h.isDummy)!;
    dummy.x = 2.2;
    dummy.z = 0;

    // 3rd basic attack triggers heavy hit-stop + spark VFX + HIT audio
    valen.basicAttackCounter = 2;
    expect(engine.performBasicAttack(valen, 'HERO', dummy.id)).toBe(true);
    expect(engine.hitStopTimer).toBeGreaterThan(0);
    expect(engine.audioQueue.some((a) => a.type === 'HIT')).toBe(true);
    expect(engine.vfxQueue.some((v) => v.type === 'HIT_SPARK' || v.type === 'CRIT_BURST')).toBe(true);
    expect(dummy.hitFlashTimer).toBeGreaterThan(0);

    // Verify true white emissive flash and exact restoration on HeroVisualAssembly
    const rig = createHeroMesh('valen', 'ABYSS', false);
    const baseHexes = rig.baseEmissive.map((e) => e.hex);
    animateHeroRig(rig, dummy, 0.016, 1.0);
    expect(rig.materials[0].emissive.getHex()).toBe(0xffffff);
    expect(rig.materials[0].emissiveIntensity).toBeGreaterThan(0.8);

    dummy.hitFlashTimer = 0;
    animateHeroRig(rig, dummy, 0.016, 1.2);
    rig.materials.forEach((m, idx) => {
      expect(m.emissive.getHex()).toBe(baseHexes[idx]);
    });
  });

  it('delivers fast early-game 5v5 clash with active AI combat within 28 seconds', () => {
    const slots = buildBalancedTeam('seraphina', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');

    // Simulate 28 seconds of real 5v5 match time (560 steps at 0.05s)
    for (let i = 0; i < 560; i++) {
      engine.step(0.05);
    }

    expect(engine.waveIndex).toBeGreaterThanOrEqual(2);
    const totalDamage = engine.heroes.reduce((sum, h) => sum + h.damageDealt, 0);
    expect(totalDamage).toBeGreaterThan(500);

    // Verify Mid AI heroes reached the river/mid clash zone promptly
    const abyssMid = engine.heroes.find((h) => h.team === 'ABYSS' && h.lane === 'MID')!;
    expect(Math.hypot(abyssMid.x, abyssMid.z)).toBeLessThan(36);
  });
});

describe('v4 Polish: Kill Feed, Directional Rig Marks & Procedural PBR Textures', () => {
  it('populates portrait-backed killFeed & announcements on hero kills and expires them cleanly', () => {
    const slots = buildBalancedTeam('lingxiao', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'STANDARD');
    const player = engine.getPlayerHero();
    const enemy = engine.heroes.find((h) => h.team === 'ABYSS')!;

    player.x = 0;
    player.z = 0;
    enemy.x = 2.0;
    enemy.z = 0;
    enemy.hp = 10;

    expect(engine.performBasicAttack(player, 'HERO', enemy.id)).toBe(true);
    expect(enemy.alive).toBe(false);
    expect(engine.killFeed.length).toBeGreaterThanOrEqual(1);

    const feedItem = engine.killFeed[engine.killFeed.length - 1];
    expect(feedItem.killerName).toBe(player.name);
    expect(feedItem.victimName).toBe(enemy.name);
    expect(feedItem.killerPortrait).toBeTruthy();
    expect(feedItem.victimPortrait).toBeTruthy();

    const ann = engine.announcements[engine.announcements.length - 1];
    expect(ann.killerPortrait).toBeTruthy();
    expect(ann.victimPortrait).toBeTruthy();

    // Advance 7 seconds -> killFeed entry expires automatically
    for (let i = 0; i < 140; i++) engine.step(0.05);
    expect(engine.killFeed.find((k) => k.id === feedItem.id)).toBeUndefined();
  });

  it('builds player facingPointer & 3 passiveMarkOrbs and guards procedural textures in Node', () => {
    expect(createSoftGlowTexture()).toBeNull();
    expect(createBeamGradientTexture()).toBeNull();
    expect(createEnvironmentTexture()).toBeNull();

    const playerRig = createHeroMesh('kaelen', 'ORDER', true);
    const enemyRig = createHeroMesh('valen', 'ABYSS', false);

    expect(playerRig.facingPointer).not.toBeNull();
    expect(enemyRig.facingPointer).toBeNull();
    expect(playerRig.passiveMarkOrbs).toHaveLength(3);
    expect(enemyRig.passiveMarkOrbs).toHaveLength(3);

    const slots = buildBalancedTeam('kaelen', 'FLASH', 'ORDER');
    const engine = new MatchEngine(slots, 'PRACTICE');
    const hero = engine.getPlayerHero();
    hero.facing = 1.25;
    animateHeroRig(playerRig, hero, 0.05, 0.5);
    expect(Number.isFinite(playerRig.facingPointer!.rotation.y)).toBe(true);
  });
});



