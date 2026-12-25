import fs from 'node:fs';
import path from 'node:path';

const [upstream, output] = process.argv.slice(2);
if (!upstream || !output) throw new Error('Usage: node localize.mjs <generated schemas directory> <output directory>');
const root = path.resolve(upstream);
const dest = path.resolve(output);
for (const group of ['oxc', 'oxce']) {
  fs.mkdirSync(path.join(dest, group), { recursive: true });
  for (const name of fs.readdirSync(path.join(root, group)).filter(n => n.endsWith('.json')).sort()) {
    const doc = JSON.parse(fs.readFileSync(path.join(root, group, name), 'utf8'));
    let base = doc.$id || `https://openxcom.org/schemas/${group}/${name}`;
    const basePath = new URL(base).pathname.replace(/^\/schemas\//, '');
    // Some upstream generated IDs point to an OXC file that does not exist.
    if (!fs.existsSync(path.join(root, basePath))) base = `https://openxcom.org/schemas/${group}/${name}`;
    function visit(value) {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) { value.forEach(visit); return; }
      delete value.$id;
      for (const [key, child] of Object.entries(value)) {
        if (key === '$ref' && typeof child === 'string' && !child.startsWith('#')) {
          const url = new URL(child, base);
          if (url.hostname !== 'openxcom.org' || !url.pathname.startsWith('/schemas/')) throw new Error(`Unexpected reference ${child}`);
          const target = url.pathname.slice('/schemas/'.length);
          if (!fs.existsSync(path.join(root, target))) throw new Error(`Missing reference ${target}`);
          value[key] = path.posix.relative(group, target) + url.hash;
        } else visit(child);
      }
    }
    visit(doc);
    fs.writeFileSync(path.join(dest, group, name), JSON.stringify(doc, null, 2) + '\n');
  }
}
