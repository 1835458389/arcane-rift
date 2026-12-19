import type { BattleSpellId, ItemCategory } from '../types/game';

function wrapSvg(bgTop: string, bgBot: string, inner: string, glowColor = '#f3d078'): string {
  return `<svg viewBox="0 0 64 64" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg-${bgTop.slice(1)}-${bgBot.slice(1)}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgTop}" />
        <stop offset="100%" stop-color="${bgBot}" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="10" fill="url(#bg-${bgTop.slice(1)}-${bgBot.slice(1)})" />
    <rect x="2.5" y="2.5" width="59" height="59" rx="8" fill="none" stroke="${glowColor}" stroke-opacity="0.45" stroke-width="1.5" />
    ${inner}
  </svg>`;
}

export function getSkillSvg(skillId: string): string {
  switch (skillId) {
    // Valen
    case 'valen-q':
      return wrapSvg('#3b2810', '#1c1409', `
        <path d="M12 44 L36 16 L50 28 L26 52 Z" fill="#f59e0b" opacity="0.35"/>
        <path d="M18 18 L44 18 L48 34 C46 46 31 53 31 53 C31 53 16 46 14 34 Z" fill="#d4a442" stroke="#fef08a" stroke-width="2"/>
        <path d="M31 23 L31 46 M22 33 L40 33" stroke="#1e293b" stroke-width="3.5" stroke-linecap="round"/>
      `, '#fbbf24');
    case 'valen-w':
      return wrapSvg('#3c240c', '#1c1108', `
        <ellipse cx="32" cy="46" rx="22" ry="8" fill="none" stroke="#fbbf24" stroke-width="2.5"/>
        <ellipse cx="32" cy="46" rx="13" ry="5" fill="#f59e0b" opacity="0.4"/>
        <path d="M32 10 L36 32 L32 45 L28 32 Z" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.5"/>
        <path d="M22 28 L42 28" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
      `, '#f59e0b');
    case 'valen-r':
      return wrapSvg('#4a310b', '#171108', `
        <circle cx="32" cy="36" r="21" fill="#fbbf24" fill-opacity="0.18" stroke="#fde047" stroke-width="2" stroke-dasharray="6 3"/>
        <path d="M32 8 L37 30 L32 52 L27 30 Z" fill="#fef08a" stroke="#d97706" stroke-width="1.5"/>
        <path d="M18 26 L46 26" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
        <path d="M12 46 Q32 56 52 46" fill="none" stroke="#60a5fa" stroke-width="2.5"/>
      `, '#fde047');

    // Morgath
    case 'morgath-q':
      return wrapSvg('#3b1014', '#14090d', `
        <path d="M12 50 Q26 24 50 12" fill="none" stroke="#ef4444" stroke-width="4" stroke-dasharray="4 3"/>
        <path d="M26 42 L50 14 L42 36 Z" fill="#fca5a5" stroke="#ef4444" stroke-width="1.5"/>
        <circle cx="18" cy="44" r="6" fill="#7f1d1d" stroke="#f87171" stroke-width="1.5"/>
      `, '#ef4444');
    case 'morgath-w':
      return wrapSvg('#361015', '#15080b', `
        <path d="M32 48 L12 18 L20 14 Z" fill="#f87171"/>
        <path d="M32 48 L32 10 L38 14 Z" fill="#fecaca"/>
        <path d="M32 48 L52 18 L44 14 Z" fill="#f87171"/>
        <circle cx="32" cy="48" r="6" fill="#dc2626" stroke="#fca5a5" stroke-width="1.5"/>
      `, '#f87171');
    case 'morgath-r':
      return wrapSvg('#450a14', '#120509', `
        <path d="M12 16 L52 48 M52 16 L12 48 M32 10 L32 54" stroke="#ef4444" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M16 18 L48 46 M48 18 L16 46" stroke="#fecaca" stroke-width="1.6"/>
        <circle cx="32" cy="32" r="16" fill="none" stroke="#f97316" stroke-width="2" stroke-dasharray="5 4"/>
      `, '#fb7185');

    // Seraphina
    case 'seraphina-q':
      return wrapSvg('#0d2c4a', '#091526', `
        <path d="M10 46 L52 14" stroke="#38bdf8" stroke-width="8" stroke-linecap="round" opacity="0.45"/>
        <path d="M10 46 L52 14" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round"/>
        <polygon points="48,10 53,16 46,20 42,14" fill="#fde047"/>
        <circle cx="16" cy="42" r="6" fill="#38bdf8"/>
      `, '#38bdf8');
    case 'seraphina-w':
      return wrapSvg('#0e2244', '#080e1f', `
        <circle cx="32" cy="32" r="20" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="8 4"/>
        <circle cx="32" cy="32" r="13" fill="none" stroke="#7dd3fc" stroke-width="2"/>
        <circle cx="32" cy="32" r="6" fill="#020617" stroke="#bae6fd" stroke-width="2"/>
      `, '#60a5fa');
    case 'seraphina-r':
      return wrapSvg('#142a4f', '#0b1024', `
        <circle cx="36" cy="26" r="14" fill="#38bdf8" stroke="#fef08a" stroke-width="2.5"/>
        <path d="M12 52 L28 36 M22 14 L10 26 M48 42 L36 54" stroke="#7dd3fc" stroke-width="3" stroke-linecap="round"/>
        <ellipse cx="32" cy="48" rx="20" ry="7" fill="none" stroke="#fde047" stroke-width="2"/>
      `, '#7dd3fc');

    // Kaelen
    case 'kaelen-q':
      return wrapSvg('#421d0c', '#180c07', `
        <path d="M12 50 L48 16" stroke="#fb923c" stroke-width="4" stroke-linecap="round"/>
        <polygon points="52,12 40,14 48,24" fill="#fef08a" stroke="#ea580c" stroke-width="1.5"/>
        <path d="M16 32 Q32 32 32 48" fill="none" stroke="#fdba74" stroke-width="2.5"/>
      `, '#fb923c');
    case 'kaelen-w':
      return wrapSvg('#361b0b', '#140c08', `
        <path d="M16 36 C16 18 46 18 48 34 C49 44 38 50 28 48" fill="none" stroke="#fbbf24" stroke-width="3.5" stroke-linecap="round"/>
        <polygon points="24,48 34,42 32,53" fill="#fde047"/>
        <circle cx="32" cy="33" r="6" fill="#ea580c" stroke="#fed7aa" stroke-width="1.5"/>
      `, '#f59e0b');
    case 'kaelen-r':
      return wrapSvg('#47190a', '#160906', `
        <path d="M18 12 L18 44 M32 8 L32 48 M46 12 L46 44" stroke="#fdba74" stroke-width="3" stroke-linecap="round"/>
        <polygon points="18,48 13,39 23,39" fill="#f97316"/>
        <polygon points="32,52 27,43 37,43" fill="#fef08a"/>
        <polygon points="46,48 41,39 51,39" fill="#f97316"/>
      `, '#f97316');

    // Aurelia
    case 'aurelia-q':
      return wrapSvg('#3b3311', '#14191f', `
        <circle cx="32" cy="32" r="14" fill="#fde047" fill-opacity="0.35" stroke="#fef08a" stroke-width="2.5"/>
        <circle cx="32" cy="32" r="7" fill="#fef9c3"/>
        <path d="M32 10 L32 16 M32 48 L32 54 M10 32 L16 32 M48 32 L54 32" stroke="#fde047" stroke-width="3" stroke-linecap="round"/>
      `, '#fde047');
    case 'aurelia-w':
      return wrapSvg('#2b3314', '#101820', `
        <path d="M32 12 L48 20 L48 36 C48 46 32 52 32 52 C32 52 16 46 16 36 L16 20 Z" fill="#fef08a" fill-opacity="0.25" stroke="#fde047" stroke-width="2.5"/>
        <path d="M25 32 L30 37 L40 26" fill="none" stroke="#4ade80" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      `, '#bef264');
    case 'aurelia-r':
      return wrapSvg('#443810', '#121822', `
        <path d="M32 36 C24 22 10 20 12 34 C14 44 26 46 32 40 C38 46 50 44 52 34 C54 20 40 22 32 36 Z" fill="#fef08a" stroke="#eab308" stroke-width="2"/>
        <circle cx="32" cy="18" r="6" fill="none" stroke="#fef9c3" stroke-width="2.5"/>
        <ellipse cx="32" cy="50" rx="18" ry="5" fill="none" stroke="#67e8f9" stroke-width="2"/>
      `, '#fef08a');

    // Lingxiao
    case 'lingxiao-q':
      return wrapSvg('#0f3842', '#0b1824', `
        <path d="M14 48 L48 14" stroke="#5eead4" stroke-width="4" stroke-linecap="round"/>
        <path d="M16 26 L38 48" stroke="#facc15" stroke-width="3" stroke-linecap="round"/>
        <path d="M26 14 L50 38" stroke="#99f6e4" stroke-width="3" stroke-linecap="round"/>
        <circle cx="48" cy="14" r="4" fill="#fef08a"/>
      `, '#2dd4bf');
    case 'lingxiao-w':
      return wrapSvg('#103647', '#0b1521', `
        <circle cx="32" cy="32" r="19" fill="none" stroke="#2dd4bf" stroke-width="3" stroke-dasharray="10 5"/>
        <path d="M32 10 L35 28 L32 54 L29 28 Z" fill="#fef08a"/>
        <path d="M12 32 L52 32" stroke="#99f6e4" stroke-width="2.5" stroke-linecap="round"/>
      `, '#5eead4');
    case 'lingxiao-r':
    default:
      return wrapSvg('#113b47', '#0b1626', `
        <path d="M20 10 L20 42 M32 6 L32 48 M44 10 L44 42" stroke="#5eead4" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M15 20 L25 20 M27 16 L37 16 M39 20 L49 20" stroke="#facc15" stroke-width="2.5" stroke-linecap="round"/>
        <ellipse cx="32" cy="50" rx="20" ry="6" fill="#2dd4bf" fill-opacity="0.3" stroke="#99f6e4" stroke-width="2"/>
      `, '#2dd4bf');
  }
}

export function getPassiveSvg(heroId: string): string {
  const colors: Record<string, string> = {
    valen: '#f59e0b',
    morgath: '#ef4444',
    seraphina: '#38bdf8',
    kaelen: '#fb923c',
    aurelia: '#fde047',
    lingxiao: '#2dd4bf',
  };
  const col = colors[heroId] ?? '#d4a442';
  return wrapSvg('#1e2636', '#0f141e', `
    <polygon points="32,10 50,24 44,48 20,48 14,24" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2"/>
    <circle cx="32" cy="31" r="8" fill="${col}"/>
  `, col);
}

export function getSpellSvg(spellId: BattleSpellId): string {
  switch (spellId) {
    case 'FLASH':
      return wrapSvg('#3d3410', '#161409', `
        <polygon points="36,8 18,34 31,34 26,56 46,28 33,28" fill="#fef08a" stroke="#eab308" stroke-width="1.5"/>
      `, '#fde047');
    case 'HASTE':
      return wrapSvg('#123640', '#0a1620', `
        <path d="M12 38 Q26 16 50 22 Q34 30 44 46 Q24 42 12 38 Z" fill="#67e8f9" stroke="#06b6d4" stroke-width="1.5"/>
      `, '#22d3ee');
    case 'SMITE':
      return wrapSvg('#40170e', '#170a08', `
        <path d="M36 8 L22 30 L32 30 L26 56 L44 26 L34 26 Z" fill="#fb923c" stroke="#facc15" stroke-width="1.5"/>
      `, '#f97316');
    case 'HEAL':
    default:
      return wrapSvg('#113b27', '#091a12', `
        <rect x="27" y="14" width="10" height="36" rx="3" fill="#4ade80"/>
        <rect x="14" y="27" width="36" height="10" rx="3" fill="#4ade80"/>
      `, '#4ade80');
  }
}

export function getUtilitySvg(kind: 'RECALL' | 'FLASK' | 'TELEPORT'): string {
  if (kind === 'RECALL') {
    return wrapSvg('#142a45', '#0a1220', `
      <ellipse cx="32" cy="46" rx="18" ry="6" fill="none" stroke="#38bdf8" stroke-width="2.5"/>
      <path d="M24 44 L32 14 L40 44" fill="#38bdf8" fill-opacity="0.3" stroke="#bae6fd" stroke-width="2"/>
    `, '#38bdf8');
  }
  if (kind === 'FLASK') {
    return wrapSvg('#113b27', '#081b12', `
      <path d="M26 14 L38 14 L36 24 L46 38 C48 45 43 52 32 52 C21 52 16 45 18 38 L28 24 Z" fill="#22c55e" fill-opacity="0.45" stroke="#86efac" stroke-width="2"/>
      <rect x="28" y="10" width="8" height="4" rx="1" fill="#fde047"/>
    `, '#4ade80');
  }
  return wrapSvg('#1c2a4a', '#0c1124', `
    <circle cx="32" cy="32" r="18" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="7 4"/>
    <circle cx="32" cy="32" r="9" fill="#facc15" fill-opacity="0.7"/>
  `, '#38bdf8');
}

export function getItemSvg(itemId: string, category: ItemCategory): string {
  const catColors: Record<ItemCategory, [string, string, string]> = {
    WEAPON: ['#421a12', '#190b09', '#fb923c'],
    ARCANE: ['#122b4a', '#091426', '#38bdf8'],
    ARMOR: ['#362c14', '#16130a', '#fbbf24'],
    BOOTS: ['#14382c', '#091814', '#4ade80'],
  };
  const [top, bot, accent] = catColors[category];

  if (category === 'BOOTS') {
    return wrapSvg(top, bot, `
      <path d="M18 18 L30 18 L30 36 L48 38 L48 48 L18 48 Z" fill="${accent}" fill-opacity="0.82" stroke="#fef08a" stroke-width="1.5"/>
      <path d="M14 24 Q20 18 28 22" fill="none" stroke="#fef08a" stroke-width="2"/>
    `, accent);
  }
  if (category === 'ARMOR') {
    const isRevive = itemId.includes('phoenix');
    return wrapSvg(top, bot, `
      <path d="M18 16 L32 12 L46 16 L44 38 L32 52 L20 38 Z" fill="${isRevive ? '#f97316' : accent}" fill-opacity="0.72" stroke="#fef3c7" stroke-width="2"/>
      <circle cx="32" cy="30" r="6" fill="#fef08a"/>
    `, accent);
  }
  if (category === 'ARCANE') {
    const isCrown = itemId.includes('crown');
    if (isCrown) {
      return wrapSvg(top, bot, `
        <path d="M14 44 L18 20 L28 32 L32 14 L36 32 L46 20 L50 44 Z" fill="#facc15" stroke="#fef08a" stroke-width="1.5"/>
        <circle cx="32" cy="36" r="4" fill="#38bdf8"/>
      `, '#fbbf24');
    }
    return wrapSvg(top, bot, `
      <path d="M18 16 L46 16 L46 48 L18 48 Z" fill="${accent}" fill-opacity="0.35" stroke="#7dd3fc" stroke-width="2"/>
      <circle cx="32" cy="32" r="8" fill="#bae6fd"/>
      <path d="M24 16 L24 48" stroke="#fde047" stroke-width="2"/>
    `, accent);
  }
  // WEAPON
  if (itemId.includes('bow')) {
    return wrapSvg(top, bot, `
      <path d="M16 44 Q18 16 48 16" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
      <line x1="16" y1="44" x2="48" y2="16" stroke="#e2e8f0" stroke-width="1.5"/>
      <path d="M20 44 L48 16" stroke="#fef08a" stroke-width="3"/>
    `, accent);
  }
  return wrapSvg(top, bot, `
    <path d="M16 48 L48 16" stroke="#f8fafc" stroke-width="5" stroke-linecap="round"/>
    <path d="M16 48 L48 16" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M18 36 L28 46" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
  `, accent);
}
