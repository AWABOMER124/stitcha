import { customAlphabet } from 'nanoid';

// Keep references as strings: 20 decimal digits exceed JavaScript's safe integer
// range. Secure randomness also avoids leaking another merchant's order volume.
const digits = customAlphabet('0123456789', 19);

export function generateWaslaReference(kind: 'order' | 'shipment' | 'return' = 'order'): string {
  return `${{ order: '1', shipment: '2', return: '3' }[kind]}${digits()}`;
}
