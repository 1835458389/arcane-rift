import { getCachedAssetUrl } from '../data/assetCache';
import { HEROES, HERO_BY_ID } from '../data/heroes';
import { BATTLE_SPELLS } from '../data/mapConfig';
import { buildBalancedTeam } from '../engine/TacticalAISystem';
import type { BattleSpellId, DraftSlot, GameMode, HeroRole } from '../types/game';
import { getSkillSvg, getSpellSvg } from './SkillIcons';

export interface DraftCallbacks {
  onBack: () => void;
  onStartMatch: (slots: DraftSlot[], mode: GameMode) => void;
}

const ROLE_FILTERS: Array<{ key: 'ALL' | HeroRole; label: string }> = [
  { key: 'ALL', label: '全部英雄' },
  { key: 'WARRIOR', label: '战士/坦克' },
  { key: 'ASSASSIN', label: '刺客/打野' },
  { key: 'MAGE', label: '爆发法师' },
  { key: 'MARKSMAN', label: '持续射手' },
  { key: 'SUPPORT', label: '辅助保护' },
];

export class DraftScreen {
  private readonly root: HTMLElement;
  private readonly mode: GameMode;
  private readonly callbacks: DraftCallbacks;

  private selectedHeroId: string;
  private selectedSpell: BattleSpellId = 'FLASH';
  private roleFilter: 'ALL' | HeroRole = 'ALL';

  constructor(
    root: HTMLElement,
    mode: GameMode,
    preselectedHeroId: string | undefined,
    callbacks: DraftCallbacks
  ) {
    this.root = root;
    this.mode = mode;
    this.selectedHeroId = preselectedHeroId ?? HEROES[HEROES.length - 1].id;
    this.callbacks = callbacks;
    this.render();
  }

  private render(): void {
    const slots = buildBalancedTeam(this.selectedHeroId, this.selectedSpell, 'ORDER');
    const orderSlots = slots.filter((s) => s.team === 'ORDER');
    const abyssSlots = slots.filter((s) => s.team === 'ABYSS');
    const hero = HERO_BY_ID[this.selectedHeroId] ?? HEROES[0];
    const filteredHeroes =
      this.roleFilter === 'ALL' ? HEROES : HEROES.filter((h) => h.role === this.roleFilter);

    const modeTitle =
      this.mode === 'AWAKENING'
        ? '5v5 极速觉醒乱斗 · 战前圣契备战'
        : this.mode === 'PRACTICE'
          ? '英雄试炼训练营 · 自由选人'
          : '5v5 裂谷标准对战 · 圣殿选人 BP';

    this.root.innerHTML = `
      <main class="draft-screen">
        <header class="draft-header">
          <div class="draft-title-group">
            <h2>${modeTitle}</h2>
            <p>AI 队友与敌方阵营已按分路职责智能补齐，确认英雄与战技后即可降临奥术裂谷</p>
          </div>
          <button id="btn-draft-back" class="sanctum-btn" type="button">返回主大厅</button>
        </header>

        <section class="draft-layout">
          <div class="team-column">
            <div class="team-heading team-heading--order">破晓圣堂 (我方)</div>
            ${orderSlots
              .map((s) => {
                const hd = HERO_BY_ID[s.heroId]!;
                return `
                <div class="roster-slot ${s.isPlayer ? 'roster-slot--player' : ''}">
                  <img src="${getCachedAssetUrl(hd.portrait)}" alt="${hd.name}" />
                  <div class="roster-info">
                    <div class="roster-name">${s.displayName}</div>
                    <div class="roster-meta">${s.lane} 分路 · ${BATTLE_SPELLS[s.battleSpell].name}</div>
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>

          <div class="draft-center sanctum-panel">
            <div class="role-filter-bar">
              ${ROLE_FILTERS.map(
                (rf) => `
                <button
                  id="filter-role-${rf.key}"
                  class="filter-tab ${this.roleFilter === rf.key ? 'is-active' : ''}"
                  type="button"
                >
                  ${rf.label}
                </button>
              `
              ).join('')}
            </div>

            <div class="draft-hero-grid">
              ${filteredHeroes
                .map(
                  (h) => `
                  <button
                    id="draft-hero-${h.id}"
                    class="draft-hero-card ${h.id === hero.id ? 'is-selected' : ''}"
                    type="button"
                  >
                    <img src="${getCachedAssetUrl(h.portrait)}" alt="${h.name}" />
                    <div class="draft-hero-caption">
                      <strong>${h.name}</strong>
                      <span>${h.roleLabel}</span>
                    </div>
                  </button>
                `
                )
                .join('')}
            </div>

            <div class="draft-detail-box">
              <div>
                <div style="display:flex; align-items:baseline; gap:10px; margin-bottom:6px;">
                  <strong style="font-size:18px; color:var(--gold-bright);">${hero.name} · ${hero.title}</strong>
                  <span style="font-size:12px; color:var(--order-sapphire);">推荐 ${hero.recommendedLane} 路</span>
                </div>
                <p style="margin:0 0 8px; font-size:12px; color:var(--text-ash);">
                  <strong>被动【${hero.passive.name}】：</strong>${hero.passive.description}
                </p>
                <div style="display:grid; gap:6px; font-size:12px;">
                  ${hero.skills
                    .map(
                      (sk, idx) => `
                      <div style="padding:7px 9px; background:hsla(218,24%,10%,0.78); border-radius:6px; display:flex; align-items:flex-start; gap:8px;">
                        <div class="skill-icon-box" style="width:32px; height:32px;">${getSkillSvg(sk.id)}</div>
                        <div>
                          <strong style="color:var(--gold-sanctum);">${idx + 1}技能 ${sk.name}：</strong>
                          <span style="color:var(--text-ash);">${sk.description}</span>
                        </div>
                      </div>
                    `
                    )
                    .join('')}
                </div>
              </div>

              <div>
                <div style="font-size:13px; font-weight:800; color:var(--gold-bright); margin-bottom:8px;">
                  携带圣殿战技 (键位 D / F)
                </div>
                <div class="spell-picker">
                  ${(Object.keys(BATTLE_SPELLS) as BattleSpellId[])
                    .map((spId) => {
                      const sp = BATTLE_SPELLS[spId];
                      return `
                      <button
                        id="spell-${sp.id}"
                        class="spell-option ${this.selectedSpell === sp.id ? 'is-active' : ''}"
                        type="button"
                      >
                        <div class="skill-icon-box" style="width:30px; height:30px;">${getSpellSvg(sp.id)}</div>
                        <div>
                          <strong>${sp.name} (${sp.cooldown}s)</strong>
                          <span>${sp.description}</span>
                        </div>
                      </button>
                    `;
                    })
                    .join('')}
                </div>
              </div>
            </div>
          </div>

          <div class="team-column">
            <div class="team-heading team-heading--abyss">深渊契约 (敌方)</div>
            ${abyssSlots
              .map((s) => {
                const hd = HERO_BY_ID[s.heroId]!;
                return `
                <div class="roster-slot">
                  <img src="${getCachedAssetUrl(hd.portrait)}" alt="${hd.name}" />
                  <div class="roster-info">
                    <div class="roster-name">${s.displayName}</div>
                    <div class="roster-meta">${s.lane} 分路 · ${BATTLE_SPELLS[s.battleSpell].name}</div>
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </section>

        <footer class="draft-footer">
          <div style="font-size:13px; color:var(--text-ash);">
            已选圣契：<strong style="color:var(--gold-bright);">${hero.name}·${hero.title}</strong> &nbsp;|&nbsp; 战技：<strong>${BATTLE_SPELLS[this.selectedSpell].name}</strong>
          </div>
          <button id="btn-lock-hero" class="sanctum-btn sanctum-btn--primary" type="button" style="padding: 12px 32px; font-size: 15px;">
            锁定圣契 · 进入裂谷
          </button>
        </footer>
      </main>
    `;

    this.bindEvents(slots);
  }

  private bindEvents(slots: DraftSlot[]): void {
    this.root.querySelector('#btn-draft-back')?.addEventListener('click', () => {
      this.callbacks.onBack();
    });

    this.root.querySelector('#btn-lock-hero')?.addEventListener('click', () => {
      this.callbacks.onStartMatch(slots, this.mode);
    });

    for (const rf of ROLE_FILTERS) {
      this.root.querySelector(`#filter-role-${rf.key}`)?.addEventListener('click', () => {
        this.roleFilter = rf.key;
        this.render();
      });
    }

    for (const h of HEROES) {
      this.root.querySelector(`#draft-hero-${h.id}`)?.addEventListener('click', () => {
        this.selectedHeroId = h.id;
        this.render();
      });
    }

    for (const spId of Object.keys(BATTLE_SPELLS) as BattleSpellId[]) {
      this.root.querySelector(`#spell-${spId}`)?.addEventListener('click', () => {
        this.selectedSpell = spId;
        this.render();
      });
    }
  }
}
