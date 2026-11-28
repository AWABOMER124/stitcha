import { nanoid } from 'nanoid';
import { generateWaslaReference } from './wasla-reference';

/** Public order references use decimal digits; internal IDs remain opaque. */
export const generateOrderNumber = generateWaslaReference;

/** Generate a short unique ID */
export function generateId(): string {
  return nanoid(12);
}
