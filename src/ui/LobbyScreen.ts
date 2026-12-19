import { getCachedAssetUrl } from '../data/assetCache';
import { HEROES, HERO_BY_ID } from '../data/heroes';
import type { ControlScheme, GameMode } from '../types/game';
import { getPassiveSvg, getSkillSvg } from './SkillIcons';

export interface LobbyCallbacks {
  onSelectMode: (mode: GameMode, preselectedHeroId?: string) => void;
  onChangeControlScheme: (scheme: ControlScheme) => void;
  onToggleMute: () => boolean;
}

export class LobbyScreen {
  private readonly root: HTMLElement;
  private readonly callbacks: LobbyCallbacks;
  private activeHeroId = HEROES[HEROES.length - 1].id; // Feature Lingxiao by default or let user cycle all 6
  private controlScheme: ControlScheme;
  private muted: boolean;
  private codexOpen = false;

  constructor(
    root: HTMLElement,
    controlScheme: ControlScheme,
    muted: boolean,
    callbacks: LobbyCallbacks
  ) {
    this.root = root;
    this.controlScheme = controlScheme;
    this.muted = muted;
    this.callbacks = callbacks;
    this.render();
  }

  private getControlLabel(): string {
    if (this.controlScheme === 'PC_MOBA') return '操控：右键 + QWE';
    if (this.controlScheme === 'WASD_ACTION') return '操控：WASD + 123';
    return '操控：虚拟摇杆轮盘';
  }

  private cycleControlScheme(): void {
    const order: ControlScheme[] = ['PC_MOBA', 'WASD_ACTION', 'TOUCH_JOYSTICK'];
    const next = order[(order.indexOf(this.controlScheme) + 1) % order.length];
    this.controlScheme = next;
    this.callbacks.onChangeControlScheme(next);
    this.render();
  }

  private render(): void {
    const hero = HERO_BY_ID[this.activeHeroId] ?? HEROES[0];

    this.root.innerHTML = `
      <main class="lobby-screen">
        <header class="lobby-topbar">
          <div class="brand-mark">
            <div class="brand-crest"><span>AR</span></div>
            <div class="brand-meta">
              <span class="brand-en">Arcane Rift · Sanctum of Shadows</span>
              <span class="brand-cn">奥术裂谷：圣殿之战</span>
            </div>
          </div>

          <div class="lobby-actions-top">
            <button id="btn-open-codex" class="sanctum-btn" type="button">圣殿英雄图鉴</button>
            <button id="btn-lobby-control" class="sanctum-btn" type="button">${this.getControlLabel()}</button>
            <button id="btn-lobby-mute" class="sanctum-btn" type="button">${this.muted ? '音效：静音' : '音效：开启'}</button>
          </div>
        </header>

        <section class="lobby-hero">
          <div class="lobby-copy">
            <h1>重铸公平竞技<br/>执掌奥术进化</h1>
            <p class="lobby-subtitle">
              高奇幻阳光圣殿大峡谷 5v5 MOBA。告别局外铭文数值碾压，依托 220m 规范三路高地城墙地图、塔后圣果、爆裂晶锥与河道圣坛视野争夺，搭配 Lv.4 / Lv.8 双阶奥术进化分支，演绎极致策略团战。
            </p>

            <div class="pillar-list">
              <div class="pillar-card">
                <div class="pillar-title">规范三路大峡谷</div>
                <div class="pillar-desc">20 座防御塔与镀层赏金、高地城墙门楼、生命圣果、爆裂晶锥与双传送阵。</div>
              </div>
              <div class="pillar-card">
                <div class="pillar-title">Lv.4 / Lv.8 技能进化</div>
                <div class="pillar-desc">局内升级触发二选一技能进化，自由切换护盾壁垒、三段连招或双星轰炸流派。</div>
              </div>
              <div class="pillar-card">
                <div class="pillar-title">全骨骼联动 3D 动作</div>
                <div class="pillar-desc">真实位移冲刺、腾空击飞物理弧线、五连飞刃与无敌瞬斩，支持双端操控。</div>
              </div>
            </div>

            <div class="mode-grid">
              <button id="btn-mode-standard" class="mode-card mode-card--featured" type="button">
                <div>
                  <div class="mode-tag">5V5 STANDARD RIFT</div>
                  <div class="mode-name">5v5 裂谷标准对战</div>
                  <div class="mode-desc">完整三路九塔两水晶、野区红蓝魔像与巡逻河蟹、双龙首领及 9 名战术 AI。</div>
                </div>
                <div class="mode-cta">进入选人圣殿 →</div>
              </button>

              <button id="btn-mode-awakening" class="mode-card" type="button">
                <div>
                  <div class="mode-tag">BLITZ AWAKENING</div>
                  <div class="mode-name">5v5 极速觉醒乱斗</div>
                  <div class="mode-desc">开局 1250 金币与双倍经验成长，更快解锁 Lv.8 终极奥术进化展开神装团战。</div>
                </div>
                <div class="mode-cta">立即极速开战 →</div>
              </button>

              <button id="btn-mode-practice" class="mode-card" type="button">
                <div>
                  <div class="mode-tag">SANCTUM TRAINING</div>
                  <div class="mode-name">英雄试炼训练营</div>
                  <div class="mode-desc">内置一键升级、+5000 金币、无限火力无冷却与召唤木桩调试台，自由打磨连招。</div>
                </div>
                <div class="mode-cta">开启试炼场 →</div>
              </button>
            </div>
          </div>

          <aside class="lobby-showcase sanctum-panel">
            <div class="showcase-header">
              <h2>首发圣殿英雄阵营 (6 位)</h2>
              <span style="font-size: 12px; color: var(--text-ash);">点击头像切换预览</span>
            </div>

            <div class="hero-strip">
              ${HEROES.map(
                (h) => `
                <button
                  id="showcase-hero-${h.id}"
                  class="hero-thumb ${h.id === hero.id ? 'is-active' : ''}"
                  type="button"
                >
                  <img src="${getCachedAssetUrl(h.portrait)}" alt="${h.name}" />
                  <span class="hero-thumb-label">${h.name}</span>
                </button>
              `
              ).join('')}
            </div>

            <div class="hero-spotlight">
              <div class="spotlight-top">
                <div class="spotlight-name">${hero.name} · ${hero.title}</div>
                <div class="spotlight-role">${hero.roleLabel}</div>
              </div>
              <div style="display:flex; align-items:center; gap:8px; font-size: 12px; color: var(--text-ash);">
                <div class="skill-icon-box" style="width:28px; height:28px;">${getPassiveSvg(hero.id)}</div>
                <div><strong style="color: var(--gold-bright);">被动·${hero.passive.name}：</strong>${hero.passive.description}</div>
              </div>

              <div class="spotlight-skills">
                ${hero.skills
                  .map(
                    (sk, idx) => `
                    <div class="spotlight-skill-chip">
                      <div class="skill-icon-box">${getSkillSvg(sk.id)}</div>
                      <div>
                        <strong>${idx + 1}技能 · ${sk.name}</strong>
                        <span>${sk.description}</span>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
                <div class="spotlight-skill-chip">
                  <div class="skill-icon-box">${getPassiveSvg(hero.id)}</div>
                  <div>
                    <strong>Lv.8 终极奥术分支</strong>
                    <span>${hero.evolutions[1][0].name} / ${hero.evolutions[1][1].name}</span>
                  </div>
                </div>
              </div>

              <button id="btn-quick-draft-hero" class="sanctum-btn sanctum-btn--primary" type="button" style="margin-top: 6px;">
                使用 ${hero.name} 立即出战
              </button>
            </div>
          </aside>
        </section>

        <footer class="lobby-footer">
          <span>Web 3D 实时引擎 · Three.js + TypeScript · 支持键鼠与触屏虚拟摇杆双端操作</span>
          <span>6 位英雄 · 18 件装备 · 24 项局内技能进化 · 220m 规范大峡谷</span>
        </footer>

        ${this.codexOpen ? this.renderCodexModal() : ''}
      </main>
    `;

    this.bindEvents();
  }

  private renderCodexModal(): string {
    return `
      <div class="modal-backdrop" id="codex-modal">
        <div class="modal-window sanctum-panel">
          <div class="modal-header">
            <h2>圣殿英雄与进化图鉴</h2>
            <button id="btn-close-codex" class="sanctum-btn" type="button">关闭</button>
          </div>
          <div class="modal-body" style="display: grid; gap: 16px;">
            ${HEROES.map(
              (h) => `
              <div class="sanctum-panel" style="padding: 14px; border-radius: 6px; display: grid; grid-template-columns: 96px 1fr; gap: 14px; align-items: start;">
                <img src="${getCachedAssetUrl(h.portrait)}" alt="${h.name}" style="width: 96px; height: 96px; object-fit: cover; border-radius: 6px; border: 1px solid var(--gold-sanctum);" />
                <div>
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <strong style="font-size:16px; color:var(--gold-bright);">${h.name} · ${h.title}</strong>
                    <span style="font-size:12px; color:var(--order-sapphire);">${h.roleLabel} · 射程 ${h.attackRange}m</span>
                  </div>
                  <p style="margin:0 0 8px; font-size:12px; color:var(--text-ash);"><strong>被动【${h.passive.name}】：</strong>${h.passive.description}</p>
                  <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px;">
                    ${h.skills
                      .map(
                        (sk, i) => `
                        <div style="background:hsla(218,24%,10%,0.78); padding:8px; border-radius:6px; font-size:11px; display:flex; gap:8px; align-items:flex-start;">
                          <div class="skill-icon-box" style="width:30px; height:30px;">${getSkillSvg(sk.id)}</div>
                          <div>
                            <strong style="color:var(--text-ivory); display:block;">${i + 1}技能 ${sk.name} (${sk.cooldown}s)</strong>
                            <span style="color:var(--text-ash);">${sk.description}</span>
                          </div>
                        </div>
                      `
                      )
                      .join('')}
                  </div>
                  <div style="font-size:11px; color:var(--gold-sanctum);">
                    <strong>Lv.4 觉醒：</strong>${h.evolutions[0][0].name} / ${h.evolutions[0][1].name} &nbsp;|&nbsp;
                    <strong>Lv.8 终极觉醒：</strong>${h.evolutions[1][0].name} / ${h.evolutions[1][1].name}
                  </div>
                </div>
              </div>
            `
            ).join('')}
          </div>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    this.root.querySelector('#btn-mode-standard')?.addEventListener('click', () => {
      this.callbacks.onSelectMode('STANDARD');
    });
    this.root.querySelector('#btn-mode-awakening')?.addEventListener('click', () => {
      this.callbacks.onSelectMode('AWAKENING');
    });
    this.root.querySelector('#btn-mode-practice')?.addEventListener('click', () => {
      this.callbacks.onSelectMode('PRACTICE');
    });
    this.root.querySelector('#btn-quick-draft-hero')?.addEventListener('click', () => {
      this.callbacks.onSelectMode('STANDARD', this.activeHeroId);
    });

    this.root.querySelector('#btn-lobby-control')?.addEventListener('click', () => {
      this.cycleControlScheme();
    });

    this.root.querySelector('#btn-lobby-mute')?.addEventListener('click', () => {
      this.muted = this.callbacks.onToggleMute();
      this.render();
    });

    this.root.querySelector('#btn-open-codex')?.addEventListener('click', () => {
      this.codexOpen = true;
      this.render();
    });

    this.root.querySelector('#btn-close-codex')?.addEventListener('click', () => {
      this.codexOpen = false;
      this.render();
    });

    for (const h of HEROES) {
      this.root.querySelector(`#showcase-hero-${h.id}`)?.addEventListener('click', () => {
        this.activeHeroId = h.id;
        this.render();
      });
    }
  }
}
