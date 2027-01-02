/**
 * THE ROYAL MIRAGE — Legge un carattere TrueType quanto basta per il PDF (4.9):
 * quale segno disegna ogni lettera e quanto e' largo.
 */

export interface Font {
  /** Nome nel PDF: lettere, cifre e trattini. */
  name: string;
  data: Uint8Array;
  /** Da lettera (code point) a segno. */
  glyphs: Map<number, number>;
  /** Larghezza di ogni segno, in millesimi del corpo. */
  widths: number[];
  ascent: number;
  descent: number;
  box: [number, number, number, number];
}

export function readFont(name: string, data: Uint8Array): Font {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0, n = v.getUint16(4); i < n; i++) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...data.subarray(at, at + 4)), v.getUint32(at + 8));
  }
  const table = (tag: string): number => {
    const at = tables.get(tag);
    if (at === undefined) throw new Error(`carattere ${name}: manca ${tag}`);
    return at;
  };
  const head = table('head');
  const hhea = table('hhea');
  const k = 1000 / v.getUint16(head + 18);
  const r = (n: number) => Math.round(n * k);

  // Larghezze: dopo `long` segni la larghezza resta l'ultima.
  const long = v.getUint16(hhea + 34);
  const count = v.getUint16(table('maxp') + 4);
  const hmtx = table('hmtx');
  const widths = Array.from({ length: count }, (_, g) => r(v.getUint16(hmtx + Math.min(g, long - 1) * 4)));

  return {
    name,
    data,
    glyphs: readCmap(v, table('cmap')),
    widths,
    ascent: r(v.getInt16(hhea + 4)),
    descent: r(v.getInt16(hhea + 6)),
    box: [r(v.getInt16(head + 36)), r(v.getInt16(head + 38)), r(v.getInt16(head + 40)), r(v.getInt16(head + 42))],
  };
}

/** Tabella "lettera -> segno", nel formato 4: quello di tutte le lettere latine. */
function readCmap(v: DataView, cmap: number): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0, n = v.getUint16(cmap + 2); i < n; i++) {
    const at = cmap + v.getUint32(cmap + 4 + i * 8 + 4);
    if (v.getUint16(at) !== 4) continue;
    const seg = v.getUint16(at + 6) / 2;
    for (let s = 0; s < seg; s++) {
      const end = v.getUint16(at + 14 + s * 2);
      const start = v.getUint16(at + 16 + (seg + s) * 2);
      const delta = v.getUint16(at + 16 + (seg * 2 + s) * 2);
      const rangeAt = at + 16 + (seg * 3 + s) * 2;
      const range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        const g = range === 0 ? c : v.getUint16(rangeAt + range + (c - start) * 2);
        const glyph = g === 0 && range !== 0 ? 0 : (g + delta) & 0xffff;
        if (glyph) out.set(c, glyph);
      }
    }
    return out;
  }
  throw new Error('carattere senza tabella delle lettere');
}
