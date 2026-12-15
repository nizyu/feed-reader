import { mkdir } from 'node:fs/promises';
import { archiveDirectory, artifactDirectory, dataDirectory, infraWorkspace } from '../work-paths.mjs';

for (const directory of [dataDirectory, artifactDirectory, archiveDirectory, infraWorkspace]) {
  await mkdir(directory, { recursive: true });
}
