import { describe, expect, it, vi } from 'vitest';
import { serializeTransaction } from './transaction-adapter';

type Transaction = Parameters<typeof serializeTransaction>[0];
const query = { sql: 'SELECT 1', args: [], argTypes: [] };
const result: Awaited<ReturnType<Transaction['queryRaw']>> = { columnNames: ['value'], columnTypes: [0], rows: [[1]] };
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return { provider: 'postgres', adapterName: 'synthetic-pg', options: { usePhantomQuery: false },
    queryRaw: vi.fn(async () => result), executeRaw: vi.fn(async () => 1), commit: vi.fn(async () => {}), rollback: vi.fn(async () => {}), ...overrides };
}

describe('transaction connection I/O ordering', () => {
  it('serializes relation reads, writes and commit on a single connection', async () => {
    const gate = deferred(), calls: string[] = [];
    const original = transaction({ queryRaw: vi.fn(async () => { calls.push('read'); await gate.promise; return result; }),
      executeRaw: vi.fn(async () => { calls.push('write'); return 2; }), commit: vi.fn(async () => { calls.push('commit'); }) });
    const serial = serializeTransaction(original);
    const read = serial.queryRaw(query), write = serial.executeRaw(query), commit = serial.commit();
    await Promise.resolve();
    expect(calls).toEqual(['read']);
    gate.resolve();
    await expect(read).resolves.toBe(result);
    await expect(write).resolves.toBe(2);
    await commit;
    expect(calls).toEqual(['read', 'write', 'commit']);
    expect(serial.options).toBe(original.options);
  });
  it('preserves the original query error and lets rollback finish afterwards', async () => {
    const error = new Error('synthetic query failure'), gate = deferred(), calls: string[] = [];
    const original = transaction({ queryRaw: vi.fn(async () => { calls.push('read'); await gate.promise; throw error; }),
      rollback: vi.fn(async () => { calls.push('rollback'); }) });
    const serial = serializeTransaction(original), read = serial.queryRaw(query), rollback = serial.rollback();
    const rejected = expect(read).rejects.toBe(error);
    await Promise.resolve(); expect(calls).toEqual(['read']);
    gate.resolve(); await rejected; await rollback;
    expect(calls).toEqual(['read', 'rollback']);
  });
  it('does not serialize independent transactions against each other', async () => {
    const gate = deferred(), calls: string[] = [];
    const make = (name: string) => serializeTransaction(transaction({ queryRaw: vi.fn(async () => { calls.push(name); await gate.promise; return result; }) }));
    const reads = [make('first').queryRaw(query), make('second').queryRaw(query)];
    await Promise.resolve(); expect(calls).toEqual(['first', 'second']);
    gate.resolve(); await Promise.all(reads);
  });
  it('preserves savepoint support, method context and ordering', async () => {
    const calls: string[] = [];
    const original = transaction({
      async createSavepoint(name) { expect(this).toBe(original); calls.push(`create:${name}`); },
      async rollbackToSavepoint(name) { expect(this).toBe(original); calls.push(`rollback:${name}`); },
      async releaseSavepoint(name) { expect(this).toBe(original); calls.push(`release:${name}`); },
    });
    const serial = serializeTransaction(original);
    await Promise.all([serial.createSavepoint!('one'), serial.rollbackToSavepoint!('one'), serial.releaseSavepoint!('one')]);
    expect(calls).toEqual(['create:one', 'rollback:one', 'release:one']);
    expect(serializeTransaction(transaction()).createSavepoint).toBeUndefined();
  });
});
