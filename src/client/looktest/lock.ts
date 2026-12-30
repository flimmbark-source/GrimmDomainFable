/**
 * Keeps play inside the game: a start and pause screen, full screen, a captured
 * mouse with its own crosshair, and no keys leaking to the browser. Every part
 * may be refused by the browser; the game then plays on without it.
 */
export interface Pointer { clientX: number; clientY: number }

export function createLock(canvas: HTMLCanvasElement, pointer: Pointer, on: { play(): void; pause(): void }) {
  const gate = document.querySelector<HTMLElement>('#gate')!, title = gate.querySelector('strong')!, play = gate.querySelector<HTMLButtonElement>('#playFull')!, windowed = gate.querySelector<HTMLButtonElement>('#playWindow')!, cross = document.querySelector<HTMLElement>('#cross')!;
  let starting = false, paused = false, wanted = false, over: Element | null = null;
  const locked = () => document.pointerLockElement === canvas;
  const keyboard = (navigator as Navigator & { keyboard?: { lock?(keys?: string[]): Promise<void>; unlock?(): void } }).keyboard;

  async function capture(): Promise<void> {
    if (locked()) return;
    try { await (canvas.requestPointerLock() as unknown as Promise<void> | undefined); } catch { /* plays with the ordinary cursor */ }
  }
  async function start(full: boolean): Promise<void> {
    paused = false;
    wanted = true;
    gate.style.display = 'none';
    canvas.focus({ preventScroll: true });
    on.play();
    starting = true;
    // The mouse first: going full screen uses up the click that allows both.
    const mouse = capture();
    if (full && !document.fullscreenElement) try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      // Escape then reaches the game; holding it still leaves full screen.
      await keyboard?.lock?.(['Escape', 'Tab']);
    } catch { /* stays in its window */ }
    await mouse;
    starting = false;
    if (!paused) await capture();
  }
  function pause(why = 'Paused'): void {
    title.textContent = why;
    if (paused) return;
    paused = true;
    wanted = false;
    gate.style.display = 'grid';
    if (locked()) document.exitPointerLock();
    on.pause();
  }
  play.addEventListener('click', () => { void start(true); });
  windowed.addEventListener('click', () => { void start(false); });

  document.addEventListener('pointerlockchange', () => {
    const is = locked();
    document.body.dataset.locked = is ? '1' : '0';
    if (is) { pointer.clientX = innerWidth / 2; pointer.clientY = innerHeight / 2; hover(); } else { leave(); if (wanted && !starting) pause(); }
  });
  let filled = false;
  document.addEventListener('fullscreenchange', () => {
    const now = document.fullscreenElement !== null;
    if (filled && !now) { keyboard?.unlock?.(); pause(); }
    filled = now;
  });
  // Going full screen can blur for a moment; only a real loss of focus counts.
  addEventListener('blur', () => { setTimeout(() => { if (!document.hasFocus()) pause(); }, 150); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('gamepaddisconnected', () => { if (document.body.dataset.device === 'pad') pause('Controller disconnected'); });
  // Nothing on the page scrolls, opens a menu or takes a shortcut while playing.
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  addEventListener('keydown', (e) => { if (!paused && !e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.code)) e.preventDefault(); });

  // A captured mouse has no cursor, so buttons are pressed through our own.
  const under = () => document.elementFromPoint(pointer.clientX, pointer.clientY);
  function leave(): void { over?.classList.remove('hover'); over?.dispatchEvent(new PointerEvent('pointerleave')); over = null; }
  function hover(): void {
    cross.style.transform = `translate(${pointer.clientX}px, ${pointer.clientY}px)`;
    const now = under()?.closest('button') ?? null;
    if (now === over) return;
    leave();
    over = now;
    over?.classList.add('hover');
    over?.dispatchEvent(new PointerEvent('pointerenter'));
  }
  addEventListener('mousemove', (e) => {
    if (locked()) {
      pointer.clientX = Math.max(0, Math.min(innerWidth - 1, pointer.clientX + e.movementX));
      pointer.clientY = Math.max(0, Math.min(innerHeight - 1, pointer.clientY + e.movementY));
      hover();
    } else { pointer.clientX = e.clientX; pointer.clientY = e.clientY; }
  }, { capture: true });
  return {
    get paused() { return paused; },
    get locked() { return locked(); },
    pause,
    /** From a controller: no click, so the browser may refuse to go full screen. */
    resume(): void { void start(document.fullscreenElement !== null); },
    /** Returns true if the press landed on a button or panel, and has been dealt with. */
    press(main: boolean): boolean {
      if (!locked()) { if (wanted) void capture(); return false; }
      const hit = under();
      if (!hit || hit === canvas) return false;
      if (main) (hit.closest<HTMLElement>('button, #mix canvas') ?? null)?.click();
      return true;
    },
    open(): void { paused = false; pause('Dark Wood'); },
  };
}
