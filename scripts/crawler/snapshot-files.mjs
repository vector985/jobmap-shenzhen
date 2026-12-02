import fs from 'node:fs/promises';
import path from 'node:path';

export async function readOfficialSnapshot(dataDirectory, sourceId) {
  for (const directory of ['official', 'snapshot-seed']) {
    try {
      return JSON.parse(await fs.readFile(path.join(dataDirectory, directory, sourceId + '.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return null;
}
