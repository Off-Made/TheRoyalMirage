/**
 * THE ROYAL MIRAGE — Cosa serve alle Impostazioni quando c'e' l'account (3.14).
 * Lo imposta accountGate dopo l'accesso; senza account e' null e le
 * Impostazioni funzionano come prima.
 */
import type { LocalCopy } from '@/cloud/firstSync';
import type { BackupOwner, OwnerLabel } from '@/cloud/restore';

/** I dati dell'account per "I tuoi dati" (4.9): tutto quello che Supabase ha di questo giocatore. */
export interface AccountDetails {
  username: string;
  displayName: string;
  firstName: string;
  lastName: string;
  email: string;
  /** AAAA-MM-GG. */
  birthDate: string | null;
  createdAt: number;
  /** Con cosa si entra. */
  password: boolean;
  google: boolean;
  birthdayEmails: boolean;
  avatar: 'icon' | 'photo' | null;
  /** Ultimo salvataggio online, e da che dispositivo. */
  savedAt: number | null;
  device: string | null;
}

export interface SettingsAccountHooks {
  userId: string;
  username: string;
  /** Tutti i dati dell'account, per scaricarli (null: non si riesce a leggerli). */
  details(): Promise<AccountDetails | null>;
  /** Quando si e' caricato il file di prima degli account: null = mai, 'offline' = non si sa. */
  legacyImport(): Promise<number | null | 'offline'>;
  /** Carica nell'account un file di prima degli account, una volta sola (D107). */
  importLegacy(file: LocalCopy): Promise<string>;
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
