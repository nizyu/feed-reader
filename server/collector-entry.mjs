import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadExtractors } from './feed-extractors.mjs';
import { collectSnapshots } from './snapshot-handler.mjs';

const directory = fileURLToPath(new URL('./extractors/', import.meta.url));
const extractors = existsSync(directory) ? await loadExtractors(directory) : new Map();

export const handler = () => collectSnapshots(extractors);
