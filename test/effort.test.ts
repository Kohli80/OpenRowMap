import { describe, expect, it } from 'vitest';
import { Effort } from '../src/rower/effort';

describe('power and pulse (show-power-and-pulse)', () => {
  it('are not there while the machine sends only zeros', () => {
    const effort = new Effort();
    effort.update({ power: 0, heartRate: 0 }, 0);
    expect(effort.power).toBeUndefined();
    expect(effort.heartRate(0)).toBeUndefined();
  });

  it('shows 0 watts at rest once there was power', () => {
    const effort = new Effort();
    effort.update({ power: 180 }, 0);
    effort.update({ strokeRate: 0 }, 500);
    expect(effort.power).toBe(180);
    effort.update({ power: 0 }, 1000);
    expect(effort.power).toBe(0);
  });

  it('loses the pulse at a zero, or when no new one comes', () => {
    const effort = new Effort();
    effort.update({ heartRate: 140 }, 0);
    expect(effort.heartRate(9000)).toBe(140);
    expect(effort.heartRate(11_000)).toBe(0);
    effort.update({ heartRate: 138 }, 12_000);
    expect(effort.heartRate(12_000)).toBe(138);
    effort.update({ heartRate: 0 }, 13_000);
    expect(effort.heartRate(13_000)).toBe(0);
    effort.reset();
    expect(effort.heartRate(13_000)).toBeUndefined();
  });
});
