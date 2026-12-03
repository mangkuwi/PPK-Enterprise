import { describe, it, expect, vi } from 'vitest';
vi.mock('electron', () => ({ nativeImage: undefined }));
import { inkBounds } from '../electron/main/invitation/trim';

describe('inkBounds', () => {
  it('finds dark ink in a white/transparent canvas, with padding', () => {
    const w = 100, h = 50, px = new Uint8Array(w * h * 4).fill(255);
    for (let y = 20; y < 30; y++) for (let x = 40; x < 60; x++) { const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
    expect(inkBounds(px, w, h)).toEqual({ x: 38, y: 18, width: 24, height: 14 });
  });
  it('returns null for a blank image', () => {
    expect(inkBounds(new Uint8Array(16 * 4).fill(255), 4, 4)).toBeNull();
  });
});
