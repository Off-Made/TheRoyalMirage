/**
 * THE ROYAL MIRAGE — Regalo di compleanno: le due domande al database
 * (`21_compleanno.sql`, D118). La data e' quella del server.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isGiftSlot, type GiftSlot } from '@/state/birthday';

type Rpc = Pick<SupabaseClient, 'rpc'>;

export type GiftAnswer =
  | { status: 'none' }
  | { status: 'available'; year: number; daysLeft: number }
  | { status: 'claimed'; year: number; slot: GiftSlot }
  /** Senza rete, o database non ancora aggiornato: si riprova piu' tardi, in silenzio. */
  | { status: 'unknown' };

export async function askGift(client: Rpc): Promise<GiftAnswer> {
  const { data, error } = await client.rpc('birthday_gift');
  const r = data as { status?: string; year?: number; days_left?: number; slot?: string } | null;
  if (error || !r) return { status: 'unknown' };
  if (r.status === 'available' && r.year) return { status: 'available', year: r.year, daysLeft: Math.max(0, r.days_left ?? 0) };
  if (r.status === 'claimed' && r.year && isGiftSlot(r.slot)) return { status: 'claimed', year: r.year, slot: r.slot };
  return { status: 'none' };
}

export type ClaimAnswer = { status: 'ok'; year: number; slot: GiftSlot } | { status: 'not_now' } | { status: 'offline' };

/** "already" vale come "ok": lo ha riscosso un altro dispositivo, o la risposta di prima si era persa. */
export async function claimGift(client: Rpc, slot: GiftSlot): Promise<ClaimAnswer> {
  const { data, error } = await client.rpc('claim_birthday_gift', { p_slot: slot });
  const r = data as { status?: string; year?: number; slot?: string } | null;
  if (error || !r) return { status: 'offline' };
  if ((r.status === 'ok' || r.status === 'already') && r.year && isGiftSlot(r.slot)) return { status: 'ok', year: r.year, slot: r.slot };
  return { status: 'not_now' };
}
