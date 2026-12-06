/**
 * Transport-independent resolution of publisher-defined capability profiles.
 *
 * This module validates consistency, not publisher authenticity or semantic
 * compatibility. The host supplies admittedProfiles from its own qualification
 * evidence. It also owns observations, acquisition, verification and lifecycle.
 */

export const LIMITS = Object.freeze({
  artifacts: 20_000,
  components: 4_096,
  profiles: 1_024,
  references: 100_000,
  capabilities: 256,
  idLength: 256,
  urlLength: 1_024,
  objectBytes: 512 * 1024 * 1024,
});

export class CedarError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CedarError';
    this.code = code;
  }
}

function requireCondition(condition, code, message) {
  if (!condition) throw new CedarError(code, message);
}

function requireRecord(value, label) {
  requireCondition(value !== null && typeof value === 'object' && !Array.isArray(value),
    'SCHEMA', `${label} must be an object`);
}

function requireId(value, label) {
  requireCondition(typeof value === 'string' && value.length <= LIMITS.idLength &&
    /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(value), 'ID', `${label} must be a nonempty identifier`);
  return value;
}

function requireArray(value, label, maximum, minimum = 0) {
  requireCondition(Array.isArray(value), 'SCHEMA', `${label} must be an array`);
  requireCondition(value.length >= minimum && value.length <= maximum,
    'LIMIT', `${label} exceeds its allowed item count`);
  return value;
}

function idList(value, label, maximum, minimum = 0) {
  requireArray(value, label, maximum, minimum);
  const seen = new Set(), result = [];
  for (const id of value) {
    requireId(id, label);
    requireCondition(!seen.has(id), 'DUPLICATE', `${label} contains duplicate identifier ${id}`);
    seen.add(id);
    result.push(id);
  }
  return result;
}

function safePath(value) {
  requireCondition(typeof value === 'string' && value.length > 0 && value.length <= LIMITS.urlLength &&
    value.trim() === value && !/[\\%?#:\u0000-\u001f\u007f]/u.test(value) &&
    value.split('/').every(part => part.length > 0 && part !== '.' && part !== '..'),
  'PATH', 'Artifact URL must be a safe relative path');
  return value;
}

function insertUnique(map, id, value, label) {
  requireCondition(!map.has(id), 'DUPLICATE', `Duplicate ${label} identifier ${id}`);
  map.set(id, value);
}

function checkedSum(total, next) {
  const value = total + next;
  requireCondition(Number.isSafeInteger(value), 'LIMIT', 'Declared payload estimate exceeds safe integer range');
  return value;
}

/**
 * Resolve one finite, explicitly qualified profile to its exact artifact closure.
 *
 * manifest = {
 *   schema: 1, release: string,
 *   artifacts: [{id, url, sha256, size, mediaType?}],
 *   components: [{id, requires: [componentId], artifacts: [artifactId]}],
 *   profiles: [{id, job, requires: [capabilityId], roots: [componentId]}]
 * }
 *
 * options = {
 *   job, profile?, host: [capabilityId],
 *   admittedRelease: string, admittedProfiles: [profileId]
 * }
 *
 * Profile declaration order expresses publisher preference. An explicit profile
 * never falls back to another one. Dependencies precede their dependents; root,
 * dependency and artifact declaration order break ties deterministically.
 * admittedRelease must come from the host's separately admitted release policy;
 * copying it from an unverified manifest does not establish qualification.
 *
 * The returned plan is a detached, deeply frozen snapshot. uniqueBytes counts
 * each digest once; materializedBytes counts each distinct URL once. Both are
 * declared, uncompressed payload estimates, not actual transfer or resident RAM.
 * Multiple artifact IDs and URL bindings are retained even for identical bytes.
 * A resolved plan does not assert that anything is downloaded, prepared or active.
 */
export function resolve(manifest, options) {
  requireRecord(manifest, 'Manifest');
  requireCondition(manifest.schema === 1, 'SCHEMA', 'Unsupported Cedar manifest schema');
  const release = requireId(manifest.release, 'Release');
  requireRecord(options, 'Resolution options');
  requireCondition(options.admittedRelease === release, 'ADMISSION',
    'Host admission does not cover this manifest release');
  const job = requireId(options.job, 'Job');
  const host = new Set(idList(options.host, 'Host capabilities', LIMITS.capabilities));
  const admitted = new Set(idList(options.admittedProfiles, 'Admitted profiles', LIMITS.profiles));
  const requested = options.profile === undefined ? undefined : requireId(options.profile, 'Requested profile');

  let referenceCount = 0;
  const references = (value, label, maximum = LIMITS.references, minimum = 0) => {
    const result = idList(value, label, maximum, minimum);
    referenceCount += result.length;
    requireCondition(referenceCount <= LIMITS.references, 'LIMIT', 'Manifest exceeds reference limit');
    return result;
  };

  const artifacts = new Map(), hashes = new Map(), urls = new Map();
  for (const raw of requireArray(manifest.artifacts, 'Artifacts', LIMITS.artifacts)) {
    requireRecord(raw, 'Artifact');
    const id = requireId(raw.id, 'Artifact');
    const url = safePath(raw.url);
    requireCondition(typeof raw.sha256 === 'string' && /^[a-f0-9]{64}$/.test(raw.sha256),
      'IDENTITY', `Invalid SHA-256 for artifact ${id}`);
    requireCondition(Number.isSafeInteger(raw.size) && raw.size >= 0 && raw.size <= LIMITS.objectBytes,
      'IDENTITY', `Invalid declared size for artifact ${id}`);
    const artifact = {id, url, sha256: raw.sha256, size: raw.size};
    if (raw.mediaType !== undefined) {
      requireCondition(typeof raw.mediaType === 'string' && raw.mediaType.length > 0 &&
        raw.mediaType.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(raw.mediaType),
      'SCHEMA', `Invalid media type for artifact ${id}`);
      artifact.mediaType = raw.mediaType;
    }
    requireCondition(!hashes.has(artifact.sha256) || hashes.get(artifact.sha256) === artifact.size,
      'IDENTITY', `Digest has conflicting declared sizes for artifact ${id}`);
    const previous = urls.get(url);
    requireCondition(!previous || (previous.sha256 === artifact.sha256 && previous.size === artifact.size),
      'IDENTITY', `URL has conflicting artifact identities: ${url}`);
    hashes.set(artifact.sha256, artifact.size);
    urls.set(url, artifact);
    insertUnique(artifacts, id, artifact, 'artifact');
  }

  const components = new Map();
  for (const raw of requireArray(manifest.components, 'Components', LIMITS.components, 1)) {
    requireRecord(raw, 'Component');
    const id = requireId(raw.id, 'Component');
    insertUnique(components, id, {
      id,
      requires: references(raw.requires, `Dependencies of ${id}`, LIMITS.components),
      artifacts: references(raw.artifacts, `Artifacts of ${id}`, LIMITS.artifacts),
    }, 'component');
  }
  for (const component of components.values()) {
    for (const id of component.requires) {
      requireCondition(components.has(id), 'REFERENCE', `Missing component ${id} required by ${component.id}`);
    }
    for (const id of component.artifacts) {
      requireCondition(artifacts.has(id), 'REFERENCE', `Missing artifact ${id} required by ${component.id}`);
    }
  }

  const profiles = new Map();
  for (const raw of requireArray(manifest.profiles, 'Profiles', LIMITS.profiles, 1)) {
    requireRecord(raw, 'Profile');
    const id = requireId(raw.id, 'Profile');
    const profile = {
      id,
      job: requireId(raw.job, `Job of ${id}`),
      requires: references(raw.requires, `Capabilities of ${id}`, LIMITS.capabilities),
      roots: references(raw.roots, `Roots of ${id}`, LIMITS.components, 1),
    };
    for (const root of profile.roots) {
      requireCondition(components.has(root), 'REFERENCE', `Missing root component ${root} for profile ${id}`);
    }
    insertUnique(profiles, id, profile, 'profile');
  }

  let selected;
  if (requested !== undefined) {
    selected = profiles.get(requested);
    requireCondition(selected && selected.job === job, 'PROFILE', 'Requested profile does not serve the requested job');
    requireCondition(admitted.has(selected.id), 'ADMISSION', 'Requested profile has not been admitted by the host');
    requireCondition(selected.requires.every(capability => host.has(capability)),
      'CAPABILITY', 'Requested profile requires unavailable host capabilities');
  } else {
    selected = [...profiles.values()].find(profile => profile.job === job && admitted.has(profile.id) &&
      profile.requires.every(capability => host.has(capability)));
    requireCondition(selected, 'PROFILE', 'No admitted profile matches the requested job and host capabilities');
  }

  // An iterative walk keeps even the maximum permitted chain off the call stack.
  const state = new Map(), order = [];
  for (const root of selected.roots) {
    if (state.get(root) === 2) continue;
    state.set(root, 1);
    const stack = [{id: root, next: 0}];
    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      const dependencies = components.get(current.id).requires;
      if (current.next === dependencies.length) {
        state.set(current.id, 2);
        order.push(current.id);
        stack.pop();
        continue;
      }
      const dependency = dependencies[current.next++];
      requireCondition(state.get(dependency) !== 1, 'CYCLE', `Reachable dependency cycle through ${dependency}`);
      if (state.get(dependency) !== 2) {
        state.set(dependency, 1);
        stack.push({id: dependency, next: 0});
      }
    }
  }

  const selectedArtifacts = new Map(), selectedHashes = new Set(), selectedURLs = new Set();
  let uniqueBytes = 0, materializedBytes = 0;
  for (const id of order) {
    for (const artifactId of components.get(id).artifacts) {
      if (selectedArtifacts.has(artifactId)) continue;
      const artifact = artifacts.get(artifactId);
      selectedArtifacts.set(artifactId, Object.freeze(artifact));
      if (!selectedHashes.has(artifact.sha256)) {
        uniqueBytes = checkedSum(uniqueBytes, artifact.size);
        selectedHashes.add(artifact.sha256);
      }
      if (!selectedURLs.has(artifact.url)) {
        materializedBytes = checkedSum(materializedBytes, artifact.size);
        selectedURLs.add(artifact.url);
      }
    }
  }

  return Object.freeze({
    schema: 1,
    release,
    job,
    profile: selected.id,
    requires: Object.freeze([...selected.requires]),
    components: Object.freeze(order),
    artifacts: Object.freeze([...selectedArtifacts.values()]),
    uniqueBytes,
    materializedBytes,
  });
}
