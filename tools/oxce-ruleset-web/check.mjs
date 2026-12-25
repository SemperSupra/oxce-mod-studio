import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const schemas = path.join(root, '.vscode/oxce-schemas');
let count = 0;
for (const group of ['oxc', 'oxce']) {
  for (const name of fs.readdirSync(path.join(schemas, group)).filter(n => n.endsWith('.json'))) {
    const file = path.join(schemas, group, name);
    const visit = value => {
      if (!value || typeof value !== 'object') return;
      if (typeof value.$ref === 'string' && !value.$ref.startsWith('#')) {
        const target = value.$ref.split('#')[0];
        if (!fs.existsSync(path.resolve(path.dirname(file), target))) throw new Error(`${file}: ${target}`);
      }
      Object.values(value).forEach(visit);
    };
    visit(JSON.parse(fs.readFileSync(file, 'utf8')));
    count++;
  }
}
const digest = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, '.vscode/extensions/oxce-ruleset-web-0.1.0.vsix'))).digest('hex');
if (digest !== 'f0e23a3af97829fe3079ee64fec687e622af8ebf5300217a016f2cb9f1e02391') throw new Error('VSIX digest mismatch');
console.log(`Validated ${count} schemas and bundled VSIX digest.`);
