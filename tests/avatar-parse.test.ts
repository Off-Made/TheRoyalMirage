/** Avatar (src/cloud/avatar.ts, pezzo 3.6d): lettura del valore salvato. */
import { describe, expect, it } from 'vitest';
import { AVATAR_ICONS, parseAvatar } from '../src/cloud/avatar';

describe('avatar salvato', () => {
  it('nessuno, icona, foto', () => {
    expect(parseAvatar(null)).toEqual({ kind: 'none' });
    expect(parseAvatar('icon:crown')).toEqual({ kind: 'icon', name: 'crown' });
    expect(parseAvatar('photo:1735000000000')).toEqual({ kind: 'photo', version: '1735000000000' });
  });
  it('valori strani: l iniziale', () => {
    expect(parseAvatar('icon:spade-suit')).toEqual({ kind: 'none' });
    expect(parseAvatar('photo:abc')).toEqual({ kind: 'none' });
    expect(parseAvatar('https://x')).toEqual({ kind: 'none' });
  });
  it('20 avatar, gli stessi della migrazione 11', () => {
    expect(AVATAR_ICONS).toHaveLength(20);
    const sqlList = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../supabase/migrations/11_avatar.sql'), 'utf8');
    for (const a of AVATAR_ICONS) expect(sqlList).toContain(`'${a}'`);
  });
});
