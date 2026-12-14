/**
 * Pulse-II's month feeds are read-only, but their joins can legitimately exceed the API pool's normal five-second
 * statement limit at large sites. Give only one bounded feed calculation a longer window. Writes and every other API
 * request keep the normal pool limits.
 */
export async function integrationRead(db, work, timeoutMs = 85_000) {
  if (typeof db?.connect !== 'function') return work(db); // small in-memory test databases
  const client = await db.connect();
  const read = {
    query(text, values) {
      const config = typeof text === 'string' ? {text, values} : {...text};
      config.query_timeout = Math.max(Number(config.query_timeout) || 0, timeoutMs);
      return client.query(config);
    }
  };
  try {
    await read.query('BEGIN READ ONLY');
    await read.query(`SET LOCAL statement_timeout = '${timeoutMs}ms'`);
    const result = await work(read);
    await read.query('COMMIT');
    return result;
  } catch (error) {
    try { await read.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}
