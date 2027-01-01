import { describe, expect, it } from 'vitest';
import { isLongAway, LAST_SEEN_KEY, readLastSeen } from '@/ui/lastSeen';

const at = (day: number, h: number, m = 0) => new Date(2027, 0, day, h, m).getTime();

describe('«Bentornato» riaprendo il sito (3.18i)', () => {
  it('esce dopo almeno 12 ore, anche nello stesso giorno', () => {
    expect(isLongAway(at(4, 8), at(4, 20))).toBe(true);
    expect(isLongAway(at(4, 8), at(4, 19, 59))).toBe(false);
    expect(isLongAway(at(4, 8), at(9, 8))).toBe(true);
  });

  it('esce la mattina dopo, anche se sono meno di 12 ore', () => {
    expect(isLongAway(at(4, 23), at(5, 8))).toBe(true);
  });

  it('non esce solo perche\' e\' passata la mezzanotte', () => {
    expect(isLongAway(at(4, 23, 55), at(5, 0, 5))).toBe(false);
    expect(isLongAway(at(4, 22), at(5, 3, 59))).toBe(false);
  });

  it('non esce la prima volta, ne\' con l\'orologio spostato indietro', () => {
    expect(isLongAway(null, at(5, 8))).toBe(false);
    expect(isLongAway(at(9, 8), at(5, 8))).toBe(false);
  });

  it('un valore rovinato vale come prima volta', () => {
    const kv = (v: string | null) => ({ getItem: (k: string) => (k === LAST_SEEN_KEY ? v : null), setItem: () => undefined });
    expect(readLastSeen(kv('ciao'))).toBe(null);
    expect(readLastSeen(kv(null))).toBe(null);
    expect(readLastSeen(null)).toBe(null);
    expect(readLastSeen(kv('1000'))).toBe(1000);
  });
});
