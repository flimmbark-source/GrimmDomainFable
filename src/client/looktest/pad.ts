/** Controller input: standard-layout pads (Xbox, PlayStation, Switch Pro and most others). */
export interface PadState {
  move: { x: number; y: number };
  aim: { x: number; y: number };
  held(button: number): boolean;
  /** True only on the frame the button goes down. */
  pressed(button: number): boolean;
  /** Any deliberate input this frame. */
  active: boolean;
  /** Clearly meant: a button, or a stick pushed well past where a worn one drifts. */
  firm: boolean;
}
export const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 };
export type PadStyle = 'xbox' | 'playstation';

const DEAD = 0.2;
/** Round dead zone, then a gentle curve so small tilts mean slow steps. */
function stick(x: number, y: number): { x: number; y: number } {
  const l = Math.hypot(x, y);
  if (l < DEAD) return { x: 0, y: 0 };
  const k = Math.min(1, (l - DEAD) / (0.92 - DEAD)) ** 1.15 / l;
  return { x: x * k, y: y * k };
}

export function createPad() {
  let before: boolean[] = [], index = -1, blocked = false;
  const find = (): Gamepad | null => {
    if (blocked) return null;
    let pads: (Gamepad | null)[];
    try { pads = [...navigator.getGamepads()]; } catch { blocked = true; return null; }
    const usable = pads.filter((p): p is Gamepad => p !== null && p.connected && p.axes.length >= 2);
    // With several connected, follow whichever one is being used.
    const busy = usable.find((p) => p.buttons.some((b) => b.pressed));
    const pad = busy ?? usable.find((p) => p.index === index) ?? usable[0] ?? null;
    if (pad && pad.index !== index) { index = pad.index; before = pad.buttons.map((b) => b.pressed); }
    return pad;
  };
  return {
    /** True when the page is not allowed to read controllers at all. */
    get blocked() { return blocked; },
    read(): PadState | null {
      const pad = find();
      if (!pad) return null;
      // Triggers report how far they are pulled; a third is a press.
      const now = pad.buttons.map((b) => b.pressed || b.value > 0.33), was = before;
      before = now;
      const move = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0), aim = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      if (!move.x && !move.y) { // the d-pad walks too
        move.x = Number(now[15] ?? false) - Number(now[14] ?? false);
        move.y = Number(now[13] ?? false) - Number(now[12] ?? false);
        const l = Math.hypot(move.x, move.y) || 1;
        move.x /= l;
        move.y /= l;
      }
      return {
        move, aim,
        held: (b) => now[b] ?? false,
        pressed: (b) => (now[b] ?? false) && !(was[b] ?? false),
        active: now.some(Boolean) || Math.hypot(move.x, move.y, aim.x, aim.y) > 0,
        firm: now.some(Boolean) || Math.max(Math.hypot(move.x, move.y), Math.hypot(aim.x, aim.y)) > 0.25,
      };
    },
    get style(): PadStyle {
      let id = '';
      try { id = navigator.getGamepads()[index]?.id ?? ''; } catch { /* blocked */ }
      return /054c|sony|playstation|dualshock|dualsense/i.test(id) ? 'playstation' : 'xbox';
    },
    rumble(strength: number, ms: number): void {
      try {
        const motor = navigator.getGamepads()[index]?.vibrationActuator;
        void motor?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.7) }).catch(() => undefined);
      } catch { /* no motor */ }
    },
  };
}
