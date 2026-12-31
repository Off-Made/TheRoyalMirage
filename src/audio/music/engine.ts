/**
 * THE ROYAL MIRAGE — Motore musicale
 *
 * Suona i brani di `tracks.ts`: scarica quello che serve, lo ripete senza
 * giunture e passa da uno all'altro sfumando.
 *
 *  - Un brano si scarica solo quando serve, dopo il primo tocco: l'apertura
 *    del sito non rallenta.
 *  - Finche' il brano nuovo non e' pronto continua quello di prima; se non si
 *    scarica (rete assente) quello di prima sfuma e il gioco va avanti muto.
 *    La volta dopo si riprova.
 *  - Un minuto di musica decodificata occupa circa 20 MB: in memoria ne
 *    restano due, quello che suona e il precedente (si va e si torna dalla sala).
 */

import { audioCtx, musicBusNode } from '../synth';
import { LEAD_IN, type Track } from './tracks';

const FADE_IN = 1.2;
const FADE_OUT = 1.6;
const KEEP = 2;

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class MusicEngine {
  private voice: Voice | null = null;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  /** Cresce a ogni richiesta: un brano arrivato tardi, ormai superato, non parte. */
  private request = 0;

  /** Passa a un brano sfumando; `null` = silenzio. */
  async play(track: Track | null): Promise<void> {
    const mine = ++this.request;
    const ctx = audioCtx();
    const bus = musicBusNode();
    if (!ctx || !bus) return;
    if (!track) {
      this.fadeOut(ctx);
      return;
    }

    let buffer: AudioBuffer | null = null;
    try {
      buffer = await this.load(ctx, track.url);
    } catch {
      // Senza rete o con un file illeggibile si gioca senza musica.
    }
    if (mine !== this.request) return;
    this.fadeOut(ctx);
    if (buffer) this.voice = this.start(ctx, bus, buffer, track);
  }

  private start(ctx: AudioContext, bus: AudioNode, buffer: AudioBuffer, track: Track): Voice {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(track.level, now + FADE_IN);
    gain.connect(bus);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LEAD_IN * 2;
    source.loopEnd = LEAD_IN * 2 + track.loop;
    source.connect(gain);
    source.start(now, LEAD_IN);
    return { source, gain };
  }

  private fadeOut(ctx: AudioContext): void {
    const v = this.voice;
    if (!v) return;
    this.voice = null;
    const now = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0, now + FADE_OUT);
    v.source.onended = () => v.gain.disconnect();
    v.source.stop(now + FADE_OUT + 0.05);
  }

  private load(ctx: AudioContext, url: string): Promise<AudioBuffer> {
    const known = this.buffers.get(url);
    const job = known ?? this.fetchTrack(ctx, url);
    // Rimesso in fondo: il primo della mappa e' sempre quello usato meno di recente.
    this.buffers.delete(url);
    this.buffers.set(url, job);
    if (!known) job.catch(() => this.buffers.get(url) === job && this.buffers.delete(url));
    for (const old of this.buffers.keys()) {
      if (this.buffers.size <= KEEP) break;
      this.buffers.delete(old);
    }
    return job;
  }

  private async fetchTrack(ctx: AudioContext, url: string): Promise<AudioBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`musica: ${res.status}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }
}

export const music = new MusicEngine();
