/**
 * THE ROYAL MIRAGE — Stato del salvataggio online per il pallino in alto (3.12).
 * Lo calcola accountGate dal regista; il pallino lo ascolta.
 */
export type SaveStatus = 'hidden' | 'saved' | 'saving' | 'offline' | 'problem-rejected' | 'problem-version';

let status: SaveStatus = 'hidden';
const listeners = new Set<(s: SaveStatus) => void>();

export function getSaveStatus(): SaveStatus {
  return status;
}

export function setSaveStatus(s: SaveStatus): void {
  if (s === status) return;
  status = s;
  for (const l of listeners) l(s);
}

export function onSaveStatus(cb: (s: SaveStatus) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
