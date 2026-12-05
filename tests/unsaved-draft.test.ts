import { describe, expect, it } from 'vitest';
import { readDraft } from '../shared/draft';

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe('draf isian yang belum disimpan', () => {
  const now = Date.UTC(2026, 11, 5);
  it('draf baru dibaca kembali', () => {
    const s = mem({ k: JSON.stringify({ at: now - 60_000, value: { f: { judul: 'Rapat' }, numberId: null } }) });
    expect(readDraft(s, 'k', now)?.value).toEqual({ f: { judul: 'Rapat' }, numberId: null });
  });
  it('draf rusak atau lebih tua dari 14 hari dibuang', () => {
    const s = mem({ rusak: '{x', lama: JSON.stringify({ at: now - 15 * 86400_000, value: { f: {} } }) });
    expect(readDraft(s, 'rusak', now)).toBeNull();
    expect(readDraft(s, 'lama', now)).toBeNull();
    expect(readDraft(s, 'tidak-ada', now)).toBeNull();
    expect(s.m.size).toBe(0);
  });
});
