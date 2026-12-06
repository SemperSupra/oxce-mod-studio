#!/usr/bin/env node
// Build-side identity producer. Run inside EvoForge's approved tooling container.
// Usage: node inventory-evoforge.mjs DIST [--inventory REPORT.json]
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, relative, isAbsolute, dirname, sep, join } from "node:path";
import { pathToFileURL } from "node:url";

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

export async function inventoryEvoForge(root, prefix = "") {
  if (!prefix) {
    const info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("DIST must be a real directory");
  }
  const rows = [];
  const entries = (await readdir(join(root, prefix), { withFileTypes: true }))
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Unexpected build symlink: ${path}`);
    if (entry.isDirectory()) rows.push(...await inventoryEvoForge(root, path));
    else if (entry.isFile()) {
      const bytes = await readFile(join(root, path));
      rows.push({ path, sha256: sha256(bytes), size: bytes.length });
    } else throw new Error(`Unexpected non-file build entry: ${path}`);
  }
  return rows;
}

export function evoForgeInventoryRelease(inventory) {
  return "evoforge:sha256:" + sha256(JSON.stringify(inventory));
}

async function main(args) {
  if (!(args.length === 1 || (args.length === 3 && args[1] === "--inventory"))) {
    throw new Error("Usage: node inventory-evoforge.mjs DIST [--inventory REPORT.json]");
  }
  const root = resolve(args[0]);
  const inventory = await inventoryEvoForge(root);
  if (!inventory.length) throw new Error("DIST contains no emitted files");
  const release = evoForgeInventoryRelease(inventory);
  if (args.length === 3) {
    const report = resolve(args[2]), inside = relative(root, report);
    if (inside === "" || (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(".." + sep))) {
      throw new Error("Inventory report must be outside DIST so it cannot change the inventoried payload");
    }
    await mkdir(dirname(report), { recursive: true });
    await writeFile(report, JSON.stringify({ schema: 1, release, inventory }, null, 2) + "\n");
  }
  process.stdout.write(release + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(String(error.message ?? error) + "\n");
    process.exitCode = 1;
  });
}
