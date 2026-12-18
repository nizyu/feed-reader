import { readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractorsDirectory } from '../work-paths.mjs';
import { feedIdPattern } from './feed-config.mjs';

export async function listExtractors(directory = process.env.FEED_EXTRACTORS_DIR) {
  const root = resolve(directory ?? extractorsDirectory);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (directory === undefined && error.code === 'ENOENT') return [];
    throw error;
  }
  const ids = entries.filter(entry => entry.isDirectory() && feedIdPattern.test(entry.name))
    .map(entry => entry.name).sort();
  return Promise.all(ids.map(async id => {
    const file = resolve(root, id, 'extract.mjs');
    const moduleFile = await stat(file).catch(error => {
      if (error.code === 'ENOENT') throw new Error(`Missing extract.mjs for feed ${id}.`);
      throw error;
    });
    if (!moduleFile.isFile()) throw new Error(`Expected extract.mjs to be a file for feed ${id}.`);
    return { id, file };
  }));
}

export async function loadExtractors(directory) {
  const modules = await listExtractors(directory);
  return new Map(await Promise.all(modules.map(async ({ id, file }) => {
    const { extract } = await import(pathToFileURL(file).href);
    if (typeof extract !== 'function') throw new Error(`Feed extractor ${id} must export an extract function.`);
    return [id, extract];
  })));
}
