export type Team = 'ORDER' | 'ABYSS';
export type GameMode = 'STANDARD' | 'AWAKENING' | 'PRACTICE';
export type LaneId = 'TOP' | 'MID' | 'BOT' | 'JUNGLE';
export type HeroRole = 'WARRIOR' | 'ASSASSIN' | 'MAGE' | 'MARKSMAN' | 'SUPPORT';
export type BattleSpellId = 'FLASH' | 'HASTE' | 'SMITE' | 'HEAL';
export type ControlScheme = 'PC_MOBA' | 'WASD_ACTION' | 'TOUCH_JOYSTICK';
export type TargetingType = 'DIRECTION' | 'AREA' | 'SELF';
export type DamageType = 'PHYSICAL' | 'MAGIC' | 'TRUE';
export type PingType = 'ATTACK' | 'RETREAT' | 'GATHER' | 'BOSS';
export type AttackPriority = 'AUTO' | 'MINION' | 'TOWER';
export type HeroAnimState = 'IDLE' | 'RUN' | 'ATTACK' | 'SKILL_0' | 'SKILL_1' | 'SKILL_2' | 'HIT' | 'DEAD';

export interface Vec2 {
  x: number;
  z: number;
}

export interface CombatStats {
  maxHp: number;
  maxMp: number;
  attackDamage: number;
  abilityPower: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackSpeed: number;
  critChance: number;
  cooldownReduction: number;
  armorPenFlat: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  lifesteal: number;
  spellVamp: number;
  hpRegen: number;
  mpRegen: number;
}

export interface SkillDefinition {
  id: string;
  name: string;
  description: string;
  targeting: TargetingType;
  damageType: DamageType;
  baseDamage: number;
  adRatio: number;
  apRatio: number;
  cooldown: number;
  manaCost: number;
  range: number;
  radius: number;
  projectileSpeed?: number;
  stunDuration?: number;
  slowPercent?: number;
  slowDuration?: number;
  dashDistance?: number;
  shieldRatio?: number;
  healBase?: number;
  healApRatio?: number;
}

export interface SkillEvolutionModifiers {
  cooldownScale?: number;
  damageBonusRatio?: number;
  trueDamagePercent?: number;
  armorPenBonus?: number;
  allyShieldRatio?: number;
  resetOnTakedown?: boolean;
  stunDurationBonus?: number;
  secondaryBurstRatio?: number;
  slowZonePercent?: number;
  lifestealBonus?: number;
  moveSpeedBonus?: number;
  zoneHealDuration?: number;
  applyThreeRingPassive?: boolean;
  aoeRadiusScale?: number;
}

export interface SkillEvolutionOption {
  id: string;
  tier: 1 | 2;
  name: string;
  description: string;
  skillIndex: 0 | 1 | 2;
  modifiers: SkillEvolutionModifiers;
}

export interface HeroDefinition {
  id: string;
  name: string;
  title: string;
  role: HeroRole;
  roleLabel: string;
  recommendedLane: LaneId;
  portrait: string;
  primaryColor: number;
  accentColor: number;
  attackRange: number;
  isRanged: boolean;
  baseStats: CombatStats;
  growthStats: Partial<CombatStats>;
  passive: {
    name: string;
    description: string;
  };
  skills: [SkillDefinition, SkillDefinition, SkillDefinition];
  evolutions: [
    [SkillEvolutionOption, SkillEvolutionOption],
    [SkillEvolutionOption, SkillEvolutionOption]
  ];
  recommendedItems: string[];
}

export type ItemCategory = 'WEAPON' | 'ARCANE' | 'ARMOR' | 'BOOTS';

export interface ItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  tier: 1 | 2 | 3;
  cost: number;
  buildsFrom: string[];
  description: string;
  stats: Partial<CombatStats>;
  passiveTag?: 'CRIT_AMP' | 'EXECUTE_BURN' | 'REVIVE_WARD' | 'VOID_PIERCE' | 'THORN_MAIL' | 'SPELL_BLADE';
}

export interface BattleSpellDefinition {
  id: BattleSpellId;
  name: string;
  cooldown: number;
  description: string;
}

export type AIState = 'LANING' | 'JUNGLING' | 'GANKING' | 'OBJECTIVE' | 'TEAMFIGHT' | 'RETREAT';

export interface ActiveBuff {
  id:
    | 'RED_BUFF'
    | 'BLUE_BUFF'
    | 'DRAKE_BUFF'
    | 'SANCTUM_HASTE'
    | 'HOMEGUARD'
    | 'SHIELD_BUFF'
    | 'UNSTOPPABLE_ULT'
    | 'FLASK_REGEN';
  remaining: number;
  stacks?: number;
}

export interface CrowdControlState {
  stunUntil: number;
  rootUntil: number;
  slowUntil: number;
  slowFactor: number;
}

export interface HeroDashState {
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  duration: number;
  elapsed: number;
  spinRoll?: boolean;
  leapPeakY?: number;
  onArriveKind?: 'VALEN_Q' | 'VALEN_R' | 'MORGATH_Q' | 'KAELEN_W' | 'LINGXIAO_Q' | 'BLAST_CONE';
  radius: number;
  damage: number;
  damageType: DamageType;
  stunDuration: number;
  slowPercent: number;
  slowDuration: number;
  hitIds: Set<string>;
  extraArmorPen?: number;
  extraLifesteal?: number;
  trueDmgPercent?: number;
  allyShieldRatio?: number;
}

export interface HeroOmnislashState {
  cx: number;
  cz: number;
  strikesLeft: number;
  timer: number;
  radius: number;
  damagePerStrike: number;
  extraArmorPen: number;
}

export interface HeroRuntimeState {
  id: string;
  definitionId: string;
  name: string;
  team: Team;
  lane: LaneId;
  isPlayer: boolean;
  isDummy?: boolean;
  battleSpell: BattleSpellId;
  x: number;
  z: number;
  facing: number;
  vx: number;
  vz: number;
  radius: number;

  // 3D motion & animation state
  airborneY: number;
  airborneVelY: number;
  dash: HeroDashState | null;
  omnislash: HeroOmnislashState | null;
  comboSkill0Stage: 0 | 1 | 2;
  comboSkill0Window: number;
  animState: HeroAnimState;
  animTimer: number;
  hitFlashTimer: number;
  deathAnimTimer: number;
  isMoving: boolean;

  level: number;
  xp: number;
  gold: number;
  hp: number;
  mp: number;
  shield: number;
  shieldUntil: number;
  alive: boolean;
  respawnTimer: number;

  stats: CombatStats;
  skillCooldowns: [number, number, number];
  battleSpellCooldown: number;
  flaskCooldown: number;
  teleportCooldown: number;
  teleportChanneling: number;
  attackCooldown: number;
  basicAttackCounter: number;
  passiveStacks: Record<string, number>;

  items: string[];
  chosenEvolutions: [SkillEvolutionOption | null, SkillEvolutionOption | null];
  pendingEvolutionTier: 1 | 2 | null;

  buffs: ActiveBuff[];
  cc: CrowdControlState;
  untargetableUntil: number;
  recallChanneling: number;
  recallInterruptGrace: number;

  inBushId: string | null;
  lastAttackedOrCastTime: number;
  visibleToEnemy: boolean;

  kills: number;
  deaths: number;
  assists: number;
  creepScore: number;
  damageDealt: number;
  damageTaken: number;
  towerDamage: number;
  reviveCooldown: number;

  aiState: AIState;
  aiFocusLane: LaneId;
  aiPingResponseUntil: number;
  aiPingTarget: Vec2 | null;
  aiPingType: PingType | null;

  recentDamagers: Map<string, number>;
  recentHealers: Map<string, number>;
}

export type MinionType = 'MELEE' | 'RANGED' | 'SIEGE' | 'TITAN';

export interface MinionEntity {
  id: string;
  team: Team;
  lane: LaneId;
  type: MinionType;
  x: number;
  z: number;
  facing: number;
  radius: number;
  airborneY: number;
  airborneVelY: number;
  hp: number;
  maxHp: number;
  attackDamage: number;
  armor: number;
  moveSpeed: number;
  attackRange: number;
  attackCooldown: number;
  goldValue: number;
  xpValue: number;
  waypointIndex: number;
  alive: boolean;
  inBushId: string | null;
  lastAttackedTime: number;
  visibleToEnemy: boolean;
  targetId: string | null;
  hitFlashTimer?: number;
}

export interface TowerEntity {
  id: string;
  team: Team;
  lane: LaneId;
  tier: 'OUTER' | 'INNER' | 'HIGH_GROUND' | 'NEXUS';
  name: string;
  x: number;
  z: number;
  radius: number;
  hp: number;
  maxHp: number;
  platings: number;
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  alive: boolean;
  currentTargetId: string | null;
  consecutiveHeroShots: number;
  backdoorShieldActive: boolean;
  alertHeroAggro: boolean;
}

export type JungleCampKind =
  | 'WOLF'
  | 'GARGOYLE'
  | 'BOAR'
  | 'BLUE_BUFF'
  | 'RED_BUFF'
  | 'RIVER_SPIRIT'
  | 'ARCANE_LORD'
  | 'ABYSSAL_DRAKE';

export interface JungleMonsterEntity {
  id: string;
  kind: JungleCampKind;
  name: string;
  isBoss: boolean;
  isPassiveSpirit?: boolean;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  facing: number;
  radius: number;
  patrolPhase: number;
  hp: number;
  maxHp: number;
  attackDamage: number;
  armor: number;
  attackRange: number;
  attackCooldown: number;
  moveSpeed: number;
  goldValue: number;
  xpValue: number;
  alive: boolean;
  respawnTimer: number;
  leashResetting: boolean;
  aggroTargetId: string | null;
  hitFlashTimer?: number;
}

export interface RiverSanctumState {
  id: string;
  name: string;
  x: number;
  z: number;
  captureRadius: number;
  visionRadius: number;
  owner: Team | null;
  capturingTeam: Team | null;
  progress: number;
  activeRemaining: number;
  cooldownRemaining: number;
}

export interface HealingRelicState {
  id: string;
  x: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

export interface TeleportGateState {
  id: string;
  name: string;
  x: number;
  z: number;
  destX: number;
  destZ: number;
  radius: number;
}

export interface InteractivePlantState {
  id: string;
  kind: 'BLAST_CONE' | 'SCRYER_BLOOM';
  name: string;
  x: number;
  z: number;
  radius: number;
  alive: boolean;
  respawnTimer: number;
}

export interface MapObstacle {
  id: string;
  kind: 'BOX' | 'CIRCLE';
  x: number;
  z: number;
  halfW?: number;
  halfD?: number;
  rotationY?: number;
  radius?: number;
  height: number;
  vaultable: boolean;
  style: 'FORTRESS_WALL' | 'JUNGLE_CLIFF' | 'PIT_WALL';
}

export interface ProjectileEntity {
  id: string;
  ownerId: string;
  team: Team;
  kind: 'BASIC' | 'SKILL_LINE' | 'SKILL_ORB' | 'SKILL_DAGGER' | 'TOWER_LASER' | 'MINION_BOLT';
  x: number;
  z: number;
  vx: number;
  vz: number;
  targetId?: string;
  targetX?: number;
  targetZ?: number;
  speed: number;
  radius: number;
  maxRange: number;
  traveled: number;
  pierce: boolean;
  hitIds: Set<string>;
  damage: number;
  damageType: DamageType;
  armorPenPercent?: number;
  magicPenPercent?: number;
  stunDuration?: number;
  slowPercent?: number;
  slowDuration?: number;
  healAllyAmount?: number;
  color: number;
  skillIndex?: 0 | 1 | 2;
  alive: boolean;
}

export interface HazardZoneEntity {
  id: string;
  ownerId: string;
  team: Team;
  kind: 'SANCTUM_ZONE' | 'METEOR_DELAY' | 'FROST_RIFT' | 'GRAVITY_WELL' | 'ARROW_STORM' | 'ORACLE_HYMN' | 'SWORD_RAIN';
  x: number;
  z: number;
  dirX?: number;
  dirZ?: number;
  radius: number;
  remaining: number;
  tickInterval: number;
  tickTimer: number;
  vfxTimer?: number;
  damagePerTick: number;
  damageType: DamageType;
  trueDamagePercent?: number;
  armorPenPercent?: number;
  pullStrength?: number;
  slowPercent?: number;
  stunDuration?: number;
  allyShieldRatio?: number;
  allyHealPerTick?: number;
  applyThreeRing?: boolean;
  exploded?: boolean;
  hitOnceIds?: Set<string>;
}

export interface PingSignal {
  id: string;
  team: Team;
  senderName: string;
  type: PingType;
  x: number;
  z: number;
  remaining: number;
}

export interface FloatingTextEvent {
  id: string;
  x: number;
  z: number;
  text: string;
  kind: 'phys' | 'magic' | 'true' | 'crit' | 'heal' | 'gold';
  age: number;
  duration: number;
}

export interface AnnouncementEvent {
  id: string;
  title: string;
  subtitle: string;
  tone: 'GOLD' | 'ORDER' | 'ABYSS';
  remaining: number;
  killerPortrait?: string;
  victimPortrait?: string;
}

export interface KillFeedEvent {
  id: string;
  killerName: string;
  killerPortrait?: string;
  victimName: string;
  victimPortrait?: string;
  team: Team;
  label: string;
  remaining: number;
}

export interface MatchSummary {
  winner: Team;
  duration: number;
  mode: GameMode;
  orderKills: number;
  abyssKills: number;
  orderGold: number;
  abyssGold: number;
  mvpHeroId: string;
  players: Array<{
    id: string;
    name: string;
    definitionId: string;
    portrait: string;
    team: Team;
    lane: LaneId;
    isPlayer: boolean;
    level: number;
    kills: number;
    deaths: number;
    assists: number;
    gold: number;
    creepScore: number;
    damageDealt: number;
    damageTaken: number;
    towerDamage: number;
    items: string[];
    evolutions: string[];
    mvpScore: number;
    badges: string[];
  }>;
}

export interface DraftSlot {
  slotIndex: number;
  team: Team;
  lane: LaneId;
  heroId: string;
  battleSpell: BattleSpellId;
  isPlayer: boolean;
  displayName: string;
}
