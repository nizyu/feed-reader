import { mkdir } from 'node:fs/promises';
import { archiveDirectory, artifactDirectory, dataDirectory, extractorsDirectory, infraWorkspace } from '../work-paths.mjs';

for (const directory of [dataDirectory, artifactDirectory, archiveDirectory, extractorsDirectory, infraWorkspace]) {
  await mkdir(directory, { recursive: true });
}
