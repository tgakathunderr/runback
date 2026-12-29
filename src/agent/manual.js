import { COMPONENTS, COMPONENT_NAMES } from '../core/components.js';
import { guide, TOPIC_NAMES, type, value } from './guide.js';

const TITLES = { start: 'Start here', scripts: 'Scripts', scene: 'Scenes and settings', world: 'Big worlds', input: 'Input plans', assets: 'Assets', look: 'Light, materials and effects', builds: 'Builds', multiplayer: 'Several players', testing: 'Tests' };
const cell = (s) => String(s).replaceAll('|', '\\|').replaceAll('\n', ' ');
const fields = (n) => Object.entries(COMPONENTS[n].fields).map(([k, fd]) => `| \`${k}\` | ${cell(type(fd))} | ${cell(value(fd.d))} | ${cell(fd.doc || '')} |`).join('\n');
const component = (n) => `### ${n}\n\n${COMPONENTS[n].doc}\n\n| Field | Type | Default | Meaning |\n|---|---|---|---|\n${fields(n)}`;

/** The whole guide as one Markdown page, for people. */
export function manual() {
  const topics = TOPIC_NAMES.filter((t) => t !== 'components').map((t) => `## ${TITLES[t] || t}\n\n\`\`\`text\n${guide(t)}\n\`\`\``);
  return `# Runback manual

Written for agents, who read it a topic at a time with \`guide\`. This page is generated from the engine by \`npm run docs\`; don't edit it.

${topics.join('\n\n')}

## Components

${COMPONENT_NAMES.map(component).join('\n\n')}
`;
}
