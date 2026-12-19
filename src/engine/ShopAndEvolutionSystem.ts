import { HERO_BY_ID } from '../data/heroes';
import { ITEM_BY_ID, ITEMS } from '../data/items';
import type { HeroRuntimeState, ItemDefinition, SkillEvolutionOption } from '../types/game';
import { recalculateHeroStats } from './CombatSystem';

export interface ItemPurchaseCostInfo {
  netCost: number;
  consumedIndices: number[];
}

export function getEffectiveItemCost(
  hero: HeroRuntimeState,
  item: ItemDefinition
): ItemPurchaseCostInfo {
  let discount = 0;
  const consumedIndices: number[] = [];
  const tempItems = [...hero.items];

  for (const compId of item.buildsFrom) {
    const idx = tempItems.findIndex((ownedId, i) => ownedId === compId && !consumedIndices.includes(i));
    if (idx !== -1) {
      const compItem = ITEM_BY_ID[compId];
      if (compItem) {
        discount += compItem.cost;
        consumedIndices.push(idx);
      }
    }
  }

  return {
    netCost: Math.max(0, item.cost - discount),
    consumedIndices,
  };
}

export function canBuyItem(
  hero: HeroRuntimeState,
  itemId: string
): { allowed: boolean; reason?: string; netCost: number } {
  const item = ITEM_BY_ID[itemId];
  if (!item) return { allowed: false, reason: '装备不存在', netCost: 0 };

  // Prevent duplicate boots or duplicate tier-3 items
  if (item.category === 'BOOTS' && item.tier === 2) {
    const hasTier2Boots = hero.items.some((id) => {
      const owned = ITEM_BY_ID[id];
      return owned?.category === 'BOOTS' && owned.tier === 2;
    });
    if (hasTier2Boots) return { allowed: false, reason: '已拥有高阶战靴', netCost: item.cost };
  }
  if (item.tier === 3 && hero.items.includes(item.id)) {
    return { allowed: false, reason: '唯一传说装备不可重复购买', netCost: item.cost };
  }

  const { netCost, consumedIndices } = getEffectiveItemCost(hero, item);
  if (hero.gold < netCost) {
    return { allowed: false, reason: '金币不足', netCost };
  }

  const finalSlotCount = hero.items.length - consumedIndices.length + 1;
  if (finalSlotCount > 6) {
    return { allowed: false, reason: '装备栏已满 (最多 6 件)', netCost };
  }

  return { allowed: true, netCost };
}

export function buyItem(
  hero: HeroRuntimeState,
  itemId: string,
  drakeStacks = 0
): { success: boolean; reason?: string; netCost: number } {
  const check = canBuyItem(hero, itemId);
  if (!check.allowed) {
    return { success: false, reason: check.reason, netCost: check.netCost };
  }

  const item = ITEM_BY_ID[itemId]!;
  const { netCost, consumedIndices } = getEffectiveItemCost(hero, item);

  hero.gold -= netCost;
  // Remove consumed component slots descending so indices stay valid
  const sortedDesc = [...consumedIndices].sort((a, b) => b - a);
  for (const idx of sortedDesc) {
    hero.items.splice(idx, 1);
  }
  hero.items.push(item.id);
  recalculateHeroStats(hero, drakeStacks);

  return { success: true, netCost };
}

export function sellItem(hero: HeroRuntimeState, slotIndex: number, drakeStacks = 0): number {
  if (slotIndex < 0 || slotIndex >= hero.items.length) return 0;
  const itemId = hero.items[slotIndex];
  const item = ITEM_BY_ID[itemId];
  hero.items.splice(slotIndex, 1);
  const refund = item ? Math.round(item.cost * 0.6) : 0;
  hero.gold += refund;
  recalculateHeroStats(hero, drakeStacks);
  return refund;
}

export interface QuickBuySuggestion {
  item: ItemDefinition;
  netCost: number;
  affordable: boolean;
}

export function getQuickBuyRecommendations(hero: HeroRuntimeState): QuickBuySuggestion[] {
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return [];

  const suggestions: QuickBuySuggestion[] = [];
  const seen = new Set<string>();

  for (const targetId of def.recommendedItems) {
    if (hero.items.includes(targetId)) continue;
    const targetItem = ITEM_BY_ID[targetId];
    if (!targetItem) continue;

    // Check whole item first
    const wholeCost = getEffectiveItemCost(hero, targetItem);
    const slotCountAfter = hero.items.length - wholeCost.consumedIndices.length + 1;
    if (slotCountAfter <= 6 && !seen.has(targetItem.id)) {
      seen.add(targetItem.id);
      suggestions.push({
        item: targetItem,
        netCost: wholeCost.netCost,
        affordable: hero.gold >= wholeCost.netCost,
      });
    }

    // Also offer missing affordable tier-1 sub-components if space allows
    for (const compId of targetItem.buildsFrom) {
      if (hero.items.includes(compId) || seen.has(compId)) continue;
      if (hero.items.length >= 6) continue;
      const compItem = ITEM_BY_ID[compId];
      if (!compItem) continue;
      seen.add(compItem.id);
      suggestions.push({
        item: compItem,
        netCost: compItem.cost,
        affordable: hero.gold >= compItem.cost,
      });
    }

    if (suggestions.length >= 4) break;
  }

  // Prioritize affordable suggestions first, limit to 2 compact HUD cards
  suggestions.sort((a, b) => {
    if (a.affordable !== b.affordable) return a.affordable ? -1 : 1;
    return a.netCost - b.netCost;
  });

  return suggestions.slice(0, 2);
}

export function getAvailableEvolutionOptions(
  hero: HeroRuntimeState
): [SkillEvolutionOption, SkillEvolutionOption] | null {
  if (hero.pendingEvolutionTier === null) return null;
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return null;
  return hero.pendingEvolutionTier === 1 ? def.evolutions[0] : def.evolutions[1];
}

export function selectEvolution(
  hero: HeroRuntimeState,
  optionIndex: 0 | 1,
  drakeStacks = 0
): SkillEvolutionOption | null {
  const tier = hero.pendingEvolutionTier;
  if (tier === null) return null;
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return null;

  const pair = tier === 1 ? def.evolutions[0] : def.evolutions[1];
  const chosen = pair[optionIndex];
  const slotIdx = tier === 1 ? 0 : 1;
  if (hero.chosenEvolutions[slotIdx]) return null;

  hero.chosenEvolutions[slotIdx] = chosen;
  hero.pendingEvolutionTier = null;

  // If hero already reached Lv.8 while Tier 1 was pending, immediately unlock Tier 2
  if (tier === 1 && hero.level >= 8 && !hero.chosenEvolutions[1]) {
    hero.pendingEvolutionTier = 2;
  }

  recalculateHeroStats(hero, drakeStacks);
  return chosen;
}

export function getEffectiveSkillCooldown(hero: HeroRuntimeState, skillIndex: 0 | 1 | 2): number {
  const def = HERO_BY_ID[hero.definitionId];
  if (!def) return 6;
  const baseCd = def.skills[skillIndex].cooldown;
  let scale = 1.0;
  for (const evo of hero.chosenEvolutions) {
    if (evo && evo.skillIndex === skillIndex && evo.modifiers.cooldownScale) {
      scale *= evo.modifiers.cooldownScale;
    }
  }
  return Math.max(1.2, baseCd * scale * (1 - hero.stats.cooldownReduction));
}

export function getAllShopItems(): ItemDefinition[] {
  return ITEMS;
}
