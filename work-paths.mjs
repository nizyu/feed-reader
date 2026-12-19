import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const work = fileURLToPath(new URL('./work/', import.meta.url));

export const dataDirectory = join(work, 'data');
export const artifactDirectory = join(work, 'artifact');
export const infraWorkspace = join(work, 'infra');
export const extractorsDirectory = join(work, 'extractors');
export const bodyLoadersDirectory = join(work, 'body-loaders');

export const siteDirectory = join(artifactDirectory, 'site');
export const collectorDirectory = join(artifactDirectory, 'feed-collector');
export const recommendationsDirectory = join(artifactDirectory, 'recommendations');
export const archiveDirectory = join(artifactDirectory, 'archives');

export const dailyFile = join(dataDirectory, 'daily.xml');
