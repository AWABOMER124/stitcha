import { PrismaPg } from '@prisma/adapter-pg';

type PgAdapter = Awaited<ReturnType<PrismaPg['connect']>>;
type PgTransaction = Awaited<ReturnType<PgAdapter['startTransaction']>>;

/** Prisma can expand one nested operation into concurrent relation queries.
 * A transaction owns one pg client, so order its I/O explicitly rather than
 * relying on pg's deprecated client-side queue. Each transaction has its own
 * queue; independent pooled requests still run concurrently. */
export function serializeTransaction(transaction: PgTransaction): PgTransaction {
  let pending: Promise<void> = Promise.resolve();
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    // Keep rollback possible after a query fails; the caller retains the error.
    pending = result.then(() => undefined, () => undefined);
    return result;
  }
  const serial: PgTransaction = Object.create(transaction);
  serial.queryRaw = query => enqueue(() => transaction.queryRaw(query));
  serial.executeRaw = query => enqueue(() => transaction.executeRaw(query));
  serial.commit = () => enqueue(() => transaction.commit());
  serial.rollback = () => enqueue(() => transaction.rollback());
  if (transaction.createSavepoint) serial.createSavepoint = name => enqueue(() => transaction.createSavepoint!(name));
  if (transaction.rollbackToSavepoint) serial.rollbackToSavepoint = name => enqueue(() => transaction.rollbackToSavepoint!(name));
  if (transaction.releaseSavepoint) serial.releaseSavepoint = name => enqueue(() => transaction.releaseSavepoint!(name));
  return serial;
}

export class TransactionSafePrismaPg extends PrismaPg {
  async connect() {
    const adapter = await super.connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async isolation => serializeTransaction(await startTransaction(isolation));
    return adapter;
  }
}
