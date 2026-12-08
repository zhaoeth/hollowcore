// Reads a gamepad into the browser "standard" layout, so every controller
// behaves the same: buttons 0 A/✕ · 1 B/○ · 2 X/□ · 3 Y/△ · 4 LB/L1 · 5 RB/R1 ·
// 6 LT/L2 · 7 RT/R2 · 8 Back/Create · 9 Start/Options · 10 L3 · 11 R3 ·
// 12–15 D-pad up/down/left/right · 16 Home/PS · 17 touchpad; axes 0–3 = LX LY RX RY.
//
// Chrome, Edge and Safari already report a PS5 DualSense (or PS4 DualShock) in
// that layout. Firefox, and some setups on Linux and Windows, report it raw with
// the buttons in a different order: those get remapped here.

export type PadKind = 'xbox' | 'ps';

export interface PadState {
  b: boolean[];
  a: number[];
  kind: PadKind;
}

const SONY = /054c|dualsense|dualshock|playstation|wireless controller|ps[345]/i;

export function padKind(gp: Gamepad): PadKind {
  return SONY.test(gp.id) ? 'ps' : 'xbox';
}

const pressed = (gp: Gamepad, i: number) => !!gp.buttons[i]?.pressed;
/** A trigger reported as an axis rests at -1 and reads +1 when held. */
const trig = (v: number | undefined) => (v ?? -1) > -0.4;

export function readPad(gp: Gamepad): PadState {
  const kind = padKind(gp);
  if (gp.mapping === 'standard' || kind !== 'ps') {
    return { b: gp.buttons.map((x) => x.pressed), a: [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[3] ?? 0], kind };
  }
  const b: boolean[] = new Array(18).fill(false);
  let a: number[];
  if (gp.axes.length >= 10) {
    // DirectInput layout (Firefox on Windows/macOS): □ ✕ ○ △ L1 R1 L2 R2 Create Options L3 R3 PS Touchpad,
    // axes LX LY RX L2 R2 RY, D-pad as a hat on axis 9.
    const order = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    order.forEach((src, dst) => (b[dst] = pressed(gp, src)));
    b[6] ||= trig(gp.axes[3]);
    b[7] ||= trig(gp.axes[4]);
    b[16] = pressed(gp, 12);
    b[17] = pressed(gp, 13);
    const hat = gp.axes[9] ?? 2;
    if (hat <= 1.05) {
      const dir = Math.round((hat + 1) / (2 / 7)); // 0 up, 1 up-right … 7 up-left
      b[12] = dir === 7 || dir === 0 || dir === 1;
      b[15] = dir >= 1 && dir <= 3;
      b[13] = dir >= 3 && dir <= 5;
      b[14] = dir >= 5 && dir <= 7;
    }
    a = [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[5] ?? 0];
  } else {
    // Linux kernel layout: ✕ ○ △ □ L1 R1 L2 R2 Create Options PS L3 R3,
    // axes LX LY L2 RX RY R2 D-padX D-padY.
    const order = [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12];
    order.forEach((src, dst) => (b[dst] = pressed(gp, src)));
    b[6] ||= trig(gp.axes[2]);
    b[7] ||= trig(gp.axes[5]);
    b[16] = pressed(gp, 10);
    b[12] = (gp.axes[7] ?? 0) < -0.5;
    b[13] = (gp.axes[7] ?? 0) > 0.5;
    b[14] = (gp.axes[6] ?? 0) < -0.5;
    b[15] = (gp.axes[6] ?? 0) > 0.5;
    a = [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[3] ?? 0, gp.axes[4] ?? 0];
  }
  return { b, a, kind };
}
