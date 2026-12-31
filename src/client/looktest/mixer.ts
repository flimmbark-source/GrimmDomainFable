/**
 * The brewing table: the working set on top, herbs along the top, the four potion slots under them. The same
 * grid is worked by mouse, keys or controller.
 */
import type { createAmbush } from './ambush.ts';
import { usesFor } from './brew.ts';
import { HERBS, HERB_KINDS, POTIONS, POTION_LIST, SLOTS, UNKNOWN_ICON, herbIcon, mixOf, potionIcon, type HerbKind, type Potion, type Slot } from './potions.ts';
import { createStill, type Look } from './still.ts';
import { sound } from './sound.ts';

const COLUMNS = SLOTS.map((s) => POTION_LIST.filter((p) => p.slot === s));
const make = (tag: string, cls: string, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; if (e instanceof HTMLButtonElement) e.tabIndex = -1; return e; };

export function createMixer(root: HTMLElement, ambush: ReturnType<typeof createAmbush>) {
  let picked: HerbKind[] = [], col = 0, row = 0, nav = false, hover: Potion | null = null, sign = '';
  const s = ambush.state;
  const canvas = document.createElement('canvas'), go = make('button', 'brew', '<b></b><span>Brew</span>'), fast = make('button', 'brew', '<b></b><span>Quick</span>'), row0 = make('div', 'mixGo');
  row0.append(go, fast);
  canvas.setAttribute('aria-label', 'Alchemy set');
  const still = createStill(canvas);
  canvas.addEventListener('click', () => { if (s.brewing?.phase === 'choose') { ambush.bottle(); return; } if (!s.brewing && picked.length) { picked.pop(); sound.tick(); } });
  const grid = make('div', 'mixGrid');
  const herbs = HERB_KINDS.map((h, i) => {
    const b = make('button', 'herb', `${herbIcon(h)}<i></i>`);
    b.title = HERBS[h].name;
    b.setAttribute('aria-label', HERBS[h].name);
    b.addEventListener('click', () => { col = i; row = 0; add(h); });
    return b;
  });
  const heads = SLOTS.map((n) => make('div', 'head', `<b></b><span>${n[0]!.toUpperCase()}${n.slice(1)}</span>`));
  const tiles = COLUMNS.map((list, c) => list.map((p, i) => {
    const b = make('button', 'tile');
    b.addEventListener('click', () => { col = c; row = i + 1; take(p); });
    b.addEventListener('pointerenter', () => { hover = p; });
    b.addEventListener('pointerleave', () => { hover = null; });
    return b;
  }));
  grid.append(...herbs, ...heads);
  for (let i = 0; i < 3; i += 1) for (const t of tiles) grid.append(t[i] ?? make('div', 'gap'));
  const info = make('div', 'info');
  root.append(canvas, row0, grid, info);
  const left = (h: HerbKind) => s.herbs[h] - picked.filter((p) => p === h).length;
  function add(h: HerbKind): void {
    if (s.brewing) return;
    s.found = null;
    if (picked.length === 2) picked = [];
    if (left(h) < 1) { sound.empty(); return; }
    picked.push(h);
    sound.tick();
  }
  /** A known potion: put it to hand, or lay out its recipe to brew more. */
  function take(p: Potion): void {
    if (s.brewing) return;
    s.found = null;
    if (!s.known.has(p.id)) { sound.empty(); return; }
    if (s.bag[p.id] > 0 && s.slots[p.slot] !== p.id) { ambush.equip(p.id); return; }
    picked = [];
    if (!ambush.canBrew(...p.herbs)) { sound.empty(); return; }
    picked = [...p.herbs];
    sound.tick();
  }
  function brew(quick = false): void {
    if (picked.length < 2 || s.brewing) { sound.empty(); return; }
    ambush.brew(picked[0]!, picked[1]!, quick);
  }
  go.addEventListener('click', () => brew());
  fast.addEventListener('click', () => brew(true));
  let was: Potion | null = null, wide = false;
  return {
    brew,
    move(dx: number, dy: number): void {
      nav = true;
      col = (col + dx + 4) % 4;
      row = Math.max(0, Math.min(COLUMNS[col]!.length, row + dy));
      sound.tick();
    },
    select(): void { nav = true; if (row === 0) add(HERB_KINDS[col]!); else take(COLUMNS[col]![row - 1]!); },
    herb(i: number): void { col = i; row = 0; add(HERB_KINDS[i]!); },
    mouse(): void { nav = false; },
    /** Where the glass is on screen, to stir round it with the mouse. */
    centre(): { x: number; y: number } { const b = canvas.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height * 0.56 }; },
    draw(dt: number, keys: Record<Slot, string>, brewKey: string, quickKey: string, look: Look): void {
      root.style.display = s.mixing ? 'grid' : 'none';
      if (!s.mixing) { picked = []; hover = null; sign = ''; was = null; return; }
      const b = s.brewing;
      if (wide !== Boolean(b)) { wide = Boolean(b); root.classList.toggle('brewing', wide); }
      if (was && !b) { // finished: lay the same recipe out again if there is enough
        if (!ambush.canBrew(...was.herbs)) picked = [];
      }
      was = b?.potion ?? null;
      const making = b?.potion ?? (picked.length === 2 ? mixOf(picked[0]!, picked[1]!) : s.found ? POTIONS[s.found] : null);
      still.draw(dt, b, picked, making, Boolean(making && s.known.has(making.id)), ambush.input.stir, s.mods.yield, look);
      const aimed = nav && row > 0 ? COLUMNS[col]![row - 1]! : hover;
      const now = JSON.stringify([picked, col, row, nav, aimed?.id, Boolean(b), s.found, s.bag, s.fine, [...s.mastered], s.slots, s.herbs, [...s.known], keys, brewKey]);
      if (now === sign) return;
      sign = now;
      const mix = b?.potion ?? (picked.length === 2 ? mixOf(picked[0]!, picked[1]!) : null), sure = mix && s.known.has(mix.id), fresh = s.found && !b ? POTIONS[s.found] : null;
      go.querySelector('b')!.textContent = brewKey;
      go.classList.toggle('ready', !b && picked.length === 2 && ambush.canBrew(picked[0]!, picked[1]!));
      fast.querySelector('b')!.textContent = quickKey;
      fast.style.display = mix && s.mastered.has(mix.id) ? '' : 'none';
      fast.classList.toggle('ready', go.classList.contains('ready'));
      herbs.forEach((e, i) => {
        const n = b ? s.herbs[HERB_KINDS[i]!] : left(HERB_KINDS[i]!);
        e.querySelector('i')!.textContent = String(n);
        e.classList.toggle('empty', n < 1);
        e.classList.toggle('on', nav && row === 0 && col === i);
      });
      heads.forEach((e, i) => { e.querySelector('b')!.textContent = keys[SLOTS[i]!]; });
      tiles.forEach((list, c) => list.forEach((e, i) => {
        const p = COLUMNS[c]![i]!, known = s.known.has(p.id);
        e.innerHTML = known ? `${potionIcon(p)}<i>${s.bag[p.id]}</i><span>${p.herbs.map(herbIcon).join('')}</span>` : UNKNOWN_ICON;
        e.setAttribute('aria-label', known ? p.name : 'Unknown potion');
        e.classList.toggle('empty', known && s.bag[p.id] < 1);
        e.classList.toggle('unknown', !known);
        e.classList.toggle('fine', s.fine[p.id] > 0);
        e.classList.toggle('mastered', s.mastered.has(p.id));
        e.classList.toggle('worn', s.slots[p.slot] === p.id);
        e.classList.toggle('on', nav && row === i + 1 && col === c);
      }));
      const about = fresh ?? (aimed && s.known.has(aimed.id) ? aimed : sure ? mix : null);
      info.innerHTML = about ? `<strong>${about.name}</strong><span>${about.text} · <b>${usesFor(about, 'D', s.mods.yield)}–${usesFor(about, 'S', s.mods.yield)}</b> uses</span><em>★ S: ${about.star}</em>` : `<strong>${aimed || mix ? '?' : ''}</strong>`;
      info.classList.toggle('fresh', Boolean(fresh));
    },
  };
}
