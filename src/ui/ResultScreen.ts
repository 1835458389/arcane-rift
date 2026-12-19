import { getCachedAssetUrl } from '../data/assetCache';
import { HERO_BY_ID } from '../data/heroes';
import { ITEM_BY_ID } from '../data/items';
import type { MatchSummary } from '../types/game';
import { getItemSvg } from './SkillIcons';

export interface ResultCallbacks {
  onPlayAgain: () => void;
  onBackToLobby: () => void;
}

export class ResultScreen {
  private readonly root: HTMLElement;
  private readonly summary: MatchSummary;
  private readonly callbacks: ResultCallbacks;

  constructor(root: HTMLElement, summary: MatchSummary, callbacks: ResultCallbacks) {
    this.root = root;
    this.summary = summary;
    this.callbacks = callbacks;
    this.render();
  }

  private render(): void {
    const isVictory = this.summary.winner === 'ORDER';
    const mins = Math.floor(this.summary.duration / 60);
    const secs = Math.floor(this.summary.duration % 60);
    const maxDmg = Math.max(1, ...this.summary.players.map((p) => p.damageDealt));

    this.root.innerHTML = `
      <main class="result-screen">
        <header class="result-hero-banner">
          <div class="result-verdict ${isVictory ? 'result-verdict--victory' : 'result-verdict--defeat'}">
            ${isVictory ? 'VICTORY · 圣殿凯旋' : 'DEFEAT · 裂谷惜败'}
          </div>
          <div style="font-size:14px; color:var(--text-ash); margin-top:6px;">
            对局时长 ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} &nbsp;|&nbsp;
            <span style="color:var(--order-sapphire); font-weight:700;">破晓圣堂 ${this.summary.orderKills} 杀 (${this.summary.orderGold}g)</span>
            &nbsp;vs&nbsp;
            <span style="color:var(--abyss-crimson); font-weight:700;">深渊契约 ${this.summary.abyssKills} 杀 (${this.summary.abyssGold}g)</span>
          </div>
        </header>

        <section class="sanctum-panel" style="margin: 18px auto; width: min(1160px, 100%); border-radius: 8px; padding: 16px; overflow-x: auto;">
          <table class="scoreboard-table">
            <thead>
              <tr>
                <th>英雄 / 玩家</th>
                <th>等级与奥术进化</th>
                <th>K / D / A</th>
                <th>经济 / 补兵</th>
                <th>对英雄输出</th>
                <th>承受伤害</th>
                <th>终局装备</th>
                <th>战局评分</th>
              </tr>
            </thead>
            <tbody>
              ${this.summary.players
                .map((p) => {
                  const heroDef = HERO_BY_ID[p.definitionId];
                  const teamColor = p.team === 'ORDER' ? 'var(--order-sapphire)' : 'var(--abyss-crimson)';
                  const dmgPct = Math.round((p.damageDealt / maxDmg) * 100);
                  const evoText = p.evolutions.length > 0 ? p.evolutions.join(' / ') : '未觉醒';
                  const itemsHtml =
                    p.items.length > 0
                      ? p.items
                          .map((id) => {
                            const it = ITEM_BY_ID[id];
                            return it
                              ? `<span style="display:inline-flex; align-items:center; gap:3px; padding:2px 5px; margin:2px; background:hsla(218,24%,10%,0.92); border:1px solid var(--border-subtle); border-radius:4px; font-size:10px;"><span style="width:16px; height:16px;">${getItemSvg(it.id, it.category)}</span>${it.name.slice(0, 4)}</span>`
                              : '';
                          })
                          .join('')
                      : '<span style="color:var(--text-dim)">无</span>';

                  return `
                    <tr style="${p.isPlayer ? 'background:hsla(42,48%,26%,0.22);' : ''}">
                      <td>
                        <div style="display:flex; align-items:center; gap:8px;">
                          <img src="${getCachedAssetUrl(p.portrait)}" alt="${heroDef?.name ?? p.name}" style="width:38px; height:38px; border-radius:5px; object-fit:cover; border:1px solid ${teamColor};" />
                          <div>
                            <div style="font-weight:800; color:${teamColor};">${p.name}</div>
                            <div style="font-size:11px; color:var(--text-ash);">${heroDef?.title ?? ''} · ${p.lane}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div><strong>Lv.${p.level}</strong></div>
                        <div style="font-size:11px; color:var(--gold-sanctum);">${evoText}</div>
                      </td>
                      <td style="font-weight:700;">${p.kills} / ${p.deaths} / ${p.assists}</td>
                      <td>
                        <div style="color:var(--gold-bright); font-weight:700;">${p.gold} 金</div>
                        <div style="font-size:11px; color:var(--text-ash);">${p.creepScore} 补兵</div>
                      </td>
                      <td style="min-width:130px;">
                        <div style="font-size:12px;">${p.damageDealt}</div>
                        <div style="height:5px; background:hsla(218,24%,10%,0.9); border-radius:3px; margin-top:3px;">
                          <div style="height:100%; width:${dmgPct}%; background:var(--ember-amber); border-radius:3px;"></div>
                        </div>
                      </td>
                      <td>${p.damageTaken}</td>
                      <td style="max-width:220px;">${itemsHtml}</td>
                      <td>
                        <div style="font-weight:800; font-size:14px;">${p.mvpScore}</div>
                        ${p.badges.map((b) => `<span class="mvp-badge">${b}</span>`).join(' ')}
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </section>

        <footer style="display:flex; justify-content:center; gap:16px; padding-top:8px;">
          <button id="btn-play-again" class="sanctum-btn sanctum-btn--primary" type="button">再来一局</button>
          <button id="btn-back-lobby" class="sanctum-btn" type="button">返回主大厅</button>
        </footer>
      </main>
    `;

    this.root.querySelector('#btn-play-again')?.addEventListener('click', () => {
      this.callbacks.onPlayAgain();
    });
    this.root.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
      this.callbacks.onBackToLobby();
    });
  }
}
