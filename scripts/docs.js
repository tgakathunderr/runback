import { writeFileSync } from 'node:fs';
import { manual } from '../src/agent/manual.js';

writeFileSync(new URL('../docs/manual.md', import.meta.url), manual());
