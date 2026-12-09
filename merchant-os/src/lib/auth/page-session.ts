import { redirect } from 'next/navigation';
import { UnauthorizedError } from '@/lib/errors';

/** Page renders may run alongside their layout; a layout redirect alone cannot
 * prevent a child from throwing when its session has expired. API callers keep
 * their normal UnauthorizedError/401 behavior. */
export async function withPageSession<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof UnauthorizedError) redirect('/login');
    throw error;
  }
}
