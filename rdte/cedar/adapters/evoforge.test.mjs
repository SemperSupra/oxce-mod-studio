// Run in EvoForge's approved Trixie tooling container, never as a host project test.
// Mandatory integration inputs: EVOFORGE_SOURCE, EVOFORGE_DIST,
// EVOFORGE_PROJECTION_RELEASE, EVOFORGE_ADMITTED_RELEASE.
// These tests qualify a metadata adapter, not gameplay or release eligibility.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "../core.mjs";
import { projectEvoForge, evoForgeBuildBindings, evoForgeHostFromAdmission } from "./evoforge.mjs";

const PUBLIC_SOURCE = "d7921292749802f470f2c4452b3c24690e3ed08b";
const digest = data => createHash("sha256").update(data).digest("hex");
const gitBlob = data => createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");

function fixture() {
  const paths = ["LICENSE", "index.html", "assets/main.js", "assets/app.js", "assets/shared.js", "assets/app.css",
    "assets/unselected.js", "experiences/alife/index.html", "experiences/alife/webgpu-backend.js", "experiences/alife/compiled.wasm"];
  return {
    release: "evoforge:adapter-fixture:1",
    inventory: paths.map((path, i) => ({ path, sha256: digest(path), size: 10 + i })),
    catalog: { schemaVersion: 1, experiences: [
      { id: "mosaic", backends: ["cpu-canvas2d"] },
      { id: "alife", backends: ["webgpu"], plannedBackends: ["cpu-wasm-webgl2"] },
    ] },
    viteManifest: {
      "index.html": { file: "assets/main.js", imports: ["_shared.js"], dynamicImports: ["src/ui/app.ts", "src/ui/unselected.ts"] },
      "src/ui/app.ts": { file: "assets/app.js", imports: ["_shared.js"], css: ["assets/app.css"] },
      "src/ui/unselected.ts": { file: "assets/unselected.js" },
      "_shared.js": { file: "assets/shared.js" },
    },
    bindings: {
      "mosaic:cpu-canvas2d": { viteEntries: ["index.html", "src/ui/app.ts"], files: ["index.html"] },
      "alife:webgpu": { viteEntries: [], files: ["experiences/alife/index.html", "experiences/alife/webgpu-backend.js"] },
      "alife:cpu-wasm-webgl2": { viteEntries: [], files: ["experiences/alife/index.html", "experiences/alife/compiled.wasm"] },
    },
  };
}

const fixtureAdmission = Object.freeze({
  admittedRelease: "evoforge:adapter-fixture:1",
  admittedProfiles: ["evoforge:mosaic:cpu-canvas2d", "evoforge:alife:webgpu"],
});

test("shared static imports are retained once and unselected dynamic imports remain absent", () => {
  const input = fixture(), before = JSON.stringify(input);
  const manifest = projectEvoForge(input);
  const plan = resolve(manifest, { ...fixtureAdmission, job: "evoforge:mosaic", host: ["evoforge:admission:cpu-canvas2d"] });
  assert.deepEqual(plan.artifacts.map(row => row.url).sort(),
    ["LICENSE", "index.html", "assets/main.js", "assets/app.js", "assets/shared.js", "assets/app.css"].sort());
  assert.equal(plan.artifacts.filter(row => row.url === "assets/shared.js").length, 1);
  assert.equal(JSON.stringify(input), before, "projection must not rewrite source build metadata");
});

test("every profile retains emitted license notices without acquiring unrelated launcher resources", () => {
  const input = fixture();
  input.catalog.experiences[1].backends.push("cpu-wasm-webgl2");
  input.bindings["mosaic:cpu-canvas2d"].files.push("LICENSE");
  const manifest = projectEvoForge(input);
  for (const profile of manifest.profiles) {
    const plan = resolve(manifest, {
      admittedRelease: input.release,
      admittedProfiles: manifest.profiles.map(row => row.id),
      job: profile.job, profile: profile.id, host: profile.requires,
    });
    assert.equal(plan.artifacts.filter(row => row.url === "LICENSE").length, 1,
      `${profile.id} must retain one copy of the emitted notices`);
    if (profile.job === "evoforge:alife") {
      assert.equal(plan.artifacts.some(row => row.url === "index.html" || row.url.startsWith("assets/")), false,
        "notices must not pull the unrelated launcher or Mosaic runtime into Arena");
    }
  }
  const missing = fixture();
  missing.inventory = missing.inventory.filter(row => row.path !== "LICENSE");
  assert.throws(() => projectEvoForge(missing), /required emitted artifact missing: LICENSE/);
});

test("planned WASM stays unavailable even if a binding and WASM artifact exist", () => {
  const manifest = projectEvoForge(fixture());
  assert.equal(manifest.profiles.some(profile => profile.id.endsWith(":cpu-wasm-webgl2")), false);
  assert.equal(manifest.artifacts.some(row => row.url.endsWith("compiled.wasm")), false);
  assert.throws(() => resolve(manifest, { ...fixtureAdmission, job: "evoforge:alife", profile: "evoforge:alife:webgpu",
    host: ["evoforge:admission:cpu-wasm-webgl2"] }));
});

test("an emitted backend declaration cannot compensate for missing build artifacts", () => {
  const input = fixture();
  input.catalog.experiences[1].backends.push("cpu-wasm-webgl2");
  input.inventory = input.inventory.filter(row => !row.path.endsWith("compiled.wasm"));
  assert.throws(() => projectEvoForge(input), /required emitted artifact missing/);
});

test("missing entries, ambiguous inventory and unsafe bindings fail before resolution", () => {
  const missing = fixture(); delete missing.viteManifest["_shared.js"];
  assert.throws(() => projectEvoForge(missing), /required Vite entry missing/);
  const duplicate = fixture(); duplicate.inventory.push({ ...duplicate.inventory[0] });
  assert.throws(() => projectEvoForge(duplicate), /duplicate inventory path/);
  const traversal = fixture(); traversal.bindings["alife:webgpu"].files.push("../outside.js");
  assert.throws(() => projectEvoForge(traversal), /unsafe artifact path/);
});

test("raw graphics probes and pending checks never become provider admission", () => {
  assert.throws(() => evoForgeHostFromAdmission({ webgl2: { state: "eligible" } }), /unknown admission backend/);
  for (const state of ["not-checked", "checking", "unavailable"]) {
    assert.deepEqual(evoForgeHostFromAdmission({ webgpu: { state } }), []);
  }
  const host = evoForgeHostFromAdmission({ "cpu-canvas2d": { state: "eligible" }, webgpu: { state: "unavailable" } });
  assert.deepEqual(host, ["evoforge:admission:cpu-canvas2d"]);
  assert.equal(Object.isFrozen(host), true);
});

test("missing or unknown product bindings do not silently select a different experience", () => {
  const input = fixture(); delete input.bindings["alife:webgpu"];
  assert.throws(() => projectEvoForge(input), /missing binding/);
  const unknown = fixture(); unknown.catalog.experiences[1].backends = ["unreviewed-engine"];
  assert.throws(() => projectEvoForge(unknown), /unknown implemented backend/);
});

async function inventoryAt(root, prefix = "") {
  const rows = [];
  const entries = (await readdir(join(root, prefix), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    assert.equal(entry.isSymbolicLink(), false, `unexpected build symlink ${path}`);
    if (entry.isDirectory()) rows.push(...await inventoryAt(root, path));
    else if (entry.isFile()) {
      const bytes = await readFile(join(root, path));
      rows.push({ path, sha256: digest(bytes), size: bytes.length });
    }
  }
  return rows;
}

async function actualAdmission(sourceRoot, t) {
  const source = await readFile(join(sourceRoot, "src/runtime/admission.ts"));
  const experiences = await readFile(join(sourceRoot, "src/experiences.ts"));
  assert.equal(gitBlob(source), "429a75a811f8f1cfdf529492779ca284cc1b2b90");
  assert.equal(gitBlob(experiences), "0255b9d78ba0bfad2fb47fd6c7b75d13dc03fbdb");
  const require = createRequire(join(sourceRoot, "package.json"));
  const ts = require("typescript");
  const temporary = await mkdtemp(join(tmpdir(), "cedar-evo-admission-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const envToken = "import.meta.env.VITE_ARENA_DUAL_BACKEND";
  assert.equal(experiences.toString().split(envToken).length, 2);
  assert.equal(source.toString().split('"../experiences"').length, 2);
  const modules = {};
  for (const [label, flag] of [["single", "0"], ["dual", "1"]]) {
    const directory = join(temporary, label); await mkdir(directory);
    const options = { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 };
    // Apply the original build-time flag and temporary import location only.
    // These are source-contract fixtures; no browser/device admission is claimed.
    await writeFile(join(directory, "experiences.mjs"), ts.transpileModule(
      experiences.toString().replace(envToken, JSON.stringify(flag)), { compilerOptions: options }).outputText);
    await writeFile(join(directory, "admission.mjs"), ts.transpileModule(
      source.toString().replace('"../experiences"', '"./experiences.mjs"'), { compilerOptions: options }).outputText);
    modules[label] = await import(pathToFileURL(join(directory, "admission.mjs")).href);
  }
  return modules;
}

test("actual public EvoForge build and original admission contract project without product mutation", async t => {
  const sourceRoot = process.env.EVOFORGE_SOURCE, distRoot = process.env.EVOFORGE_DIST;
  const release = process.env.EVOFORGE_PROJECTION_RELEASE, admittedRelease = process.env.EVOFORGE_ADMITTED_RELEASE;
  assert.ok(sourceRoot && distRoot && release && admittedRelease,
    "mandatory actual-build inputs absent: set EVOFORGE_SOURCE, EVOFORGE_DIST, EVOFORGE_PROJECTION_RELEASE and EVOFORGE_ADMITTED_RELEASE in the Trixie container");
  const catalogBytes = await readFile(join(distRoot, "experiences.json"));
  const viteBytes = await readFile(join(distRoot, ".vite/manifest.json"));
  const catalog = JSON.parse(catalogBytes), viteManifest = JSON.parse(viteBytes);
  const inventory = await inventoryAt(distRoot);
  const inventoryRelease = "evoforge:sha256:" + digest(JSON.stringify(inventory));
  assert.equal(release, inventoryRelease, "projection identity must bind every emitted file's path, digest and size");
  assert.equal(admittedRelease, inventoryRelease, "the caller's bounded RDTE admission must name this exact emitted inventory");
  const bindings = evoForgeBuildBindings({ catalog, viteManifest, inventory });
  const manifest = projectEvoForge({ release, catalog, viteManifest, inventory, bindings });
  const sourceCatalog = await readFile(join(sourceRoot, "public/experiences.json"));
  assert.equal(gitBlob(sourceCatalog), "7c9bb71dd2d85fc0bee0dc6f8e6e5b8732d54d21");

  const { single, dual } = await actualAdmission(sourceRoot, t);
  const receipt = { schema: 1, cpu: { state: "eligible", reason: "contract fixture" },
    webgpu: { state: "unavailable", reason: "contract fixture", apiPresent: false, attempts: [] },
    webgl2: { state: "eligible", reason: "contract fixture" } };
  assert.equal(single.admission("cpu-wasm-webgl2", receipt).state, "unavailable",
    "the original single-backend build must not admit WASM from a WebGL probe");
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  try {
    Object.defineProperty(globalThis, "Worker", { configurable: true, writable: true, value: function WorkerPrerequisiteFixture() {} });
    assert.equal(dual.admission("cpu-wasm-webgl2", receipt).state, "eligible",
      "the original dual-build admission checks the WASM/worker prerequisites");
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else delete globalThis.Worker;
  }
  const cpuHost = evoForgeHostFromAdmission({ "cpu-canvas2d": single.admission("cpu-canvas2d", receipt),
    webgpu: single.admission("webgpu", receipt), "cpu-wasm-webgl2": single.admission("cpu-wasm-webgl2", receipt) });
  assert.deepEqual(cpuHost, ["evoforge:admission:cpu-canvas2d"]);

  // Explicit bounded RDTE admission; never production or physical-device qualification.
  const admittedProfiles = ["evoforge:mosaic:cpu-canvas2d", "evoforge:alife:webgpu"];
  assert.throws(() => resolve({ ...manifest, release: "evoforge:sha256:" + "0".repeat(64) },
    { job: "evoforge:mosaic", profile: admittedProfiles[0], host: cpuHost, admittedRelease, admittedProfiles }),
  error => error.code === "ADMISSION", "a changed inventory identity cannot inherit the previous profile admission");
  const mosaic = resolve(manifest, { job: "evoforge:mosaic", profile: admittedProfiles[0], host: cpuHost,
    admittedRelease, admittedProfiles });
  assert.ok(mosaic.artifacts.some(row => row.url === "index.html"));
  assert.equal(mosaic.artifacts.some(row => row.url.startsWith("experiences/alife/")), false);
  const gpuReceipt = { ...receipt, webgpu: { ...receipt.webgpu, state: "eligible", apiPresent: true } };
  const gpuHost = evoForgeHostFromAdmission({ webgpu: single.admission("webgpu", gpuReceipt) });
  const arena = resolve(manifest, { job: "evoforge:alife", profile: admittedProfiles[1], host: gpuHost,
    admittedRelease, admittedProfiles });
  assert.ok(arena.artifacts.some(row => row.url.endsWith("webgpu-backend.js")));
  assert.equal(arena.artifacts.some(row => row.url.endsWith("compiled.wasm")), false);
  assert.equal(arena.artifacts.some(row => row.url.startsWith("assets/")), false);
  for (const plan of [mosaic, arena]) {
    assert.equal(plan.artifacts.filter(row => row.url === "LICENSE").length, 1,
      "every actual build plan retains the publisher's emitted notices");
  }
  for (const plan of [mosaic, arena]) for (const row of plan.artifacts) {
    const bytes = await readFile(join(distRoot, row.url));
    assert.equal(digest(bytes), row.sha256);
    assert.equal(bytes.length, row.size);
  }
  const advertised = catalog.experiences.find(row => row.id === "alife").backends;
  assert.equal(manifest.profiles.some(row => row.id === "evoforge:alife:cpu-wasm-webgl2"), advertised.includes("cpu-wasm-webgl2"));
  assert.throws(() => resolve(manifest, { job: "evoforge:alife", profile: admittedProfiles[1], host: cpuHost,
    admittedRelease, admittedProfiles }), "an explicit GPU profile must not migrate to another numerical backend");
  const report = {
    kind: "evoforge-cedar-adapter-rdte", source: `https://github.com/SemperSupra/EvoForge/tree/${PUBLIC_SOURCE}`,
    catalogSHA256: digest(catalogBytes), viteManifestSHA256: digest(viteBytes), inventoryRelease,
    sourceAdmissionBlob: "429a75a811f8f1cfdf529492779ca284cc1b2b90",
    plans: [mosaic, arena], initializedRuntime: false, releaseAcceptance: false,
    limits: ["metadata projection and original admission source contracts only", "no browser or physical-device execution",
      "Mosaic support files are conservative; no minimal-byte or offline-completeness claim", "no cross-backend numerical equivalence or migration claim"],
  };
  if (process.env.EVOFORGE_REPORT_DIR) {
    await mkdir(process.env.EVOFORGE_REPORT_DIR, { recursive: true });
    await writeFile(join(process.env.EVOFORGE_REPORT_DIR, "evoforge-cedar-adapter.json"), JSON.stringify(report, null, 2) + "\n");
  }
  t.diagnostic(JSON.stringify({ kind: report.kind, catalogSHA256: report.catalogSHA256,
    profiles: manifest.profiles.map(row => row.id), plans: report.plans.map(plan => ({ profile: plan.profile, files: plan.artifacts.length,
      uniqueBytes: plan.uniqueBytes, materializedBytes: plan.materializedBytes })), initializedRuntime: false, releaseAcceptance: false }));
});
