import { getCachedAssetUrl } from '../data/assetCache';
import { HERO_BY_ID } from '../data/heroes';
import { ITEM_BY_ID, ITEMS } from '../data/items';
import {
  BATTLE_SPELLS,
  LANE_WAYPOINTS,
  MAP_SIZE,
  SHADOW_BUSHES,
  TELEPORT_GATES,
} from '../data/mapConfig';
import { getEffectiveMoveSpeed } from '../engine/CombatSystem';
import { findNearbyTeleportGate } from '../engine/MapInteractionsSystem';
import type { MatchEngine } from '../engine/MatchEngine';
import {
  buyItem,
  canBuyItem,
  getAvailableEvolutionOptions,
  getEffectiveSkillCooldown,
  getQuickBuyRecommendations,
  sellItem,
} from '../engine/ShopAndEvolutionSystem';
import type { DualInputController } from '../input/DualInputController';
import type { WorldRenderer } from '../render/WorldRenderer';
import type { ControlScheme, ItemCategory, PingType } from '../types/game';
import { getItemSvg, getSkillSvg, getSpellSvg, getUtilitySvg } from './SkillIcons';

export interface BattleHUDCallbacks {
  onExitMatch: () => void;
  onToggleMute: () => boolean;
  onChangeControlScheme: (scheme: ControlScheme) => void;
  onUnlockAudio: () => void;
}

export class BattleHUD {
  private readonly root: HTMLElement;
  private readonly engine: MatchEngine;
  private readonly world: WorldRenderer;
  private readonly input: DualInputController;
  private readonly callbacks: BattleHUDCallbacks;

  private shopOpen = false;
  private scoreboardOpen = false;
  private activeShopCat: 'ALL' | ItemCategory = 'ALL';
  private muted: boolean;

  private minimapCtx: CanvasRenderingContext2D | null = null;
  private minimapCanvas!: HTMLCanvasElement;
  private orderKillsEl!: HTMLElement;
  private abyssKillsEl!: HTMLElement;
  private orderGoldEl!: HTMLElement;
  private abyssGoldEl!: HTMLElement;
  private matchClockEl!: HTMLElement;
  private playerKdaEl!: HTMLElement;
  private playerStatsEl!: HTMLElement;
  private killFeedEl!: HTMLElement;
  private goldEl!: HTMLElement;
  private quickBuyBtns: [HTMLButtonElement, HTMLButtonElement] = [null!, null!];
  private evolutionPanel!: HTMLElement;
  private evoTierLabel!: HTMLElement;
  private evoOptBtns: [HTMLButtonElement, HTMLButtonElement] = [null!, null!];
  private announcementEl!: HTMLElement;
  private announcementPortraitsEl!: HTMLElement;
  private announcementTitleEl!: HTMLElement;
  private announcementSubEl!: HTMLElement;
  private respawnBannerEl!: HTMLElement;
  private hpTrailEl!: HTMLElement;
  private hpFillEl!: HTMLElement;
  private hpTextEl!: HTMLElement;
  private mpFillEl!: HTMLElement;
  private mpTextEl!: HTMLElement;
  private levelBadgeEl!: HTMLElement;
  private itemSlotEls: HTMLElement[] = [];
  private skillBtns: [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement] = [null!, null!, null!];
  private skillCdEls: [HTMLElement, HTMLElement, HTMLElement] = [null!, null!, null!];
  private skillKeyEls: [HTMLElement, HTMLElement, HTMLElement] = [null!, null!, null!];
  private skillComboPipEl: HTMLElement | null = null;
  private skillTooltipEl!: HTMLElement;
  private spellCdEl!: HTMLElement;
  private flaskCdEl!: HTMLElement;
  private recallBtnEl!: HTMLButtonElement;
  private teleportBtnEl!: HTMLButtonElement;
  private shopModalEl!: HTMLElement;
  private shopGridEl!: HTMLElement;
  private shopOwnedEl!: HTMLElement;
  private scoreboardModalEl!: HTMLElement;
  private scoreboardBodyEl!: HTMLElement;
  private controlBtnEl!: HTMLButtonElement;
  private muteBtnEl!: HTMLButtonElement;
  private noCdBtnEl: HTMLButtonElement | null = null;
  private damageVignetteEl!: HTMLElement;
  private homeguardPillEl!: HTMLElement;
  private passivePillEl!: HTMLElement;
  private recallBarEl!: HTMLElement;
  private recallBarFillEl!: HTMLElement;
  private recallBarTextEl!: HTMLElement;
  private onboardingEl: HTMLElement | null = null;
  private onboardMoveEl: HTMLElement | null = null;
  private onboardAtkEl: HTMLElement | null = null;
  private onboardSkillEl: HTMLElement | null = null;
  private onboardShopEl: HTMLElement | null = null;

  private lastQuickBuySig = '';
  private lastEvoSig = '';
  private lastItemsSig = '';
  private lastKillFeedSig = '';
  private lastAnnSig = '';
  private lastKdaSig = '';
  private lastStatsSig = '';
  private lastPassiveSig = '';
  private lastScoreboardRefresh = -1;
  private lastSkillCds: [number, number, number] = [0, 0, 0];
  private lastComboStage = 0;
  private onboardingDismissed = false;
  private didMove = false;
  private didAttack = false;
  private didSkill = false;
  private didShop = false;

  constructor(
    root: HTMLElement,
    engine: MatchEngine,
    world: WorldRenderer,
    input: DualInputController,
    muted: boolean,
    callbacks: BattleHUDCallbacks
  ) {
    this.root = root;
    this.engine = engine;
    this.world = world;
    this.input = input;
    this.muted = muted;
    this.callbacks = callbacks;

    this.buildStaticDOM();
    this.bindEvents();
  }

  private buildStaticDOM(): void {
    const player = this.engine.getPlayerHero();
    const def = HERO_BY_ID[player.definitionId]!;
    const spell = BATTLE_SPELLS[player.battleSpell];
    const isPractice = this.engine.mode === 'PRACTICE';

    this.root.innerHTML = `
      <div id="world-overlay-layer"></div>
      <div id="damage-vignette" class="damage-vignette"></div>
      <div class="battle-hud">
        <!-- Top Left: Minimap + Ping Buttons -->
        <div class="hud-top-left hud-interactive">
          <div class="minimap-frame">
            <canvas id="minimap-canvas" width="184" height="184"></canvas>
          </div>
          <div class="ping-column">
            <button id="btn-ping-attack" class="ping-btn" title="信号：进攻" style="color: var(--jade-vital);">攻</button>
            <button id="btn-ping-retreat" class="ping-btn" title="信号：撤退" style="color: var(--abyss-crimson);">撤</button>
            <button id="btn-ping-gather" class="ping-btn" title="信号：集合" style="color: var(--order-sapphire);">集</button>
            <button id="btn-ping-boss" class="ping-btn" title="信号：首领" style="color: var(--gold-bright);">龙</button>
          </div>
        </div>

        <!-- Top Center: Scoreboard & Clock -->
        <div class="hud-top-center sanctum-panel hud-interactive">
          <div class="score-side">
            <span class="score-sub" id="hud-order-gold">0g</span>
            <span class="score-kills--order" id="hud-order-kills">0</span>
          </div>
          <div class="match-clock" id="hud-match-clock">00:00</div>
          <div class="score-side">
            <span class="score-kills--abyss" id="hud-abyss-kills">0</span>
            <span class="score-sub" id="hud-abyss-gold">0g</span>
          </div>
        </div>

        <!-- Top Right: Live KDA/CS + Controls / Scoreboard / Mute / Exit -->
        <div class="hud-top-right hud-interactive">
          <div id="hud-player-kda" class="hud-kda-pill" title="我的击杀 / 阵亡 / 助攻 · 补兵">0/0/0 · 补兵 0</div>
          <button id="btn-switch-controls" class="hud-mini-btn" type="button">键位切换</button>
          <button id="btn-toggle-scoreboard" class="hud-mini-btn" type="button">战绩 (Tab)</button>
          <button id="btn-toggle-mute" class="hud-mini-btn" type="button">${this.muted ? '静音' : '音效'}</button>
          <button id="btn-exit-match" class="hud-mini-btn" type="button">退出</button>
        </div>

        <!-- Live Kill & Objective Feed -->
        <div id="hud-kill-feed" class="kill-feed-stack ${isPractice ? 'kill-feed-stack--practice' : ''}"></div>

        <!-- Announcement Banner (with optional Killer/Victim Hero Portraits) -->
        <div id="hud-announcement" class="announcement-banner">
          <div id="hud-announcement-portraits" class="announcement-portraits" style="display:none;"></div>
          <div class="announcement-title" id="hud-announcement-title"></div>
          <div class="announcement-sub" id="hud-announcement-sub"></div>
        </div>

        <!-- Left Quick-Buy Panel -->
        <div class="hud-left-shop hud-interactive">
          <div class="gold-pill">
            <span>圣殿金币</span>
            <span id="hud-gold">${Math.round(player.gold)}</span>
          </div>
          <button id="btn-toggle-shop" class="sanctum-btn" type="button" style="padding: 7px 10px; font-size: 12px;">
            打开装备商店 (P)
          </button>
          <button id="quick-buy-0" class="quick-buy-btn" type="button" style="display:none;"></button>
          <button id="quick-buy-1" class="quick-buy-btn" type="button" style="display:none;"></button>
        </div>

        <!-- Practice Camp Toolbar -->
        ${
          isPractice
            ? `
          <div id="practice-bar" class="practice-bar sanctum-panel hud-interactive">
            <div class="practice-bar-title">试炼训练营控制台</div>
            <button id="cheat-level-up" class="practice-btn" type="button">+1 英雄等级</button>
            <button id="cheat-max-level" class="practice-btn" type="button">直升 Lv.8 觉醒</button>
            <button id="cheat-add-gold" class="practice-btn" type="button">+5000 金币</button>
            <button id="cheat-no-cd" class="practice-btn" type="button">无冷却：关闭</button>
            <button id="cheat-spawn-dummy" class="practice-btn" type="button">召唤敌方木桩</button>
            <button id="cheat-finish-match" class="practice-btn" type="button" style="color:var(--gold-bright);">模拟推毁水晶胜利</button>
          </div>
        `
            : ''
        }

        <!-- Lv.4 / Lv.8 Non-Blocking Side-Docked Skill Evolution Drawer -->
        <div id="evolution-panel" class="evolution-panel ${isPractice ? 'evolution-panel--practice' : ''} hud-interactive" style="display:none;">
          <div class="evolution-header">
            <span id="evo-tier-label">奥术觉醒 · 选择分支</span>
            <span style="font-size:11px; color:var(--text-ash);">Alt+1 / Alt+2</span>
          </div>
          <div class="evolution-options">
            <button id="evolve-option-0" class="evolution-card" type="button"></button>
            <button id="evolve-option-1" class="evolution-card" type="button"></button>
          </div>
        </div>

        <!-- Compact Auto-Dismissing Quick-Start Guide Strip -->
        <div id="onboarding-guide" class="onboarding-strip sanctum-panel hud-interactive">
          <span class="onboarding-label">快速上手</span>
          <span id="onboard-move" class="onboarding-step">右键/WASD 移动</span>
          <span id="onboard-atk" class="onboarding-step">Space 普攻</span>
          <span id="onboard-skill" class="onboarding-step">Q/W/E 技能</span>
          <span id="onboard-shop" class="onboarding-step">P 商店 · B 回城</span>
          <button id="btn-dismiss-onboarding" class="onboarding-close" type="button" title="收起引导">✕</button>
        </div>

        <!-- Unified Center Status Stack: Recall Progress, Passive Stacks & Homeguard Pill -->
        <div class="hud-status-stack">
          <div id="recall-progress-bar" class="recall-progress-bar" style="display:none;">
            <div class="recall-progress-track">
              <div id="recall-progress-fill" class="recall-progress-fill" style="width:0%"></div>
            </div>
            <div id="recall-progress-text" class="recall-progress-text">圣泉回城吟唱 · 4.0s</div>
          </div>
          <div id="passive-stack-pill" class="passive-stack-pill" style="display:none;"></div>
          <div id="homeguard-pill" class="homeguard-pill" style="display:none;">
            ⚡ 泉水疾行 +58% 移速 · 快速上线
          </div>
        </div>

        <!-- Skill Hover Tooltip -->
        <div id="skill-tooltip" class="skill-tooltip sanctum-panel" style="display:none;"></div>

        <!-- Respawn Overlay -->
        <div id="respawn-banner" class="respawn-banner sanctum-panel" style="display:none;"></div>

        <!-- Bottom Center Hero Vitals + Utility Spells -->
        <div class="hud-bottom-center hud-interactive">
          <div class="hero-vitals-box sanctum-panel">
            <div class="hud-portrait-wrap">
              <img src="${getCachedAssetUrl(def.portrait)}" alt="${def.name}" />
              <span id="hud-level-badge" class="hud-level-badge">${player.level}</span>
            </div>
            <div class="vitals-bars">
              <div class="vital-bar">
                <div id="hud-hp-trail" class="vital-fill-trail" style="width:100%"></div>
                <div id="hud-hp-fill" class="vital-fill-hp" style="width:100%"></div>
                <div id="hud-hp-text" class="vital-label">${Math.round(player.hp)} / ${Math.round(player.stats.maxHp)}</div>
              </div>
              <div class="vital-bar">
                <div id="hud-mp-fill" class="vital-fill-mp" style="width:100%"></div>
                <div id="hud-mp-text" class="vital-label">${Math.round(player.mp)} / ${Math.round(player.stats.maxMp)}</div>
              </div>
              <div class="hud-vitals-footer">
                <div class="hud-items-row" id="hud-items-row">
                  ${Array.from({ length: 6 })
                    .map((_, i) => `<div class="hud-item-slot" id="hud-slot-${i}"></div>`)
                    .join('')}
                </div>
                <div id="hud-player-stats" class="hud-stats-mini">攻 0 · 法 0 · 速 0</div>
              </div>
            </div>
          </div>

          <div class="utility-cluster">
            <button id="btn-recall" class="utility-btn" type="button" title="回城 (B)">
              ${getUtilitySvg('RECALL')}
              <span class="utility-keycap">B</span>
            </button>
            <button id="btn-flask" class="utility-btn" type="button" title="圣泉灵药 (C)">
              ${getUtilitySvg('FLASK')}
              <span class="utility-keycap">C</span>
              <div id="flask-cd-mask" class="skill-cd-mask" style="display:none;"></div>
            </button>
            <button id="btn-battle-spell" class="utility-btn" type="button" title="${spell.name} (D)">
              ${getSpellSvg(player.battleSpell)}
              <span class="utility-keycap">D</span>
              <div id="spell-cd-mask" class="skill-cd-mask" style="display:none;"></div>
            </button>
            <button id="btn-teleport" class="utility-btn" type="button" title="启动裂谷传送 (T)" style="display:none; border-color: var(--order-sapphire);">
              ${getUtilitySvg('TELEPORT')}
              <span class="utility-keycap">T</span>
            </button>
          </div>
        </div>

        <!-- Left Virtual Joystick -->
        <div id="joystick-zone" class="joystick-zone hud-interactive">
          <div class="joystick-base">
            <div id="joystick-knob" class="joystick-knob"></div>
          </div>
        </div>

        <!-- Right MOBA Skill Wheel & Attack Cluster -->
        <div class="combat-wheel hud-interactive">
          <div id="cancel-cast-zone" class="cancel-cast-zone">拖至此取消施法</div>

          <button id="btn-skill-0" class="skill-wheel-btn skill-wheel-btn--0" type="button">
            <span id="skill-key-0" class="skill-keycap">Q</span>
            <div class="skill-wheel-svg">${getSkillSvg(def.skills[0].id)}</div>
            ${def.id === 'lingxiao' ? '<span id="skill-combo-pip" class="skill-combo-pip" style="display:none;">2段</span>' : ''}
            <div id="skill-cd-0" class="skill-cd-mask" style="display:none;"></div>
          </button>

          <button id="btn-skill-1" class="skill-wheel-btn skill-wheel-btn--1" type="button">
            <span id="skill-key-1" class="skill-keycap">W</span>
            <div class="skill-wheel-svg">${getSkillSvg(def.skills[1].id)}</div>
            <div id="skill-cd-1" class="skill-cd-mask" style="display:none;"></div>
          </button>

          <button id="btn-skill-2" class="skill-wheel-btn skill-wheel-btn--2" type="button">
            <span id="skill-key-2" class="skill-keycap">E</span>
            <div class="skill-wheel-svg">${getSkillSvg(def.skills[2].id)}</div>
            <div id="skill-cd-2" class="skill-cd-mask" style="display:none;"></div>
          </button>

          <button id="btn-attack-minion" class="target-sub-btn target-sub-btn--minion" type="button">补兵</button>
          <button id="btn-attack-tower" class="target-sub-btn target-sub-btn--tower" type="button">推塔</button>
          <button id="btn-attack-auto" class="attack-main-btn" type="button">
            普攻
            <small>Space</small>
          </button>
        </div>

        <!-- Equipment Shop Modal -->
        <div id="shop-modal" class="modal-backdrop" style="display:none;">
          <div class="modal-window sanctum-panel">
            <div class="modal-header">
              <h2>圣殿奥术商店</h2>
              <button id="btn-close-shop" class="sanctum-btn" type="button">关闭 (P)</button>
            </div>
            <div class="modal-body">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div class="role-filter-bar" id="shop-cats">
                  <button class="filter-tab is-active" data-cat="ALL" type="button">全部装备</button>
                  <button class="filter-tab" data-cat="WEAPON" type="button">物理神兵</button>
                  <button class="filter-tab" data-cat="ARCANE" type="button">奥术秘典</button>
                  <button class="filter-tab" data-cat="ARMOR" type="button">圣堂重甲</button>
                  <button class="filter-tab" data-cat="BOOTS" type="button">疾行战靴</button>
                </div>
                <div id="shop-owned-bar" style="display:flex; gap:6px; flex-wrap:wrap;"></div>
              </div>
              <div id="shop-grid" class="shop-grid"></div>
            </div>
          </div>
        </div>

        <!-- Live 10-Player Scoreboard Modal -->
        <div id="scoreboard-modal" class="modal-backdrop" style="display:none;">
          <div class="modal-window sanctum-panel">
            <div class="modal-header">
              <h2>实时战局数据面板</h2>
              <button id="btn-close-scoreboard" class="sanctum-btn" type="button">关闭</button>
            </div>
            <div class="modal-body">
              <table class="scoreboard-table">
                <thead>
                  <tr>
                    <th>阵营 / 英雄</th>
                    <th>等级</th>
                    <th>K / D / A</th>
                    <th>补兵</th>
                    <th>经济</th>
                    <th>对英雄输出</th>
                    <th>已购装备</th>
                  </tr>
                </thead>
                <tbody id="scoreboard-body"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const overlayLayer = this.root.querySelector('#world-overlay-layer') as HTMLElement;
    this.world.attachOverlayLayer(overlayLayer);

    this.minimapCanvas = this.root.querySelector('#minimap-canvas') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.orderKillsEl = this.root.querySelector('#hud-order-kills')!;
    this.abyssKillsEl = this.root.querySelector('#hud-abyss-kills')!;
    this.orderGoldEl = this.root.querySelector('#hud-order-gold')!;
    this.abyssGoldEl = this.root.querySelector('#hud-abyss-gold')!;
    this.matchClockEl = this.root.querySelector('#hud-match-clock')!;
    this.playerKdaEl = this.root.querySelector('#hud-player-kda')!;
    this.playerStatsEl = this.root.querySelector('#hud-player-stats')!;
    this.killFeedEl = this.root.querySelector('#hud-kill-feed')!;
    this.goldEl = this.root.querySelector('#hud-gold')!;
    this.quickBuyBtns = [
      this.root.querySelector('#quick-buy-0') as HTMLButtonElement,
      this.root.querySelector('#quick-buy-1') as HTMLButtonElement,
    ];
    this.evolutionPanel = this.root.querySelector('#evolution-panel')!;
    this.evoTierLabel = this.root.querySelector('#evo-tier-label')!;
    this.evoOptBtns = [
      this.root.querySelector('#evolve-option-0') as HTMLButtonElement,
      this.root.querySelector('#evolve-option-1') as HTMLButtonElement,
    ];
    this.skillTooltipEl = this.root.querySelector('#skill-tooltip')!;
    this.announcementEl = this.root.querySelector('#hud-announcement')!;
    this.announcementPortraitsEl = this.root.querySelector('#hud-announcement-portraits')!;
    this.announcementTitleEl = this.root.querySelector('#hud-announcement-title')!;
    this.announcementSubEl = this.root.querySelector('#hud-announcement-sub')!;
    this.respawnBannerEl = this.root.querySelector('#respawn-banner')!;
    this.hpTrailEl = this.root.querySelector('#hud-hp-trail')!;
    this.hpFillEl = this.root.querySelector('#hud-hp-fill')!;
    this.hpTextEl = this.root.querySelector('#hud-hp-text')!;
    this.mpFillEl = this.root.querySelector('#hud-mp-fill')!;
    this.mpTextEl = this.root.querySelector('#hud-mp-text')!;
    this.levelBadgeEl = this.root.querySelector('#hud-level-badge')!;
    this.itemSlotEls = Array.from({ length: 6 }, (_, i) => this.root.querySelector(`#hud-slot-${i}`)!);
    this.skillBtns = [
      this.root.querySelector('#btn-skill-0') as HTMLButtonElement,
      this.root.querySelector('#btn-skill-1') as HTMLButtonElement,
      this.root.querySelector('#btn-skill-2') as HTMLButtonElement,
    ];
    this.skillCdEls = [
      this.root.querySelector('#skill-cd-0')!,
      this.root.querySelector('#skill-cd-1')!,
      this.root.querySelector('#skill-cd-2')!,
    ];
    this.skillKeyEls = [
      this.root.querySelector('#skill-key-0')!,
      this.root.querySelector('#skill-key-1')!,
      this.root.querySelector('#skill-key-2')!,
    ];
    this.skillComboPipEl = this.root.querySelector('#skill-combo-pip');
    this.spellCdEl = this.root.querySelector('#spell-cd-mask')!;
    this.flaskCdEl = this.root.querySelector('#flask-cd-mask')!;
    this.recallBtnEl = this.root.querySelector('#btn-recall') as HTMLButtonElement;
    this.teleportBtnEl = this.root.querySelector('#btn-teleport') as HTMLButtonElement;
    this.shopModalEl = this.root.querySelector('#shop-modal')!;
    this.shopGridEl = this.root.querySelector('#shop-grid')!;
    this.shopOwnedEl = this.root.querySelector('#shop-owned-bar')!;
    this.scoreboardModalEl = this.root.querySelector('#scoreboard-modal')!;
    this.scoreboardBodyEl = this.root.querySelector('#scoreboard-body')!;
    this.controlBtnEl = this.root.querySelector('#btn-switch-controls') as HTMLButtonElement;
    this.muteBtnEl = this.root.querySelector('#btn-toggle-mute') as HTMLButtonElement;
    this.noCdBtnEl = this.root.querySelector('#cheat-no-cd');
    this.damageVignetteEl = this.root.querySelector('#damage-vignette')!;
    this.homeguardPillEl = this.root.querySelector('#homeguard-pill')!;
    this.passivePillEl = this.root.querySelector('#passive-stack-pill')!;
    this.recallBarEl = this.root.querySelector('#recall-progress-bar')!;
    this.recallBarFillEl = this.root.querySelector('#recall-progress-fill')!;
    this.recallBarTextEl = this.root.querySelector('#recall-progress-text')!;
    this.onboardingEl = this.root.querySelector('#onboarding-guide');
    this.onboardMoveEl = this.root.querySelector('#onboard-move');
    this.onboardAtkEl = this.root.querySelector('#onboard-atk');
    this.onboardSkillEl = this.root.querySelector('#onboard-skill');
    this.onboardShopEl = this.root.querySelector('#onboard-shop');

    this.syncControlLabels();
  }

  private syncControlLabels(): void {
    const scheme = this.input.controlScheme;
    if (scheme === 'WASD_ACTION') {
      this.controlBtnEl.textContent = '操控: WASD+123';
      this.skillKeyEls[0].textContent = '1/J';
      this.skillKeyEls[1].textContent = '2/K';
      this.skillKeyEls[2].textContent = '3/L';
    } else if (scheme === 'TOUCH_JOYSTICK') {
      this.controlBtnEl.textContent = '操控: 虚拟摇杆';
      this.skillKeyEls[0].textContent = '技能1';
      this.skillKeyEls[1].textContent = '技能2';
      this.skillKeyEls[2].textContent = '大招';
    } else {
      this.controlBtnEl.textContent = '操控: 右键+QWE';
      this.skillKeyEls[0].textContent = 'Q';
      this.skillKeyEls[1].textContent = 'W';
      this.skillKeyEls[2].textContent = 'E';
    }
  }

  private bindEvents(): void {
    const joystickZone = this.root.querySelector('#joystick-zone') as HTMLElement;
    const joystickKnob = this.root.querySelector('#joystick-knob') as HTMLElement;
    const cancelZone = this.root.querySelector('#cancel-cast-zone') as HTMLElement;
    this.input.bindVirtualControls(joystickZone, joystickKnob, this.skillBtns, cancelZone);

    // Skill hover tooltip + live 3D range telegraph preview on PC
    this.skillBtns.forEach((btn, idx) => {
      const sIdx = idx as 0 | 1 | 2;
      btn.addEventListener('mouseenter', () => {
        const player = this.engine.getPlayerHero();
        const def = HERO_BY_ID[player.definitionId]!;
        const sk = def.skills[sIdx];
        this.skillTooltipEl.style.display = 'block';
        this.skillTooltipEl.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="color:var(--gold-bright); font-size:13px;">${sk.name}</strong>
            <span style="font-size:11px; color:var(--order-sapphire);">冷却 ${sk.cooldown}s · 耗蓝 ${sk.manaCost}</span>
          </div>
          <div style="font-size:11.5px; color:var(--text-ash); line-height:1.45;">${sk.description}</div>
        `;
        const aim = this.input.getDefaultAimPoint(sIdx);
        this.world.vfx.showAimTelegraph(
          player.x,
          player.z,
          aim.x,
          aim.z,
          sk.targeting,
          sk.range,
          sk.radius,
          false
        );
      });
      btn.addEventListener('mouseleave', () => {
        this.skillTooltipEl.style.display = 'none';
        this.world.vfx.hideAimTelegraph();
      });
    });

    this.root.querySelector('#btn-attack-auto')?.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.triggerPlayerAttack('AUTO');
    });
    this.root.querySelector('#btn-attack-minion')?.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.triggerPlayerAttack('MINION');
    });
    this.root.querySelector('#btn-attack-tower')?.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.triggerPlayerAttack('TOWER');
    });

    this.recallBtnEl.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.startRecall(this.engine.getPlayerHero());
    });
    this.root.querySelector('#btn-flask')?.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.useHealingFlask(this.engine.getPlayerHero());
    });
    this.teleportBtnEl.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      this.engine.tryUseTeleportGate(this.engine.getPlayerHero());
    });
    this.root.querySelector('#btn-battle-spell')?.addEventListener('click', () => {
      this.callbacks.onUnlockAudio();
      const aim = this.input.getDefaultAimPoint(0);
      this.engine.castBattleSpell(this.engine.getPlayerHero(), aim.x, aim.z);
    });

    const sendPing = (type: PingType) => {
      this.callbacks.onUnlockAudio();
      const p = this.engine.getPlayerHero();
      let px = p.x;
      let pz = p.z;
      if (type === 'BOSS') {
        const boss = this.engine.monsters.find((m) => m.alive && m.isBoss);
        if (boss) {
          px = boss.x;
          pz = boss.z;
        }
      }
      this.engine.emitPing(p.team, p.name, type, px, pz);
    };

    this.root.querySelector('#btn-ping-attack')?.addEventListener('click', () => sendPing('ATTACK'));
    this.root.querySelector('#btn-ping-retreat')?.addEventListener('click', () => sendPing('RETREAT'));
    this.root.querySelector('#btn-ping-gather')?.addEventListener('click', () => sendPing('GATHER'));
    this.root.querySelector('#btn-ping-boss')?.addEventListener('click', () => sendPing('BOSS'));

    let minimapDragging = false;
    const handleMinimapPos = (e: PointerEvent) => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const nz = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const wx = nx * MAP_SIZE - MAP_SIZE / 2;
      const wz = nz * MAP_SIZE - MAP_SIZE / 2;
      this.world.setCameraOverride({ x: wx, z: wz });
    };

    this.minimapCanvas.addEventListener('pointerdown', (e) => {
      minimapDragging = true;
      this.minimapCanvas.setPointerCapture(e.pointerId);
      handleMinimapPos(e);
    });
    this.minimapCanvas.addEventListener('pointermove', (e) => {
      if (minimapDragging) handleMinimapPos(e);
    });
    const endMinimap = () => {
      minimapDragging = false;
      this.world.setCameraOverride(null);
    };
    this.minimapCanvas.addEventListener('pointerup', endMinimap);
    this.minimapCanvas.addEventListener('pointercancel', endMinimap);

    this.quickBuyBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUnlockAudio();
        const player = this.engine.getPlayerHero();
        const recs = getQuickBuyRecommendations(player);
        const rec = recs[idx];
        if (rec && rec.affordable) {
          buyItem(player, rec.item.id, this.engine.drakeStacksByTeam[player.team]);
          this.engine.audioQueue.push({ type: 'GOLD' });
          if (this.shopOpen) this.renderShopContents();
        }
      });
    });

    this.evoOptBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUnlockAudio();
        this.engine.pickPlayerEvolution(idx as 0 | 1);
      });
    });

    this.controlBtnEl.addEventListener('click', () => {
      const order: ControlScheme[] = ['PC_MOBA', 'WASD_ACTION', 'TOUCH_JOYSTICK'];
      const next = order[(order.indexOf(this.input.controlScheme) + 1) % order.length];
      this.input.controlScheme = next;
      this.callbacks.onChangeControlScheme(next);
      this.syncControlLabels();
    });

    this.muteBtnEl.addEventListener('click', () => {
      this.muted = this.callbacks.onToggleMute();
      this.muteBtnEl.textContent = this.muted ? '静音' : '音效';
    });

    this.root.querySelector('#btn-exit-match')?.addEventListener('click', () => {
      this.callbacks.onExitMatch();
    });

    this.root.querySelector('#btn-toggle-shop')?.addEventListener('click', () => this.toggleShop());
    this.root.querySelector('#btn-close-shop')?.addEventListener('click', () => this.toggleShop(false));
    this.root.querySelectorAll('#shop-cats .filter-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.activeShopCat = (tab as HTMLElement).dataset.cat as 'ALL' | ItemCategory;
        this.root.querySelectorAll('#shop-cats .filter-tab').forEach((t) => t.classList.remove('is-active'));
        tab.classList.add('is-active');
        this.renderShopContents();
      });
    });

    this.root.querySelector('#btn-toggle-scoreboard')?.addEventListener('click', () => {
      this.toggleScoreboard(!this.scoreboardOpen);
    });
    this.root.querySelector('#btn-close-scoreboard')?.addEventListener('click', () => {
      this.toggleScoreboard(false);
    });

    this.root.querySelector('#cheat-level-up')?.addEventListener('click', () => this.engine.cheatLevelUp(1));
    this.root.querySelector('#cheat-max-level')?.addEventListener('click', () => this.engine.cheatLevelUp(8));
    this.root.querySelector('#cheat-add-gold')?.addEventListener('click', () => this.engine.cheatAddGold(5000));
    this.noCdBtnEl?.addEventListener('click', () => {
      this.engine.zeroCooldownCheat = !this.engine.zeroCooldownCheat;
      if (this.noCdBtnEl) {
        this.noCdBtnEl.textContent = `无冷却：${this.engine.zeroCooldownCheat ? '开启' : '关闭'}`;
      }
    });
    this.root.querySelector('#cheat-spawn-dummy')?.addEventListener('click', () => this.engine.cheatSpawnDummy());
    this.root.querySelector('#cheat-finish-match')?.addEventListener('click', () => {
      this.engine.finishMatch('ORDER');
    });
    this.root.querySelector('#btn-dismiss-onboarding')?.addEventListener('click', () => {
      this.onboardingDismissed = true;
      if (this.onboardingEl) this.onboardingEl.style.display = 'none';
    });
  }

  public toggleShop(force?: boolean): void {
    this.shopOpen = force ?? !this.shopOpen;
    this.shopModalEl.style.display = this.shopOpen ? 'flex' : 'none';
    if (this.shopOpen) {
      this.didShop = true;
      this.renderShopContents();
    }
  }

  public toggleScoreboard(force: boolean): void {
    this.scoreboardOpen = force;
    this.scoreboardModalEl.style.display = this.scoreboardOpen ? 'flex' : 'none';
    if (this.scoreboardOpen) {
      this.renderScoreboardContents();
    }
  }

  private renderShopContents(): void {
    const player = this.engine.getPlayerHero();
    const items =
      this.activeShopCat === 'ALL' ? ITEMS : ITEMS.filter((it) => it.category === this.activeShopCat);

    this.shopOwnedEl.innerHTML = player.items
      .map((id, idx) => {
        const it = ITEM_BY_ID[id];
        return `<button class="sanctum-btn" data-sell="${idx}" style="padding:4px 8px; font-size:11px;" title="点击出售 (返还60%)">${it?.name ?? id} ✕</button>`;
      })
      .join('');

    this.shopOwnedEl.querySelectorAll('[data-sell]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.sell);
        sellItem(player, idx, this.engine.drakeStacksByTeam[player.team]);
        this.renderShopContents();
      });
    });

    this.shopGridEl.innerHTML = items
      .map((it) => {
        const check = canBuyItem(player, it.id);
        const owned = player.items.includes(it.id);
        return `
          <button class="shop-item-card ${owned ? 'is-owned' : ''}" data-buy="${it.id}" ${!check.allowed ? 'disabled' : ''}>
            <div style="display:flex; align-items:center; gap:10px;">
              <div class="skill-icon-box" style="width:36px; height:36px;">${getItemSvg(it.id, it.category)}</div>
              <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong style="color:var(--gold-bright); font-size:13px;">${it.name}</strong>
                  <span style="color:${check.allowed ? 'var(--gold-sanctum)' : 'var(--abyss-crimson)'}; font-weight:800; font-size:12px;">${check.netCost} 金</span>
                </div>
                <div style="font-size:11px; color:var(--text-ash);">${it.description}</div>
              </div>
            </div>
            <div style="font-size:10px; color:${owned ? 'var(--jade-vital)' : 'var(--text-dim)'};">
              ${owned ? '已拥有' : check.allowed ? '点击购买' : check.reason ?? '不可购买'}
            </div>
          </button>
        `;
      })
      .join('');

    this.shopGridEl.querySelectorAll('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.buy!;
        const res = buyItem(player, id, this.engine.drakeStacksByTeam[player.team]);
        if (res.success) {
          this.engine.audioQueue.push({ type: 'GOLD' });
          this.renderShopContents();
        }
      });
    });
  }

  private renderScoreboardContents(): void {
    const sorted = [...this.engine.heroes]
      .filter((h) => !h.isDummy)
      .sort((a, b) => (a.team === b.team ? b.kills - a.kills : a.team === 'ORDER' ? -1 : 1));

    this.scoreboardBodyEl.innerHTML = sorted
      .map((h) => {
        const teamCol = h.team === 'ORDER' ? 'var(--order-sapphire)' : 'var(--abyss-crimson)';
        const itemIcons = h.items
          .map((id) => {
            const it = ITEM_BY_ID[id];
            return it ? `<span style="display:inline-block; width:20px; height:20px; vertical-align:middle; margin-right:2px;" title="${it.name}">${getItemSvg(it.id, it.category)}</span>` : '';
          })
          .join('') || '—';
        return `
          <tr style="${h.isPlayer ? 'background: hsla(42, 48%, 26%, 0.22);' : ''}">
            <td style="color:${teamCol}; font-weight:700;">${h.team === 'ORDER' ? '[破晓]' : '[深渊]'} ${h.name}</td>
            <td>Lv.${h.level}</td>
            <td>${h.kills} / ${h.deaths} / ${h.assists}</td>
            <td>${h.creepScore}</td>
            <td style="color:var(--gold-bright);">${Math.round(h.gold)}</td>
            <td>${Math.round(h.damageDealt)}</td>
            <td>${itemIcons}</td>
          </tr>
        `;
      })
      .join('');
  }

  private setRadialCooldownMask(el: HTMLElement, remaining: number, total: number, formatDecimal = false): void {
    if (remaining > 0.05) {
      const frac = Math.max(0, Math.min(1, remaining / Math.max(0.25, total)));
      const deg = Math.round(frac * 360);
      el.style.display = 'grid';
      el.style.background = `conic-gradient(hsla(218, 30%, 5%, 0.88) 0deg ${deg}deg, hsla(218, 28%, 6%, 0.24) ${deg}deg 360deg)`;
      el.textContent = formatDecimal && remaining < 1 ? remaining.toFixed(1) : String(Math.ceil(remaining));
    } else {
      el.style.display = 'none';
    }
  }

  public update(): void {
    const player = this.engine.getPlayerHero();
    const def = HERO_BY_ID[player.definitionId]!;
    const orderKills = this.engine.heroes.filter((h) => h.team === 'ORDER' && !h.isDummy).reduce((s, h) => s + h.kills, 0);
    const abyssKills = this.engine.heroes.filter((h) => h.team === 'ABYSS' && !h.isDummy).reduce((s, h) => s + h.kills, 0);
    const orderGold = Math.round(this.engine.heroes.filter((h) => h.team === 'ORDER' && !h.isDummy).reduce((s, h) => s + h.gold, 0));
    const abyssGold = Math.round(this.engine.heroes.filter((h) => h.team === 'ABYSS' && !h.isDummy).reduce((s, h) => s + h.gold, 0));

    this.orderKillsEl.textContent = String(orderKills);
    this.abyssKillsEl.textContent = String(abyssKills);
    this.orderGoldEl.textContent = `${orderGold}g`;
    this.abyssGoldEl.textContent = `${abyssGold}g`;

    const mins = Math.floor(this.engine.matchTime / 60);
    const secs = Math.floor(this.engine.matchTime % 60);
    this.matchClockEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const kdaText = `${player.kills}/${player.deaths}/${player.assists} · 补兵 ${player.creepScore}`;
    if (kdaText !== this.lastKdaSig) {
      this.lastKdaSig = kdaText;
      this.playerKdaEl.textContent = kdaText;
    }

    const effSpeed = getEffectiveMoveSpeed(player, this.engine.matchTime);
    const statsText = `攻 ${Math.round(player.stats.attackDamage)} · 法 ${Math.round(player.stats.abilityPower)} · 速 ${effSpeed.toFixed(1)}`;
    if (statsText !== this.lastStatsSig) {
      this.lastStatsSig = statsText;
      this.playerStatsEl.textContent = statsText;
    }

    this.goldEl.textContent = `${Math.round(player.gold)} 金`;
    this.levelBadgeEl.textContent = String(player.level);
    const hpPct = `${Math.max(0, Math.min(100, (player.hp / player.stats.maxHp) * 100)).toFixed(1)}%`;
    this.hpFillEl.style.width = hpPct;
    this.hpTrailEl.style.width = hpPct;
    this.hpTextEl.textContent = `${Math.round(player.hp)} / ${Math.round(player.stats.maxHp)}`;
    this.mpFillEl.style.width = `${Math.max(0, Math.min(100, (player.mp / Math.max(1, player.stats.maxMp)) * 100)).toFixed(1)}%`;
    this.mpTextEl.textContent = `${Math.round(player.mp)} / ${Math.round(player.stats.maxMp)}`;

    for (let i = 0; i < 3; i++) {
      const sIdx = i as 0 | 1 | 2;
      const cd = player.skillCooldowns[i];
      const wasReady = this.lastSkillCds[i] <= 0.05;
      const comboAdvanced = i === 0 && player.comboSkill0Stage !== this.lastComboStage;
      if ((wasReady && cd > 0.15) || comboAdvanced) {
        const btn = this.skillBtns[i];
        btn.classList.remove('is-just-cast');
        void btn.offsetWidth;
        btn.classList.add('is-just-cast');
      }
      this.lastSkillCds[i] = cd;

      const maxCd = this.engine.zeroCooldownCheat ? 0.25 : getEffectiveSkillCooldown(player, sIdx);
      this.setRadialCooldownMask(this.skillCdEls[i], cd, maxCd, true);

      const noMana = cd <= 0.05 && player.mp < def.skills[sIdx].manaCost;
      this.skillBtns[i].classList.toggle('is-no-mana', noMana);

      const evolved = player.chosenEvolutions.some((e) => e?.skillIndex === i);
      this.skillBtns[i].classList.toggle('is-evolved', evolved);
    }
    this.lastComboStage = player.comboSkill0Stage;

    if (this.skillComboPipEl) {
      if (player.comboSkill0Stage > 0) {
        this.skillComboPipEl.style.display = 'inline-block';
        this.skillComboPipEl.textContent = `${player.comboSkill0Stage + 1}段`;
      } else {
        this.skillComboPipEl.style.display = 'none';
      }
    }

    const spellTotal = BATTLE_SPELLS[player.battleSpell].cooldown;
    this.setRadialCooldownMask(this.spellCdEl, player.battleSpellCooldown, spellTotal, false);
    this.setRadialCooldownMask(this.flaskCdEl, player.flaskCooldown, 35, false);

    const nearGate = findNearbyTeleportGate(player);
    this.teleportBtnEl.style.display = nearGate && player.teleportCooldown <= 0 ? 'block' : 'none';

    const itemsSig = player.items.join(',');
    if (itemsSig !== this.lastItemsSig) {
      this.lastItemsSig = itemsSig;
      for (let i = 0; i < 6; i++) {
        const id = player.items[i];
        const it = id ? ITEM_BY_ID[id] : null;
        this.itemSlotEls[i].innerHTML = it ? getItemSvg(it.id, it.category) : '';
        this.itemSlotEls[i].title = it ? it.name : '';
      }
    }

    const recs = getQuickBuyRecommendations(player);
    const qbSig = recs.map((r) => `${r.item.id}:${r.netCost}:${r.affordable}`).join('|');
    if (qbSig !== this.lastQuickBuySig) {
      this.lastQuickBuySig = qbSig;
      this.quickBuyBtns.forEach((btn, idx) => {
        const rec = recs[idx];
        if (!rec) {
          btn.style.display = 'none';
        } else {
          btn.style.display = 'flex';
          btn.disabled = !rec.affordable;
          btn.innerHTML = `
            <span style="display:flex; align-items:center; gap:6px; min-width:0;">
              <span style="width:22px; height:22px; flex-shrink:0; border-radius:4px; overflow:hidden;">${getItemSvg(rec.item.id, rec.item.category)}</span>
              <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${rec.item.name}</span>
            </span>
            <span class="quick-buy-price">${rec.netCost}</span>
          `;
        }
      });
    }

    const evoOpts = getAvailableEvolutionOptions(player);
    const evoSig = evoOpts ? `${player.pendingEvolutionTier}:${evoOpts[0].id}` : '';
    if (evoSig !== this.lastEvoSig) {
      this.lastEvoSig = evoSig;
      if (!evoOpts) {
        this.evolutionPanel.style.display = 'none';
      } else {
        this.evolutionPanel.style.display = 'block';
        this.evoTierLabel.textContent =
          player.pendingEvolutionTier === 1
            ? 'Lv.4 奥术初醒 · 技能进化'
            : 'Lv.8 终极觉醒 · 大招进化';
        evoOpts.forEach((opt, i) => {
          this.evoOptBtns[i].innerHTML = `<strong>${opt.name}</strong><span>${opt.description}</span>`;
        });
      }
    }

    const topAnn = this.engine.announcements[this.engine.announcements.length - 1];
    const annSig = topAnn ? `${topAnn.id}:${topAnn.title}` : '';
    if (annSig !== this.lastAnnSig) {
      this.lastAnnSig = annSig;
      if (topAnn) {
        this.announcementEl.classList.add('is-visible');
        this.announcementTitleEl.textContent = topAnn.title;
        this.announcementSubEl.textContent = topAnn.subtitle;
        if (topAnn.killerPortrait || topAnn.victimPortrait) {
          this.announcementPortraitsEl.style.display = 'flex';
          const kImg = topAnn.killerPortrait
            ? `<img class="ann-avatar ann-avatar--killer" src="${getCachedAssetUrl(topAnn.killerPortrait)}" alt="" />`
            : '';
          const vImg = topAnn.victimPortrait
            ? `<img class="ann-avatar ann-avatar--victim" src="${getCachedAssetUrl(topAnn.victimPortrait)}" alt="" />`
            : '';
          this.announcementPortraitsEl.innerHTML = `${kImg}<span class="ann-vs-icon">⚔</span>${vImg}`;
        } else {
          this.announcementPortraitsEl.style.display = 'none';
          this.announcementPortraitsEl.innerHTML = '';
        }
      } else {
        this.announcementEl.classList.remove('is-visible');
      }
    }

    // Live Kill & Tower Feed Cards (dirty-checked)
    const kfSig = this.engine.killFeed.map((e) => e.id).join('|');
    if (kfSig !== this.lastKillFeedSig) {
      this.lastKillFeedSig = kfSig;
      this.killFeedEl.innerHTML = this.engine.killFeed
        .map((e) => {
          const teamCls = e.team === 'ORDER' ? 'kill-feed-item--order' : 'kill-feed-item--abyss';
          const kAvatar = e.killerPortrait
            ? `<img class="kf-avatar" src="${getCachedAssetUrl(e.killerPortrait)}" alt="" />`
            : '';
          const vAvatar = e.victimPortrait
            ? `<img class="kf-avatar kf-avatar--victim" src="${getCachedAssetUrl(e.victimPortrait)}" alt="" />`
            : '';
          return `
            <div class="kill-feed-item ${teamCls}">
              ${kAvatar}
              <span class="kf-killer">${e.killerName}</span>
              <span class="kf-verb">${e.label}</span>
              ${vAvatar}
              <span class="kf-victim">${e.victimName}</span>
            </div>
          `;
        })
        .join('');
    }

    if (!player.alive) {
      this.respawnBannerEl.style.display = 'block';
      this.respawnBannerEl.innerHTML = `<strong style="color:var(--abyss-crimson); font-size:16px;">英雄重伤退场</strong><div style="font-size:13px; margin-top:4px;">${Math.ceil(player.respawnTimer)} 秒后于破晓圣泉复活</div>`;
    } else {
      this.respawnBannerEl.style.display = 'none';
    }

    // Visceral red edge vignette on hit or low HP
    const hpRatio = player.hp / Math.max(1, player.stats.maxHp);
    const lowHpPulse = player.alive && hpRatio < 0.28 ? 0.35 + Math.sin(this.engine.matchTime * 6) * 0.12 : 0;
    const vigAlpha = Math.max(this.engine.playerDamageFlash * 0.78, lowHpPulse);
    this.damageVignetteEl.style.opacity = vigAlpha > 0.02 ? vigAlpha.toFixed(2) : '0';

    // Dedicated Recall Channel Progress Bar
    if (player.alive && player.recallChanneling > 0) {
      const pct = Math.max(0, Math.min(100, ((4.0 - player.recallChanneling) / 4.0) * 100));
      this.recallBarEl.style.display = 'flex';
      this.recallBarFillEl.style.width = `${pct.toFixed(1)}%`;
      this.recallBarTextEl.textContent = `圣泉回城吟唱 · ${player.recallChanneling.toFixed(1)}s`;
    } else {
      this.recallBarEl.style.display = 'none';
    }

    // Active Passive Stack / Empowered Indicator Pill
    let passiveText = '';
    if (player.alive) {
      if (player.definitionId === 'lingxiao' && (player.passiveStacks['spiritBlades'] ?? 0) > 0) {
        passiveText = `✦ 剑意飞剑 · ${player.passiveStacks['spiritBlades']}/3`;
      } else if (player.definitionId === 'morgath' && (player.passiveStacks['empowered'] ?? 0) > 0) {
        passiveText = '✦ 暗影刃强化 · 下次普攻附加破甲斩击';
      } else if (player.definitionId === 'kaelen') {
        const maxK = Math.max(
          0,
          ...Object.entries(player.passiveStacks)
            .filter(([k]) => k.startsWith('kaelen-'))
            .map(([, v]) => v)
        );
        if (maxK > 0) passiveText = `✦ 银矢三环印记 · ${maxK}/3`;
      } else if (player.definitionId === 'seraphina') {
        const maxS = Math.max(
          0,
          ...Object.entries(player.passiveStacks)
            .filter(([k]) => k.startsWith('sera-'))
            .map(([, v]) => v)
        );
        if (maxS > 0) passiveText = `✦ 星痕奥术印记 · ${maxS}/3`;
      } else if (player.shield > 1) {
        passiveText = `✦ 圣光护盾 +${Math.round(player.shield)}`;
      }
    }
    if (passiveText !== this.lastPassiveSig) {
      this.lastPassiveSig = passiveText;
      if (passiveText) {
        this.passivePillEl.style.display = 'block';
        this.passivePillEl.textContent = passiveText;
      } else {
        this.passivePillEl.style.display = 'none';
      }
    }

    // Homeguard fountain speed pill
    const hasHomeguard = player.alive && player.buffs.some((b) => b.id === 'HOMEGUARD');
    this.homeguardPillEl.style.display = hasHomeguard ? 'block' : 'none';

    // Interactive Quick-Start Onboarding auto-check & auto-hide
    if (this.onboardingEl && !this.onboardingDismissed) {
      if (player.isMoving || this.engine.moveCommandSeq > 0) this.didMove = true;
      if (player.basicAttackCounter > 0) this.didAttack = true;
      if (player.skillCooldowns[0] > 0 || player.skillCooldowns[1] > 0 || player.skillCooldowns[2] > 0) {
        this.didSkill = true;
      }
      if (player.items.length > 0) this.didShop = true;

      this.onboardMoveEl?.classList.toggle('is-done', this.didMove);
      this.onboardAtkEl?.classList.toggle('is-done', this.didAttack);
      this.onboardSkillEl?.classList.toggle('is-done', this.didSkill);
      this.onboardShopEl?.classList.toggle('is-done', this.didShop);

      const allDone = this.didMove && this.didAttack && this.didSkill && this.didShop;
      if (allDone || this.engine.matchTime > 22) {
        this.onboardingDismissed = true;
        this.onboardingEl.style.display = 'none';
      }
    }

    if (this.scoreboardOpen && this.engine.matchTime - this.lastScoreboardRefresh >= 0.5) {
      this.lastScoreboardRefresh = this.engine.matchTime;
      this.renderScoreboardContents();
    }

    this.drawMinimap();
  }

  private drawMinimap(): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const toX = (wx: number) => ((wx + MAP_SIZE / 2) / MAP_SIZE) * w;
    const toY = (wz: number) => ((wz + MAP_SIZE / 2) / MAP_SIZE) * h;

    // Meadow base
    ctx.fillStyle = '#182b23';
    ctx.fillRect(0, 0, w, h);

    // River diagonal
    ctx.strokeStyle = 'rgba(34, 184, 207, 0.45)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(toX(-92), toY(-92));
    ctx.lineTo(toX(92), toY(92));
    ctx.stroke();

    // 3 Lanes
    ctx.strokeStyle = 'rgba(182, 168, 144, 0.42)';
    ctx.lineWidth = 6;
    for (const lane of ['TOP', 'MID', 'BOT'] as const) {
      const wps = LANE_WAYPOINTS[lane];
      ctx.beginPath();
      wps.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(toX(p.x), toY(p.z));
        else ctx.lineTo(toX(p.x), toY(p.z));
      });
      ctx.stroke();
    }

    // Bushes
    ctx.fillStyle = 'rgba(22, 101, 52, 0.72)';
    for (const b of SHADOW_BUSHES) {
      ctx.beginPath();
      ctx.arc(toX(b.x), toY(b.z), 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Healing Relics
    ctx.fillStyle = '#4ade80';
    for (const rel of this.engine.healingRelics) {
      if (!rel.active) continue;
      ctx.fillRect(toX(rel.x) - 1.5, toY(rel.z) - 1.5, 3, 3);
    }

    // Corner Teleport Gates
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    for (const g of TELEPORT_GATES) {
      ctx.beginPath();
      ctx.arc(toX(g.x), toY(g.z), 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // River Sanctums
    for (const s of this.engine.sanctums) {
      ctx.fillStyle = s.owner === 'ORDER' ? '#38bdf8' : s.owner === 'ABYSS' ? '#ef4444' : '#eab308';
      ctx.beginPath();
      ctx.arc(toX(s.x), toY(s.z), 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Boss camps
    for (const mon of this.engine.monsters) {
      if (!mon.isBoss || !mon.alive) continue;
      ctx.fillStyle = mon.kind === 'ARCANE_LORD' ? '#67e8f9' : '#fb923c';
      ctx.beginPath();
      ctx.arc(toX(mon.x), toY(mon.z), 4.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Towers
    for (const t of this.engine.towers) {
      if (!t.alive) continue;
      ctx.fillStyle = t.team === 'ORDER' ? '#38bdf8' : '#ef4444';
      const sz = t.tier === 'NEXUS' ? 6 : 3.6;
      ctx.fillRect(toX(t.x) - sz / 2, toY(t.z) - sz / 2, sz, sz);
    }

    // Minions
    for (const m of this.engine.minions) {
      if (!m.alive || (m.team !== 'ORDER' && !m.visibleToEnemy)) continue;
      ctx.fillStyle = m.team === 'ORDER' ? '#7dd3fc' : '#fca5a5';
      ctx.fillRect(toX(m.x) - 1.2, toY(m.z) - 1.2, 2.4, 2.4);
    }

    // Heroes
    for (const hero of this.engine.heroes) {
      if (!hero.alive) continue;
      if (hero.team !== 'ORDER' && !hero.visibleToEnemy) continue;
      ctx.fillStyle = hero.isPlayer ? '#4ade80' : hero.team === 'ORDER' ? '#38bdf8' : '#ef4444';
      ctx.beginPath();
      ctx.arc(toX(hero.x), toY(hero.z), hero.isPlayer ? 5.2 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hero.isPlayer ? '#ffffff' : '#0b0e14';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Pings
    for (const ping of this.engine.pings) {
      ctx.strokeStyle = ping.type === 'RETREAT' ? '#ef4444' : '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toX(ping.x), toY(ping.z), 8 - (ping.remaining % 1) * 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Live MOBA Camera Viewport Frame
    const focus = this.world.getCameraFocus();
    const camW = 30;
    const camH = 22;
    const cx = Math.max(camW / 2 + 1, Math.min(w - camW / 2 - 1, toX(focus.x)));
    const cy = Math.max(camH / 2 + 1, Math.min(h - camH / 2 - 1, toY(focus.z)));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(cx - camW / 2, cy - camH / 2, camW, camH);
  }
}
