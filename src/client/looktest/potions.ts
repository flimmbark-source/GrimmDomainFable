/**
 * Herbs, potions and slots for the look test. Every pair of herbs makes
 * something, and one potion sits in each slot. `uses` is what a plain brew gives:
 * many for the basic vials, few for the special ones. A graded brew gives more.
 */
export const HERB_KINDS = ['ember', 'moss', 'bog', 'root'] as const;
export type HerbKind = (typeof HERB_KINDS)[number];
export const SLOTS = ['attack', 'blast', 'escape', 'body'] as const;
export type Slot = (typeof SLOTS)[number];
export type PotionId = 'acid' | 'frost' | 'rust' | 'fire' | 'thunder' | 'smoke' | 'tar' | 'quick' | 'heal' | 'strong';
export interface Potion { id: PotionId; name: string; slot: Slot; herbs: readonly [HerbKind, HerbKind]; uses: number; max: number; hex: string; sign: string; text: string; /** What a masterwork (S) one does better. */ star: string }

export const HERBS: Record<HerbKind, { name: string; hex: string; art: string }> = {
  ember: { name: 'Emberwort', hex: '#ff9a3a', art: '<path d="M24 45V24M24 38q-9-1-12-8M24 36q8-1 12-7" stroke="#5f9a4a" stroke-width="3" fill="none"/><path d="M24 4l5 9 9-3-4 10 6 6-10 1-6 7-6-7-10-1 6-6-4-10 9 3z" fill="#f2681e"/><circle cx="24" cy="19" r="6" fill="#ffd35a"/>' },
  moss: { name: 'Moonmoss', hex: '#7fe8b0', art: '<path d="M7 41q17 6 34 0" stroke="#3f7a58" stroke-width="4" fill="none"/><circle cx="16" cy="30" r="10" fill="#4fb487"/><circle cx="31" cy="27" r="12" fill="#6fd8a6"/><circle cx="22" cy="16" r="8" fill="#a6f5cf"/><circle cx="34" cy="23" r="3.5" fill="#e6fff2"/>' },
  bog: { name: 'Bog Bloom', hex: '#7ab4ff', art: '<path d="M24 45V20M24 32q9-3 11-10" stroke="#4f8a6a" stroke-width="3" fill="none"/><path d="M12 24q-1-18 11-19 12 1 11 19l-5-3-6 5-6-5z" fill="#4a7fe0"/><path d="M29 33q0-10 7-11 7 1 6 11l-4-2-3 3-3-3z" fill="#7ab4ff"/><circle cx="23" cy="22" r="3" fill="#dff0ff"/>' },
  root: { name: 'Trollroot', hex: '#d88a5a', art: '<path d="M24 17q-9 8-5 15-7 4-9 13M24 17q8 9 4 16 8 3 10 12M23 26q2 9 0 19" stroke="#b06a3e" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M24 18Q10 17 9 5q12 0 15 13zM24 18Q38 17 39 5 27 5 24 18z" fill="#c8323c"/>' },
};
const P = (id: PotionId, name: string, slot: Slot, a: HerbKind, b: HerbKind, uses: number, hex: string, sign: string, text: string, star: string): Potion => ({ id, name, slot, herbs: [a, b], uses, max: uses * 6, hex, sign, text, star });
export const POTIONS: Record<PotionId, Potion> = {
  acid: P('acid', 'Acid Vial', 'attack', 'ember', 'bog', 40, '#8fe03a', '<path d="M24 23q7 9 0 14-7-5 0-14z"/>', '22 damage', 'Splash hits twice as wide'),
  frost: P('frost', 'Frost Vial', 'attack', 'moss', 'bog', 30, '#8fdcff', '<path d="M24 22v16M17 26l14 8M31 26l-14 8" stroke-width="3"/>', '16 damage · slows', 'Freezes solid 1 s'),
  rust: P('rust', 'Rust Vial', 'attack', 'ember', 'root', 20, '#e0743a', '<path d="M17 24h14v7q-2 6-7 8-5-2-7-8zM25 24l-3 6 4 2-3 6" stroke-width="2.5" fill="none"/>', '34 damage · breaks shields', '+60% damage'),
  fire: P('fire', 'Firepot', 'blast', 'ember', 'ember', 2, '#ff8a2a', '<path d="M24 20q9 8 5 15-5 5-10 0-3-5 2-9 1 3 3 3 2-4 0-9z"/>', '60 damage · wide', '+50% blast'),
  thunder: P('thunder', 'Thunder Flask', 'blast', 'root', 'root', 1, '#ffe04a', '<path d="M27 20l-9 11h6l-3 9 9-12h-6z"/>', '30 damage · stuns 2.5 s', 'Stuns 4.5 s'),
  smoke: P('smoke', 'Smoke', 'escape', 'bog', 'bog', 1, '#a9b6c4', '<path d="M16 35a5 5 0 0 1 1-9 7 7 0 0 1 13-1 5 5 0 0 1 1 10z"/>', 'Vanish 5 s · not while marked', 'Vanish 8.5 s'),
  tar: P('tar', 'Tar', 'escape', 'bog', 'root', 2, '#8a6a9a', '<path d="M15 25h18q1 4-2 4v6q-2 4-4 0v-4h-3v7q-2 4-4 0v-9q-5 0-5-4z"/>', 'Slows chasers · 8 s pool', '+60% pool'),
  quick: P('quick', 'Quicksilver', 'escape', 'ember', 'moss', 1, '#e6f0ff', '<path d="M17 23l7 7-7 7M25 23l7 7-7 7" stroke-width="4" fill="none"/>', '+45% speed · 5 s', 'Lasts 9 s'),
  heal: P('heal', 'Healing Draught', 'body', 'moss', 'moss', 1, '#ff5f6a', '<path d="M21 22h6v5h5v6h-5v5h-6v-5h-5v-6h5z"/>', '+55 health', 'Full health'),
  strong: P('strong', 'Strength', 'body', 'moss', 'root', 1, '#e05ad0', '<path d="M16 25q4-3 8-1 6-3 9 2v6q-3 5-9 5-7 0-8-5zM20 25v5M24 24v6M28 25v5" stroke-width="2"/>', 'Fists 6 s · 45 damage', 'Lasts 10 s'),
};
export const POTION_LIST = Object.values(POTIONS);
export const mixOf = (a: HerbKind, b: HerbKind): Potion => POTION_LIST.find((p) => (p.herbs[0] === a && p.herbs[1] === b) || (p.herbs[0] === b && p.herbs[1] === a))!;

const svg = (inner: string) => `<svg viewBox="0 0 48 48" aria-hidden="true">${inner}</svg>`;
export const herbIcon = (h: HerbKind) => svg(HERBS[h].art);
// The bottle's shape says which slot it belongs to; its colour and sign say which potion.
export const BOTTLE: Record<Slot, string> = {
  attack: 'M20 5h8v11l5 8v14q0 6-6 6h-6q-6 0-6-6V24l5-8z',
  blast: 'M20 5h8v9q13 4 13 16 0 14-17 14T7 30q0-12 13-16z',
  escape: 'M15 7q9 5 18 0-2 6-5 8 13 7 12 19-1 10-16 10T8 34q-1-12 12-19-3-2-5-8z',
  body: 'M19 4h10v10h7q3 0 3 4v22q0 4-4 4H13q-4 0-4-4V18q0-4 3-4h7z',
};
export const potionIcon = (p: Potion) => svg(`<path d="${BOTTLE[p.slot]}" fill="${p.hex}" stroke="#120c08" stroke-width="3" stroke-linejoin="round"/><path d="${BOTTLE[p.slot]}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.2"/>${p.slot === 'escape' ? '' : '<rect x="18" y="2" width="12" height="6" rx="2" fill="#8a5a34" stroke="#120c08" stroke-width="2"/>'}<g fill="#1a100c" stroke="#1a100c" stroke-linecap="round" stroke-linejoin="round" stroke-width="1">${p.sign}</g>`);
export const UNKNOWN_ICON = svg('<text x="24" y="35" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="32" fill="#7d6a50">?</text>');
export const MORTAR_ICON = svg('<path d="M31 4l7 4-13 21-5-3z" fill="#c9a878" stroke="#120c08" stroke-width="2"/><path d="M6 21h36q0 15-11 18l3 5H14l3-5Q6 36 6 21z" fill="#8d97a3" stroke="#120c08" stroke-width="3" stroke-linejoin="round"/><path d="M10 25h28" stroke="#d5dde5" stroke-width="2"/>');
