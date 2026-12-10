import { createHash, createHmac, randomBytes } from 'node:crypto';

const minutes = n => n * 60_000;
const day = minutes(1440);
export const digest = value => createHash('sha256').update(value).digest('hex');
export const keyed = (key, value) => createHmac('sha256', key).update(value).digest('hex');

export class LoginStore {
  constructor(storage, secret) {
    this.storage = storage;
    this.secret = secret;
    this.sql = storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS followers (person TEXT PRIMARY KEY, active INTEGER, changed INTEGER);
      CREATE TABLE IF NOT EXISTS codes (person TEXT PRIMARY KEY, hash TEXT UNIQUE, seed TEXT, expires INTEGER);
      CREATE TABLE IF NOT EXISTS seen (id TEXT PRIMARY KEY, expires INTEGER);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, person TEXT, expires INTEGER);
      CREATE INDEX IF NOT EXISTS sessions_person ON sessions(person);
      CREATE TABLE IF NOT EXISTS attempts (scope TEXT PRIMARY KEY, hits INTEGER, expires INTEGER);
      CREATE TABLE IF NOT EXISTS editions (id TEXT PRIMARY KEY, published INTEGER, body BLOB);
    `);
  }

  first(query, ...params) { return this.sql.exec(query, ...params).toArray()[0]; }
  known(person) { return this.first('SELECT active, changed FROM followers WHERE person=?', person); }

  follow(person, active, timestamp) {
    this.storage.transactionSync(() => {
      const previous = this.known(person);
      // When both events have the same second, cancellation takes precedence.
      if (previous && (previous.changed > timestamp || (previous.changed === timestamp && !previous.active))) return;
      this.sql.exec('INSERT OR REPLACE INTO followers VALUES (?,?,?)', person, Number(active), timestamp);
      if (!active) {
        this.sql.exec('DELETE FROM codes WHERE person=?', person);
        this.sql.exec('DELETE FROM sessions WHERE person=?', person);
      }
    });
  }

  digits(seed) {
    return String(parseInt(keyed(this.secret, 'otp:' + seed).slice(0, 12), 16) % 100_000_000).padStart(8, '0');
  }

  issue(person, msgId, sentAt, now) {
    return this.storage.transactionSync(() => {
      const follow = this.known(person);
      if (!follow?.active || sentAt < follow.changed) return null;
      const id = digest(person + ':' + msgId);
      const existing = this.first('SELECT seed FROM codes WHERE person=? AND expires>?', person, now);
      if (this.first('SELECT id FROM seen WHERE id=?', id)) return existing ? this.digits(existing.seed) : null;
      this.sql.exec('INSERT INTO seen VALUES (?,?)', id, now + minutes(12));
      if (existing) return this.digits(existing.seed);
      for (let i = 0; i < 8; i++) {
        const seed = randomBytes(24).toString('hex');
        const code = this.digits(seed);
        const hash = keyed(this.secret, 'code:' + code);
        if (this.first('SELECT hash FROM codes WHERE hash=?', hash)) continue;
        this.sql.exec('INSERT OR REPLACE INTO codes VALUES (?,?,?,?)', person, hash, seed, now + minutes(5));
        return code;
      }
      throw Error('Code generation unavailable');
    });
  }

  redeem(code, network, now) {
    return this.storage.transactionSync(() => {
      const buckets = [[keyed(this.secret, 'ip:' + network), 8], ['global', 240]];
      for (const [scope, limit] of buckets) {
        const row = this.first('SELECT hits FROM attempts WHERE scope=? AND expires>?', scope, now);
        if (row?.hits >= limit) return { status: 429 };
      }
      const hash = keyed(this.secret, 'code:' + code);
      const row = /^\d{8}$/.test(code) && this.first('SELECT person FROM codes WHERE hash=? AND expires>?', hash, now);
      if (!row || !this.known(row.person)?.active) {
        for (const [scope] of buckets) this.sql.exec(`INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(scope) DO UPDATE SET
          hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
          expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END`, scope, now + minutes(5), now, now);
        return { status: 401 };
      }
      this.sql.exec('DELETE FROM codes WHERE hash=?', hash);
      const token = randomBytes(32).toString('hex'), expires = now + day;
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', digest(token), row.person, expires);
      return { status: 200, token, expires };
    });
  }

  session(token, now) {
    return this.first('SELECT person, expires FROM sessions WHERE hash=? AND expires>?', digest(token), now);
  }
  logout(token) { this.sql.exec('DELETE FROM sessions WHERE hash=?', digest(token)); }
  publish(id, body, now) { this.sql.exec('INSERT OR REPLACE INTO editions VALUES (?,?,?)', id, now, body); }
  edition(id) { return this.first('SELECT body FROM editions WHERE id=?', id)?.body; }

  cleanup(now) {
    for (const table of ['codes', 'seen', 'sessions', 'attempts']) this.sql.exec('DELETE FROM ' + table + ' WHERE expires<=?', now);
    this.sql.exec('DELETE FROM followers WHERE active=0 AND changed<?', now - day);
    this.sql.exec('DELETE FROM editions WHERE published<? AND id!=(SELECT id FROM editions ORDER BY published DESC LIMIT 1)', now - 14 * day);
  }
}
