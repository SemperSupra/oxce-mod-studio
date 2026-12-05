/**
 * Project an existing EvoForge build into Cedar's delivery contract.
 *
 * Inputs come from the emitted experiences.json, Vite manifest and a hashed
 * inventory of that same build. Bindings identify the existing host's entry
 * points and non-Vite resources; they are not download or execution hooks.
 *
 * Source contract inspected at public SemperSupra/EvoForge commit
 * d7921292749802f470f2c4452b3c24690e3ed08b (MIT): src/experiences.ts,
 * src/runtime/admission.ts, scripts/assemble-arena-dual.mjs and
 * scripts/split-arena-backend.mjs. No product implementation is copied here.
 *
 * A source catalog may describe CPU/WASM as planned. Only backends in the
 * actual emitted catalog are projected. Admission and release qualification
 * remain separate inputs; neither a planned backend nor an available link is
 * evidence of an initialized engine. This adapter does not probe or load it.
 */

export const EVOFORGE_BACKENDS = Object.freeze([
  "cpu-canvas2d", "webgpu", "cpu-wasm-webgl2",
]);

const BACKENDS = new Set(EVOFORGE_BACKENDS);
const PROBE_STATES = new Set(["not-checked", "checking", "eligible", "unavailable"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function insist(condition, message) {
  if (!condition) throw new TypeError(`EvoForge projection: ${message}`);
}

function strings(value, label) {
  insist(Array.isArray(value), `${label} must be an array`);
  insist(value.every(item => typeof item === "string" && item.length > 0), `${label} must contain nonempty strings`);
  insist(new Set(value).size === value.length, `${label} contains duplicates`);
  return value;
}

function relativePath(value) {
  insist(typeof value === "string" && value.length > 0 && value.length <= 1024 && value.trim() === value,
    "artifact path must be a nonempty relative path");
  insist(!/[\\%?#:\u0000-\u001f\u007f]/u.test(value)
    && value.split("/").every(part => part.length > 0 && part !== "." && part !== ".."),
  `unsafe artifact path: ${value}`);
  return value;
}

/**
 * @param {object} input
 * @param {string} input.release Exact source/build identity chosen by the publisher.
 * @param {object} input.catalog The actual emitted experiences.json.
 * @param {object} input.viteManifest The actual emitted .vite/manifest.json.
 * @param {Array<{path:string,sha256:string,size:number,mediaType?:string}>} input.inventory
 *   Must include the emitted root LICENSE notices for every materialized profile.
 * @param {Object<string,{viteEntries:string[],files:string[]}>} input.bindings
 *   Keys are "experienceId:backendId". Vite entries follow their static imports;
 *   dynamic entries must be explicitly named. files covers existing runtime
 *   resources that Vite does not describe, including worker/engine artifacts.
 */
export function projectEvoForge({ release, catalog, viteManifest, inventory, bindings }) {
  insist(typeof release === "string" && release.length > 0, "release identity is required");
  insist(isRecord(catalog) && catalog.schemaVersion === 1 && Array.isArray(catalog.experiences),
    "expected emitted experience catalog schemaVersion 1");
  insist(catalog.experiences.length > 0, "catalog has no experiences");
  insist(isRecord(viteManifest), "Vite manifest must be an object");
  insist(isRecord(bindings), "explicit entry/resource bindings are required");
  insist(Array.isArray(inventory), "hashed emitted-file inventory is required");

  const files = new Map();
  for (const row of inventory) {
    insist(isRecord(row), "inventory entry must be an object");
    const path = relativePath(row.path);
    insist(!files.has(path), `duplicate inventory path: ${path}`);
    insist(typeof row.sha256 === "string" && /^[a-f0-9]{64}$/.test(row.sha256), `invalid SHA-256 for ${path}`);
    insist(Number.isSafeInteger(row.size) && row.size >= 0, `invalid byte size for ${path}`);
    insist(row.mediaType === undefined || (typeof row.mediaType === "string" && row.mediaType.length > 0),
      `invalid media type for ${path}`);
    files.set(path, { ...row });
  }
  const artifactIds = new Map([...files.keys()].sort().map((path, i) => [path, `evoforge:artifact:${i}`]));
  const artifacts = new Map();
  const components = new Map();
  const keys = Object.keys(viteManifest).sort();
  const chunkIds = new Map(keys.map((key, i) => [key, `evoforge:vite:${i}`]));
  const visiting = new Set();

  function artifact(path) {
    relativePath(path);
    const row = files.get(path);
    insist(row !== undefined, `required emitted artifact missing: ${path}`);
    const id = artifactIds.get(path);
    if (!artifacts.has(id)) {
      artifacts.set(id, {
        id, url: path, sha256: row.sha256, size: row.size,
        ...(row.mediaType === undefined ? {} : { mediaType: row.mediaType }),
      });
    }
    return id;
  }

  function viteEntry(key) {
    insist(Object.hasOwn(viteManifest, key), `required Vite entry missing: ${key}`);
    const id = chunkIds.get(key);
    if (components.has(id)) return id;
    insist(!visiting.has(key), `cyclic Vite imports at ${key}`);
    insist(visiting.size < 512, "Vite import depth exceeds the bounded adapter limit");
    visiting.add(key);
    const entry = viteManifest[key];
    insist(isRecord(entry) && typeof entry.file === "string", `invalid Vite entry: ${key}`);
    const requires = strings(entry.imports ?? [], `${key}.imports`).map(viteEntry);
    const paths = [entry.file, ...strings(entry.css ?? [], `${key}.css`), ...strings(entry.assets ?? [], `${key}.assets`)];
    components.set(id, { id, requires, artifacts: [...new Set(paths)].map(artifact) });
    visiting.delete(key);
    return id;
  }

  // Every independently materialized experience retains the publisher's emitted
  // notices, including Arena profiles that do not need the launcher resources.
  const noticesId = "evoforge:notices";
  components.set(noticesId, { id: noticesId, requires: [], artifacts: [artifact("LICENSE")] });
  const profiles = [];
  const experienceIds = new Set();
  for (const experience of catalog.experiences) {
    insist(isRecord(experience) && typeof experience.id === "string"
      && /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(experience.id), "invalid experience identifier");
    insist(!experienceIds.has(experience.id), `duplicate experience: ${experience.id}`);
    experienceIds.add(experience.id);
    const backends = strings(experience.backends, `${experience.id}.backends`);
    insist(backends.length > 0, `no implemented backend for ${experience.id}`);
    for (const backend of backends) {
      insist(BACKENDS.has(backend), `unknown implemented backend: ${backend}`);
      const key = `${experience.id}:${backend}`;
      insist(Object.hasOwn(bindings, key) && isRecord(bindings[key]), `missing binding: ${key}`);
      const binding = bindings[key];
      const entries = strings(binding.viteEntries, `${key}.viteEntries`);
      const extraFiles = strings(binding.files, `${key}.files`);
      insist(entries.length + extraFiles.length > 0, `empty binding: ${key}`);
      const componentId = `evoforge:provider:${key}`;
      components.set(componentId, {
        id: componentId,
        requires: [noticesId, ...entries.map(viteEntry)],
        artifacts: extraFiles.map(artifact),
      });
      profiles.push({
        id: `evoforge:${key}`,
        job: `evoforge:${experience.id}`,
        requires: [`evoforge:admission:${backend}`],
        roots: [componentId],
      });
    }
  }
  return { schema: 1, release, artifacts: [...artifacts.values()], components: [...components.values()], profiles };
}

/**
 * Project results of the existing admission(backend, runtimeReceipt) function.
 * Pass a map keyed by BackendId, not the raw graphics RuntimeReceipt. In
 * particular, a successful WebGL2 pixel probe alone is not WASM admission.
 * This reports prerequisites only; it does not mark a provider active, grant
 * release qualification, or permit migration of a running simulation.
 */
export function evoForgeHostFromAdmission(receiptsByBackend) {
  insist(isRecord(receiptsByBackend), "backend admission receipts must be an object");
  for (const key of Object.keys(receiptsByBackend)) insist(BACKENDS.has(key), `unknown admission backend: ${key}`);
  const host = [];
  for (const backend of EVOFORGE_BACKENDS) {
    if (!Object.hasOwn(receiptsByBackend, backend)) continue;
    const receipt = receiptsByBackend[backend];
    insist(isRecord(receipt) && PROBE_STATES.has(receipt.state), `invalid admission receipt for ${backend}`);
    if (receipt.state === "eligible") host.push(`evoforge:admission:${backend}`);
  }
  return Object.freeze(host);
}

/**
 * Explicit bindings for the inspected existing EvoForge build layout.
 * Run the existing split-arena-backend build step before using Arena bindings.
 * The dual backend requires the existing assembly step and its real output.
 *
 * The Mosaic registry currently packages several exact engine versions together;
 * this function does not pretend they are separate downloadable implementations.
 * Non-Vite root support files are retained conservatively, including emitted
 * worker resources. This is not a minimal-byte or offline-completeness claim.
 */
export function evoForgeBuildBindings({ catalog, viteManifest, inventory }) {
  insist(isRecord(catalog) && Array.isArray(catalog.experiences), "catalog is required for build bindings");
  insist(isRecord(viteManifest) && Array.isArray(inventory), "build metadata is required for bindings");
  const paths = inventory.map(row => relativePath(row.path));
  const site = "experiences/alife/";
  const cpuFiles = [
    "arena-cpu-backend.js", "arena-wasm-worker.js", "arena-host-contract.js",
    "webgl-renderer.js", "render-shaders.js", "compiled-contract.js", "compiled.js", "compiled.wasm",
  ].map(name => site + name);
  const gpuFile = site + "webgpu-backend.js";
  const backendFiles = new Set([gpuFile, ...cpuFiles]);
  const sharedArena = paths.filter(path => path.startsWith(site) && !backendFiles.has(path));
  const viteFiles = new Set(Object.values(viteManifest).flatMap(entry => {
    insist(isRecord(entry), "invalid Vite build record");
    return [entry.file, ...(entry.css ?? []), ...(entry.assets ?? [])];
  }));
  const supportFiles = paths.filter(path => !path.startsWith(site) && !path.startsWith(".vite/") && !viteFiles.has(path));
  const bindings = {};
  for (const experience of catalog.experiences) {
    insist(isRecord(experience), "invalid experience for build bindings");
    for (const backend of strings(experience.backends, `${experience.id}.backends`)) {
      const key = `${experience.id}:${backend}`;
      if (key === "mosaic:cpu-canvas2d") {
        insist(Object.hasOwn(viteManifest, "index.html"), "Vite application entry is missing");
        const app = Object.keys(viteManifest).find(name => name === "src/ui/app.ts" || viteManifest[name].src === "src/ui/app.ts");
        insist(app !== undefined, "Vite Mosaic dynamic entry is missing");
        const workers = Object.keys(viteManifest).filter(name => name === "src/workers/worker.ts" || viteManifest[name].src === "src/workers/worker.ts");
        bindings[key] = { viteEntries: ["index.html", app, ...workers], files: [...new Set(["index.html", ...supportFiles])] };
      } else if (key === "alife:webgpu" || key === "alife:cpu-wasm-webgl2") {
        const specific = backend === "webgpu" ? [gpuFile] : cpuFiles;
        bindings[key] = { viteEntries: [], files: [...new Set([site + "index.html", ...sharedArena, ...specific])] };
      } else {
        throw new TypeError(`EvoForge projection: no reviewed build binding for ${key}`);
      }
    }
  }
  return bindings;
}
