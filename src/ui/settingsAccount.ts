/**
 * THE ROYAL MIRAGE — Cosa serve alle Impostazioni quando c'e' l'account (3.14).
 * Lo imposta accountGate dopo l'accesso; senza account e' null e le
 * Impostazioni funzionano come prima.
 */
import type { BackupOwner, OwnerLabel } from '@/cloud/restore';

export interface SettingsAccountHooks {
  userId: string;
  username: string;
  /** Il salvataggio online precedente: saldo e data, null se non c'e', 'offline' senza rete. */
  previous(): Promise<{ balance: number; when: number | null } | null | 'offline'>;
  /** "Torna a questo": rimette online (e qui) il salvataggio precedente. */
  restorePrevious(): Promise<string>;
  /** "Cancella tutto": solo qui, oppure anche online. */
  wipe(mode: 'here' | 'everywhere'): Promise<string>;
  /** Di chi e' un file di backup (username di oggi). */
  describeOwner(owner: BackupOwner): Promise<OwnerLabel>;
}

let hooks: SettingsAccountHooks | null = null;

export function settingsAccount(): SettingsAccountHooks | null {
  return hooks;
}

export function setSettingsAccount(h: SettingsAccountHooks | null): void {
  hooks = h;
}
