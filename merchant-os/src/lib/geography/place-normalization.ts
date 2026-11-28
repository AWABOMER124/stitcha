export function normalizePlace(value: string | null | undefined) {
  return (value ?? '').normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
}
