/** The mouth: it opens as loud as what is playing. */
import { Surface, type Role } from './canvas';

export class Mouth {
  private s: Surface;
  private open = 0;
  constructor(parent: HTMLElement, x: number, y: number) {
    this.s = new Surface(parent, x, y, 46, 34, 'Output level');
    this.s.el.tabIndex = -1;
    this.s.el.setAttribute('aria-hidden', 'true');
  }
  repaint(): void {
    this.s.repaint();
  }
  draw(level: number): void {
    // quick to open, slower to close
    this.open = Math.max(Math.min(1, level * 1.5), this.open * 0.82);
    const g = this.s.begin();
    const { s } = this;
    const cx = 23;
    const cy = 17;
    const lips = (rx: number, ry: number, role: Role): void => {
      g.fillStyle = s.color(role);
      for (let y = -Math.ceil(ry); y <= ry; y++) {
        const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y / Math.max(1, ry)) ** 2)));
        if (half > 0) g.fillRect(cx - half, cy + y, 2 * half, 1);
      }
    };
    const o = this.open;
    lips(21 - 4 * o, 6 + 10 * o, 'accent');
    lips(17 - 4 * o, 1 + 11 * o, 'paper');
    lips(16 - 4 * o, 11 * o, 'ink');
    if (o > 0.25) {
      // teeth
      g.fillStyle = s.color('paper');
      g.fillRect(cx - 7, cy - Math.round(9 * o), 14, 2);
      // tongue
      g.fillStyle = s.fill(s.color('paper'), 'grey');
      g.fillRect(cx - 6, cy + Math.round(5 * o), 12, 3);
    } else {
      g.fillStyle = s.color('paper');
      g.fillRect(cx - 14, cy, 28, 1);
    }
  }
}
