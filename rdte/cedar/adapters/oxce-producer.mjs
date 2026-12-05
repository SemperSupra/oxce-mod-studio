// Cedar build-side adapter: derive the OXCE Cabin Blueprint from verified package metadata.
import { MODES, requireValue, pathFor } from './oxce.mjs';
import { emscriptenPrerequisites } from '../emscripten-contract.mjs';

/** Input index and manifests must come from the host's verified package build. */
export function projectOXCE({ releaseId, release, index, source, build, engines, shell }) {
  requireValue(release?.format === 'oxce-workshop/release/v1' && Array.isArray(release.engines), 'Unsupported OXCE release');
  requireValue(index?.format === 'oxce-workshop/precache/v1' && Array.isArray(index.files), 'Unsupported OXCE index');
  requireValue(Array.isArray(shell) && shell.length > 0 && Array.isArray(source?.files) && Array.isArray(build?.files), 'Missing explicit OXCE closure');
  const artifacts = index.files.map((file, i) => ({ id: `oxce.file.${i}`, url: file.url, sha256: file.sha256, size: file.size }));
  const byURL = new Map(artifacts.map(file => [file.url, file]));
  requireValue(byURL.size === artifacts.length, 'Duplicate OXCE resource URL');
  const known = url => { requireValue(byURL.has(url), `Missing OXCE resource: ${url}`); return byURL.get(url).id; };
  const reference = (entry, parent = '') => {
    requireValue(entry && typeof entry.url === 'string', 'Missing OXCE resource reference');
    const url = pathFor(parent, entry.url), found = byURL.get(url);
    requireValue(found && found.sha256 === entry.sha256 && found.size === entry.size, `Conflicting OXCE reference: ${url}`);
    return found.id;
  };
  const sourceID = reference(release.sourceSnapshot), buildID = reference(release.gameBuild);
  const sourcePath = release.sourceSnapshot.url, buildPath = release.gameBuild.url;
  const components = [
    { id: 'oxce.source', requires: [], artifacts: [sourceID, ...source.files.map(file => reference(file, sourcePath))] },
    { id: 'oxce.build', requires: ['oxce.source'], artifacts: [buildID, reference(build.pipelineReceipt, buildPath)] },
    { id: 'oxce.shell', requires: ['oxce.build'], artifacts: [...shell.map(known), ...release.workspaceAdapter.map(file => reference(file))] },
    { id: 'oxce.game', requires: ['oxce.build'], artifacts: build.files.map(file => reference(file, buildPath)) },
  ];
  const profiles = [], seen = new Set();
  for (const published of release.engines) {
    requireValue(['stock', 'modlab'].includes(published.id) && !seen.has(published.id), 'Invalid or duplicate OXCE runtime');
    seen.add(published.id);
    const manifestID = reference(published.manifest), parent = published.manifest.url, engine = engines[published.id];
    requireValue(engine?.identity?.variant === published.id && Array.isArray(engine.resources), 'Engine identity differs from selected OXCE runtime');
    requireValue(engine.factory?.sha256 === engine.identity.factorySha256 && engine.wasm?.sha256 === engine.identity.wasmSha256, 'Engine/glue identities disagree');
    const prerequisites = emscriptenPrerequisites(engine);
    const id = `oxce.engine.${published.id}`;
    components.push({ id, requires: [], artifacts: [manifestID, reference(engine.factory, parent), reference(engine.wasm, parent),
      ...engine.resources.map(file => reference(file, parent))] });
    for (const [mode, variant] of Object.entries(MODES)) {
      if (variant === published.id) profiles.push({ id: `oxce.${variant}.${mode}`, job: `oxce.${mode}`,
        requires: prerequisites, roots: ['oxce.shell', 'oxce.game', id] });
    }
  }
  // Qualification/admission is intentionally not inferred from release labels.
  for (const component of components) component.artifacts = [...new Set(component.artifacts)];
  const required = new Set(components.flatMap(component => component.artifacts));
  return { schema: 1, release: releaseId, artifacts: artifacts.filter(file => required.has(file.id)), components, profiles };
}
