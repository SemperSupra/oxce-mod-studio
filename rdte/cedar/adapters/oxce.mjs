// CDRE: OXCE runtime planning and host binding. No Blueprint generation or save ownership.
import { resolve } from '../core.mjs';
import { emscriptenPrerequisites } from '../emscripten-contract.mjs';

export const MODES = Object.freeze({ play: 'stock', debug: 'modlab', validate: 'modlab' });
const fail = message => { throw Object.assign(new Error(message), { code: 'OXCE_CONTRACT' }); };
export const requireValue = (ok, message) => { if (!ok) fail(message); };

export function pathFor(parent, relative) {
  requireValue(typeof relative === 'string' && relative.length > 0 && !/[\\%?#\u0000-\u001f]/u.test(relative) &&
    relative.split('/').every(part => part && part !== '.' && part !== '..') && !relative.includes(':'), 'Invalid OXCE resource path');
  return parent.slice(0, parent.lastIndexOf('/') + 1) + relative;
}

export function planOXCE(manifest, { mode, engineId, host, admittedProfiles, admittedRelease }) {
  requireValue(Object.hasOwn(MODES, mode) && MODES[mode] === engineId, 'Requested mode cannot substitute a different engine role');
  return resolve(manifest, { job: `oxce.${mode}`, profile: `oxce.${engineId}.${mode}`, host, admittedProfiles, admittedRelease });
}

/** Bind the plan back to actual host references before the existing loader runs. */
export function assertOXCEBindings(plan, { release, source, build, engineId, mode, engine }) {
  requireValue(Object.hasOwn(MODES, mode) && MODES[mode] === engineId && plan.job === `oxce.${mode}` &&
    plan.profile === `oxce.${engineId}.${mode}`, 'Host mode differs from the resolved job');
  const files = new Map(plan.artifacts.map(file => [file.url, file]));
  const reference = (entry, parent = '') => {
    const url = pathFor(parent, entry?.url), found = files.get(url);
    requireValue(found && found.sha256 === entry.sha256 && found.size === entry.size, `Host reference differs from Cedar plan: ${url}`);
    return url;
  };
  const sourcePath = reference(release.sourceSnapshot), buildPath = reference(release.gameBuild);
  source.files.forEach(file => reference(file, sourcePath));
  build.files.forEach(file => reference(file, buildPath));
  reference(build.pipelineReceipt, buildPath);
  release.workspaceAdapter.forEach(file => reference(file));
  const published = release.engines.find(item => item.id === engineId);
  requireValue(published, 'Engine is not selected by this plan');
  const parent = reference(published.manifest);
  if (engine) {
    const prerequisites = emscriptenPrerequisites(engine);
    requireValue(plan.requires.length === prerequisites.length && prerequisites.every(item => plan.requires.includes(item)),
      'Loaded engine prerequisites differ from the resolved Cedar profile');
    requireValue(engine.identity?.variant === engineId && engine.factory?.sha256 === engine.identity.factorySha256 &&
      engine.wasm?.sha256 === engine.identity.wasmSha256, 'Loaded engine/glue identity differs');
    reference(engine.factory, parent); reference(engine.wasm, parent);
    engine.resources.forEach(file => reference(file, parent));
  }
  return true;
}
