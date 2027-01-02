/**
 * THE ROYAL MIRAGE — Un piccolo scrittore di PDF (4.9).
 *
 * Fa solo quello che serve a "I tuoi dati": rettangoli, linee, testo vero (si
 * seleziona e si cerca), immagini e sfumature. Le librerie pronte pesano
 * centinaia di KB; questo si carica solo premendo "Scarica il PDF" e non manda
 * niente fuori: il file nasce nel dispositivo del giocatore.
 *
 * Misure in MILLIMETRI, con l'origine in alto a sinistra, come si impagina.
 * Dentro, il PDF conta in punti e dal basso: la conversione sta tutta qui.
 */
import type { Font } from './ttf';

export const PAGE_W = 210;
export const PAGE_H = 297;
const MM = 72 / 25.4;

/** Pixel gia' decodificati, 4 byte l'uno (rosso, verde, blu, trasparenza). */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export type Stop = [at: number, color: number];
/** Sfumatura da un punto all'altro, in mm dentro la pagina. */
export interface Gradient {
  from: [number, number];
  to: [number, number];
  stops: Stop[];
}

export interface BoxStyle {
  fill?: number | Gradient;
  stroke?: number;
  /** Spessore del bordo, in mm. */
  line?: number;
  /** Raggio degli angoli: uno per tutti, o [alto sx, alto dx, basso dx, basso sx]. */
  radius?: number | [number, number, number, number];
  opacity?: number;
}

export interface TextStyle {
  font: string;
  /** Corpo, in punti. */
  size: number;
  color: number;
  align?: 'left' | 'center' | 'right';
  /** Se non ci sta, si stringe il corpo fino a starci (mm). */
  max?: number;
}

const n = (x: number): string => {
  const s = (Math.round(x * 1000) / 1000).toString();
  return s.includes('e') ? '0' : s;
};
const rgb = (c: number): string => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((x) => n(x / 255)).join(' ');
const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const hex4 = (x: number): string => x.toString(16).padStart(4, '0').toUpperCase();
/** Testo libero (titolo del documento) in UTF-16: nessun carattere puo' rompere il file. */
const utf16 = (s: string): string => `<FEFF${Array.from({ length: s.length }, (_, i) => hex4(s.charCodeAt(i))).join('')}>`;

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null; // browser vecchi: il file e' solo piu' grande
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export class Pdf {
  private pages: string[][] = [];
  private cur: string[] = [];
  private fonts = new Map<string, { font: Font; id: number; used: Map<number, number> }>();
  private images: { px: Pixels; id: number }[] = [];
  private shadings: Gradient[] = [];
  private alphas: number[] = [];

  constructor(fonts: Font[]) {
    fonts.forEach((font, i) => this.fonts.set(font.name, { font, id: i + 1, used: new Map() }));
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): void {
    this.cur = [];
    this.pages.push(this.cur);
  }

  /** Torna su una pagina gia' fatta (per scrivere "1 / 2" quando si sa quante sono). */
  goTo(page: number): void {
    this.cur = this.pages[page]!;
  }

  image(px: Pixels): number {
    this.images.push({ px, id: this.images.length + 1 });
    return this.images.length;
  }

  box(x: number, y: number, w: number, h: number, s: BoxStyle): void {
    if (w <= 0 || h <= 0) return;
    const path = this.path(x, y, w, h, s.radius ?? 0);
    const c = this.cur;
    c.push('q');
    if (s.opacity !== undefined && s.opacity < 1) c.push(`/A${this.alpha(s.opacity)} gs`);
    if (typeof s.fill === 'object') {
      this.shadings.push(s.fill);
      c.push('q', path, `W n /S${this.shadings.length} sh`, 'Q');
    }
    const solid = typeof s.fill === 'number';
    if (solid) c.push(`${rgb(s.fill as number)} rg`);
    if (s.stroke !== undefined) c.push(`${rgb(s.stroke)} RG ${n((s.line ?? 0.3) * MM)} w`);
    if (solid || s.stroke !== undefined) c.push(path, solid && s.stroke !== undefined ? 'B' : solid ? 'f' : 'S');
    c.push('Q');
  }

  line(x1: number, y1: number, x2: number, y2: number, color: number, width = 0.2, opacity = 1): void {
    this.cur.push(`q ${opacity < 1 ? `/A${this.alpha(opacity)} gs ` : ''}${rgb(color)} RG ${n(width * MM)} w ${this.at(x1, y1)} m ${this.at(x2, y2)} l S Q`);
  }

  /** Cio' che si disegna dentro `draw` non esce dal rettangolo. */
  clip(x: number, y: number, w: number, h: number, radius: number, draw: () => void): void {
    this.cur.push('q', this.path(x, y, w, h, radius), 'W n');
    draw();
    this.cur.push('Q');
  }

  picture(id: number, x: number, y: number, w: number, h: number): void {
    this.cur.push(`q ${n(w * MM)} 0 0 ${n(h * MM)} ${n(x * MM)} ${n((PAGE_H - y - h) * MM)} cm /I${id} Do Q`);
  }

  /** Solo i segni che il carattere sa disegnare (niente quadratini per le emoji). */
  clean(text: string, font: string): string {
    const { glyphs } = this.fonts.get(font)!.font;
    return Array.from(text, (c) => (glyphs.has(c.codePointAt(0)!) ? c : ''))
      .join('')
      .replace(/ {2,}/g, ' ')
      .trim();
  }

  /** Larghezza in mm. */
  width(text: string, font: string, size: number): number {
    const { font: f } = this.fonts.get(font)!;
    let w = 0;
    for (const c of text) w += f.widths[f.glyphs.get(c.codePointAt(0)!) ?? 0] ?? 0;
    return (w / 1000) * (size / MM);
  }

  /** `y` e' la riga su cui poggiano le lettere. Restituisce la larghezza (mm). */
  text(raw: string, x: number, y: number, s: TextStyle): number {
    const text = this.clean(raw, s.font);
    if (!text) return 0;
    const f = this.fonts.get(s.font)!;
    const full = this.width(text, s.font, s.size);
    const size = s.max !== undefined && full > s.max ? (s.size * s.max) / full : s.size;
    const w = this.width(text, s.font, size);
    const x0 = s.align === 'right' ? x - w : s.align === 'center' ? x - w / 2 : x;
    let out = '';
    for (const c of text) {
      const code = c.codePointAt(0)!;
      const g = f.font.glyphs.get(code)!;
      if (!f.used.has(g)) f.used.set(g, code);
      out += hex4(g);
    }
    this.cur.push(`BT /F${f.id} ${n(size)} Tf ${rgb(s.color)} rg ${this.at(x0, y)} Td <${out}> Tj ET`);
    return w;
  }

  /** Testo su piu' righe, a capo fra le parole. Restituisce la riga dopo l'ultima. */
  paragraph(text: string, x: number, y: number, width: number, leading: number, s: TextStyle): number {
    let line = '';
    for (const word of this.clean(text, s.font).split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.width(next, s.font, s.size) > width) {
        this.text(line, x, y, s);
        y += leading;
        line = word;
      } else line = next;
    }
    if (line) this.text(line, x, y, s);
    return y + leading;
  }

  // ─────────────────────────────────────────────── Dentro il file

  private at(x: number, y: number): string {
    return `${n(x * MM)} ${n((PAGE_H - y) * MM)}`;
  }

  private alpha(a: number): number {
    const i = this.alphas.indexOf(a);
    return i >= 0 ? i + 1 : this.alphas.push(a);
  }

  private path(x: number, y: number, w: number, h: number, radius: number | [number, number, number, number]): string {
    const m = Math.min(w, h) / 2;
    const [a, b, c, d] = (Array.isArray(radius) ? radius : [radius, radius, radius, radius]).map((r) => Math.min(r, m)) as [number, number, number, number];
    if (!a && !b && !c && !d) return `${n(x * MM)} ${n((PAGE_H - y - h) * MM)} ${n(w * MM)} ${n(h * MM)} re`;
    const k = 0.4477; // quanto stanno dentro i punti di controllo di un quarto di cerchio
    const p = (px: number, py: number) => this.at(px, py);
    return [
      `${p(x + a, y)} m ${p(x + w - b, y)} l`,
      `${p(x + w - b * k, y)} ${p(x + w, y + b * k)} ${p(x + w, y + b)} c ${p(x + w, y + h - c)} l`,
      `${p(x + w, y + h - c * k)} ${p(x + w - c * k, y + h)} ${p(x + w - c, y + h)} c ${p(x + d, y + h)} l`,
      `${p(x + d * k, y + h)} ${p(x, y + h - d * k)} ${p(x, y + h - d)} c ${p(x, y + a)} l`,
      `${p(x, y + a * k)} ${p(x + a * k, y)} ${p(x + a, y)} c h`,
    ].join(' ');
  }

  /** Scrive il file. */
  async save(info: { title: string; lang: string; at?: Date }): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let size = 0;
    const put = (b: Uint8Array | string) => {
      const u = typeof b === 'string' ? ascii(b) : b;
      parts.push(u);
      size += u.length;
    };
    let last = 0;
    const reserve = () => ++last;
    const object = (id: number, body: string) => {
      offsets[id] = size;
      put(`${id} 0 obj\n${body}\nendobj\n`);
      return id;
    };
    const stream = async (id: number, dict: string, data: Uint8Array) => {
      const z = await deflate(data);
      const d = z ?? data;
      offsets[id] = size;
      put(`${id} 0 obj\n<< ${dict}${z ? ' /Filter /FlateDecode' : ''} /Length ${d.length} >>\nstream\n`);
      put(d);
      put('\nendstream\nendobj\n');
      return id;
    };
    // Il commento con byte alti dice ai programmi che il file non e' solo testo.
    put('%PDF-1.7\n');
    put(Uint8Array.of(37, 226, 227, 207, 211, 10));

    const catalog = reserve();
    const tree = reserve();

    // Caratteri: il file intero (e' gia' ridotto), le larghezze usate e la
    // tabella inversa, perche' copiando il testo escano le lettere giuste.
    const fontRefs: string[] = [];
    for (const { font, id, used } of this.fonts.values()) {
      if (used.size === 0) continue;
      const file = await stream(reserve(), `/Length1 ${font.data.length}`, font.data);
      const desc = object(reserve(), `<< /Type /FontDescriptor /FontName /${font.name} /Flags 32 /FontBBox [${font.box.join(' ')}] /ItalicAngle 0 /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.ascent} /StemV 90 /FontFile2 ${file} 0 R >>`);
      const gs = [...used.keys()].sort((p, q) => p - q);
      const child = object(reserve(), `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 500 /W [${gs.map((g) => `${g} [${font.widths[g]}]`).join(' ')}] /CIDToGIDMap /Identity >>`);
      const rows: string[] = [];
      for (let i = 0; i < gs.length; i += 100) {
        const some = gs.slice(i, i + 100);
        rows.push(`${some.length} beginbfchar\n${some.map((g) => `<${hex4(g)}> <${hex4(used.get(g)!)}>`).join('\n')}\nendbfchar`);
      }
      const uni = await stream(reserve(), '', ascii(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${rows.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
      fontRefs.push(`/F${id} ${object(reserve(), `<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H /DescendantFonts [${child} 0 R] /ToUnicode ${uni} 0 R >>`)} 0 R`);
    }

    // Immagini: colori e trasparenza stanno in due oggetti separati.
    const imageRefs: string[] = [];
    for (const { px, id } of this.images) {
      const count = px.width * px.height;
      const color = new Uint8Array(count * 3);
      const alpha = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        color[i * 3] = px.data[i * 4]!;
        color[i * 3 + 1] = px.data[i * 4 + 1]!;
        color[i * 3 + 2] = px.data[i * 4 + 2]!;
        alpha[i] = px.data[i * 4 + 3]!;
      }
      const base = `/Type /XObject /Subtype /Image /Width ${px.width} /Height ${px.height} /BitsPerComponent 8`;
      const mask = await stream(reserve(), `${base} /ColorSpace /DeviceGray`, alpha);
      imageRefs.push(`/I${id} ${await stream(reserve(), `${base} /ColorSpace /DeviceRGB /SMask ${mask} 0 R`, color)} 0 R`);
    }

    const shadingRefs = this.shadings.map((g, i) => `/S${i + 1} ${object(reserve(), this.shading(g))} 0 R`);
    const alphaRefs = this.alphas.map((a, i) => `/A${i + 1} ${object(reserve(), `<< /Type /ExtGState /ca ${n(a)} /CA ${n(a)} >>`)} 0 R`);
    const resources = object(
      reserve(),
      `<< /Font << ${fontRefs.join(' ')} >> /XObject << ${imageRefs.join(' ')} >> /Shading << ${shadingRefs.join(' ')} >> /ExtGState << ${alphaRefs.join(' ')} >> >>`
    );

    const kids: number[] = [];
    for (const page of this.pages) {
      const content = await stream(reserve(), '', ascii(page.join('\n')));
      kids.push(object(reserve(), `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(PAGE_W * MM)} ${n(PAGE_H * MM)}] /Resources ${resources} 0 R /Contents ${content} 0 R >>`));
    }
    object(tree, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
    object(catalog, `<< /Type /Catalog /Pages ${tree} 0 R /Lang (${info.lang.replace(/[^a-zA-Z-]/g, '')}) /ViewerPreferences << /DisplayDocTitle true >> >>`);
    const at = info.at ?? new Date();
    const two = (x: number) => String(x).padStart(2, '0');
    const date = `${at.getUTCFullYear()}${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}Z`;
    const meta = object(reserve(), `<< /Title ${utf16(info.title)} /Creator (The Royal Mirage) /Producer (The Royal Mirage) /CreationDate (D:${date}) >>`);

    const start = size;
    put(`xref\n0 ${last + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= last; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    put(`trailer\n<< /Size ${last + 1} /Root ${catalog} 0 R /Info ${meta} 0 R >>\nstartxref\n${start}\n%%EOF\n`);

    const out = new Uint8Array(size);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  private shading(g: Gradient): string {
    const step = (a: Stop, b: Stop) => `<< /FunctionType 2 /Domain [0 1] /C0 [${rgb(a[1])}] /C1 [${rgb(b[1])}] /N 1 >>`;
    const s = g.stops;
    const fn =
      s.length === 2
        ? step(s[0]!, s[1]!)
        : `<< /FunctionType 3 /Domain [0 1] /Functions [${s.slice(1).map((b, i) => step(s[i]!, b)).join(' ')}] /Bounds [${s.slice(1, -1).map((x) => n(x[0])).join(' ')}] /Encode [${s.slice(1).map(() => '0 1').join(' ')}] >>`;
    return `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [${this.at(...g.from)} ${this.at(...g.to)}] /Function ${fn} /Extend [true true] >>`;
  }
}
