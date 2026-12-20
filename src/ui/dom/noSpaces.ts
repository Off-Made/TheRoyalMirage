/**
 * Nei campi password gli spazi non si possono scrivere (Mirko, 20/12):
 * si bloccano mentre si scrive e si tolgono se arrivano incollati.
 */
export function noSpaces(input: HTMLInputElement): HTMLInputElement {
  input.addEventListener('beforeinput', (e) => {
    if (e.data && /\s/.test(e.data) && e.inputType.startsWith('insert') && e.inputType !== 'insertFromPaste') e.preventDefault();
  });
  input.addEventListener('input', () => {
    if (!/\s/.test(input.value)) return;
    const pos = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, pos).replace(/\s+/g, '').length;
    input.value = input.value.replace(/\s+/g, '');
    input.setSelectionRange?.(before, before);
  });
  return input;
}
