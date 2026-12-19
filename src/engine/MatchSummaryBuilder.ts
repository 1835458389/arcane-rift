import { HERO_BY_ID } from '../data/heroes';
import type { GameMode, HeroRuntimeState, MatchSummary, Team } from '../types/game';

export function buildMatchSummaryData(
  heroes: HeroRuntimeState[],
  winner: Team | null,
  matchTime: number,
  mode: GameMode
): MatchSummary {
  const orderHeroes = heroes.filter((h) => h.team === 'ORDER' && !h.isDummy);
  const abyssHeroes = heroes.filter((h) => h.team === 'ABYSS' && !h.isDummy);

  const orderKills = orderHeroes.reduce((sum, h) => sum + h.kills, 0);
  const abyssKills = abyssHeroes.reduce((sum, h) => sum + h.kills, 0);
  const orderGold = orderHeroes.reduce((sum, h) => sum + h.gold, 0);
  const abyssGold = abyssHeroes.reduce((sum, h) => sum + h.gold, 0);

  const totalDamage = Math.max(
    1,
    heroes.filter((h) => !h.isDummy).reduce((s, h) => s + h.damageDealt, 0)
  );

  const rows = heroes
    .filter((h) => !h.isDummy)
    .map((h) => {
      const def = HERO_BY_ID[h.definitionId]!;
      const dmgShare = h.damageDealt / totalDamage;
      const winBonus = h.team === winner ? 3.5 : 0;
      const mvpScore = Number(
        (
          h.kills * 2.8 +
          h.assists * 1.6 -
          h.deaths * 1.1 +
          dmgShare * 18 +
          h.towerDamage / 900 +
          winBonus
        ).toFixed(1)
      );
      return {
        id: h.id,
        name: h.name,
        definitionId: h.definitionId,
        portrait: def.portrait,
        team: h.team,
        lane: h.lane,
        isPlayer: h.isPlayer,
        level: h.level,
        kills: h.kills,
        deaths: h.deaths,
        assists: h.assists,
        gold: Math.round(h.gold),
        creepScore: h.creepScore,
        damageDealt: Math.round(h.damageDealt),
        damageTaken: Math.round(h.damageTaken),
        towerDamage: Math.round(h.towerDamage),
        items: [...h.items],
        evolutions: h.chosenEvolutions.filter(Boolean).map((e) => e!.name),
        mvpScore,
        badges: [] as string[],
      };
    });

  const mvp = [...rows].sort((a, b) => b.mvpScore - a.mvpScore)[0];
  const topDamage = [...rows].sort((a, b) => b.damageDealt - a.damageDealt)[0];
  const topTank = [...rows].sort((a, b) => b.damageTaken - a.damageTaken)[0];

  if (mvp) mvp.badges.push('全场 MVP');
  if (topDamage && topDamage.damageDealt > 0) topDamage.badges.push('金牌输出');
  if (topTank && topTank.damageTaken > 0) topTank.badges.push('金牌承伤');

  return {
    winner: winner ?? 'ORDER',
    duration: matchTime,
    mode,
    orderKills,
    abyssKills,
    orderGold: Math.round(orderGold),
    abyssGold: Math.round(abyssGold),
    mvpHeroId: mvp?.id ?? 'player',
    players: rows,
  };
}
