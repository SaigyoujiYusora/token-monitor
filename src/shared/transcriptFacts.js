'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { sharedDataDir } = require('./config');

// Reuse only derived metadata. The scanner still owns all usage counters.
// A new archive version, replacement or in-place edit invalidates its entry.
const MAX_ROWS = 20000;
const MAX_BYTES = 12 * 1024 * 1024;

function revision(file) {
  try {
    const stat = fs.lstatSync(file, { bigint: true });
    if (!stat.isFile()) return '';
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  } catch { return ''; }
}

function createTranscriptFacts(directory = sharedDataDir()) {
  const target = path.join(directory, 'transcript-facts-v1.json');
  const rows = new Map();
  let dirty = false;
  try {
    if (fs.statSync(target).size <= MAX_BYTES) {
      const saved = JSON.parse(fs.readFileSync(target, 'utf8'));
      if (Array.isArray(saved)) {
        for (const row of saved.slice(-MAX_ROWS)) {
          if (Array.isArray(row) && typeof row[0] === 'string' && row[1] && typeof row[1] === 'object') {
            rows.set(row[0], row[1]);
          }
        }
      }
    }
  } catch { /* Empty or unreadable caches are rebuilt from the sources. */ }

  function lookup(file, scope) {
    const stamp = revision(file);
    if (!stamp) return null;
    const key = createHash('sha256').update(JSON.stringify([scope, file])).digest('hex');
    const cached = rows.get(key);
    return {
      value: cached?.stamp === stamp ? cached.value : null,
      save(value) {
        if (stamp !== revision(file)) return;
        rows.delete(key);
        rows.set(key, { stamp, value });
        if (rows.size > MAX_ROWS) rows.delete(rows.keys().next().value);
        dirty = true;
      }
    };
  }

  async function flush() {
    if (!dirty) return;
    const temp = target + '.' + randomUUID() + '.tmp';
    try {
      const data = JSON.stringify([...rows]);
      if (Buffer.byteLength(data) > MAX_BYTES) return;
      await fs.promises.mkdir(directory, { recursive: true });
      await fs.promises.writeFile(temp, data, { flag: 'wx', mode: 0o600 });
      await fs.promises.rename(temp, target);
      dirty = false;
    } catch {
      await fs.promises.unlink(temp).catch(() => {});
    }
  }
  return { lookup, flush, get size() { return rows.size; } };
}

module.exports = { createTranscriptFacts };
