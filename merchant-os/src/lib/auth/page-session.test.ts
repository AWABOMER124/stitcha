import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedError, ForbiddenError } from '@/lib/errors';

const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect }));
import { withPageSession } from './page-session';

beforeEach(() => { redirect.mockReset().mockImplementation(() => { throw new Error('PAGE_LOGIN_REDIRECT'); }); });

describe('page session expiry', () => {
  it('redirects an expired session instead of rendering a page error', async () => {
    await expect(withPageSession(async () => { throw new UnauthorizedError('Expired'); })).rejects.toThrow('PAGE_LOGIN_REDIRECT');
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/login');
  });
  it('preserves permission failures and unexpected errors', async () => {
    for (const error of [new ForbiddenError('Denied'), new Error('Database unavailable')]) {
      await expect(withPageSession(async () => { throw error; })).rejects.toBe(error);
    }
    expect(redirect).not.toHaveBeenCalled();
  });
  it('returns authenticated page data unchanged', async () => {
    const data = { id: 'synthetic-user' };
    await expect(withPageSession(async () => data)).resolves.toBe(data);
    expect(redirect).not.toHaveBeenCalled();
  });
});
