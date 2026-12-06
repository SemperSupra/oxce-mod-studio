// Fixed-repository T1 experiment only. No deployment, delegations or general TUF client.
async function qualify(input) {
  const rootPin = '3d3775eda9de67708cd210673c46e188d2d6a33d1b3f46925b41565fd2f20827';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const encoder = new TextEncoder();
  const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, '0')).join('');
  const sha = async data => hex(await crypto.subtle.digest('SHA-256', data));
  const read = path => bytes(input[path]);
  const parse = data => JSON.parse(decoder.decode(data));
  const insist = (condition, message) => { if (!condition) throw Error(message); };
  const quote = string => '"' + string.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
  const now = Date.now();

  // OLPC canonical JSON, limited to the value types present in the signed fixture.
  function canonical(value) {
    if (typeof value === 'string') return quote(value);
    if (value === null || typeof value === 'boolean' || Number.isSafeInteger(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    insist(value && typeof value === 'object', 'canonical type');
    return '{' + Object.keys(value).sort().map(key => quote(key) + ':' + canonical(value[key])).join(',') + '}';
  }

  function p1363(derHex) {
    insist(typeof derHex === 'string' && /^(?:[a-f0-9]{2})+$/.test(derHex), 'signature hex');
    const raw = Uint8Array.from(derHex.match(/../g), part => parseInt(part, 16));
    insist(raw[0] === 0x30 && raw[1] === raw.length - 2, 'DER sequence');
    const result = new Uint8Array(64);
    let offset = 2;
    for (const start of [0, 32]) {
      insist(raw[offset++] === 2, 'DER integer');
      const length = raw[offset++];
      let scalar = raw.slice(offset, offset + length);
      insist(scalar.length === length && length > 0 && length <= 33 && scalar[0] < 128, 'DER scalar');
      if (length > 1 && scalar[0] === 0) {
        insist(scalar[1] >= 128, 'DER integer padding');
        scalar = scalar.slice(1);
      }
      insist(scalar.length <= 32, 'DER scalar size');
      result.set(scalar, start + 32 - scalar.length);
      offset += length;
    }
    insist(offset === raw.length, 'DER trailing data');
    return result;
  }

  async function signatures(document, authorities, roleName) {
    const role = authorities.roles[roleName];
    insist(role && Number.isSafeInteger(role.threshold) && role.threshold > 0, 'signature threshold');
    const seen = new Set();
    const message = encoder.encode(canonical(document.signed));
    for (const signature of document.signatures) {
      if (!role.keyids.includes(signature.keyid) || seen.has(signature.keyid)) continue;
      const key = authorities.keys[signature.keyid];
      insist(key.keytype === 'ecdsa' && key.scheme === 'ecdsa-sha2-nistp256', 'unsupported key');
      const der = bytes(key.keyval.public.replace(/-----[^-]+-----|\s/g, ''));
      const publicKey = await crypto.subtle.importKey('spki', der, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']);
      if (await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, publicKey, p1363(signature.sig), message)) {
        seen.add(signature.keyid);
      }
    }
    insist(seen.size >= role.threshold, roleName + ' threshold');
  }

  function role(document, name, version) {
    const candidate = document.signed;
    insist(candidate._type === name && candidate.version === version, name + ' version');
    insist(Date.parse(candidate.expires) > now, name + ' expiry');
    return candidate;
  }

  async function bootstrap(pin = rootPin, next = parse(read('metadata/2.root.json'))) {
    const rootBytes = read('bootstrap/1.root.json');
    insist(await sha(rootBytes) === pin, 'bootstrap pin');
    const first = parse(rootBytes);
    const previous = role(first, 'root', 1);
    const candidate = role(next, 'root', 2);
    await signatures(first, previous, 'root');
    await signatures(next, previous, 'root');
    await signatures(next, candidate, 'root');
    insist(candidate.consistent_snapshot === true, 'consistent snapshot required');
    return candidate;
  }

  async function bound(data, descriptor, label) {
    insist(data.length === descriptor.length && await sha(data) === descriptor.hashes.sha256, label + ' bytes');
    return parse(data);
  }

  async function verify(root, sequence, last, overrides = {}) {
    const timestamp = overrides.timestamp ?? parse(read('stages/' + sequence + '/timestamp.json'));
    const signedTimestamp = role(timestamp, 'timestamp', sequence);
    await signatures(timestamp, root, 'timestamp');
    insist(sequence > last, 'timestamp rollback');
    const snapshotRef = signedTimestamp.meta['snapshot.json'];
    const snapshot = await bound(overrides.snapshot ?? read('metadata/' + snapshotRef.version + '.snapshot.json'), snapshotRef, 'snapshot');
    const signedSnapshot = role(snapshot, 'snapshot', snapshotRef.version);
    await signatures(snapshot, root, 'snapshot');
    const targetsRef = signedSnapshot.meta['targets.json'];
    const targets = await bound(read('metadata/' + targetsRef.version + '.targets.json'), targetsRef, 'targets');
    const signedTargets = role(targets, 'targets', targetsRef.version);
    await signatures(targets, root, 'targets');
    const targetRef = signedTargets.targets['cabins/stable.json'];
    const target = await bound(overrides.target ?? read('targets/cabins/' + targetRef.hashes.sha256 + '.stable.json'), targetRef, 'target');
    insist(target.sequence === sequence && target.channel === 'stable', 'target binding');
    return { sequence, target: target.target, release: target.release, targetSha256: targetRef.hashes.sha256 };
  }

  const root = await bootstrap();
  const accepted = [];
  for (const sequence of [1, 2, 3]) accepted.push(await verify(root, sequence, sequence - 1));
  insist(accepted.map(entry => entry.target).join(',') === 'v1,v2,v1', 'unexpected target sequence');
  const rejected = [];
  async function expectRefusal(name, reason, action) {
    try { await action(); } catch (error) {
      insist(error.message === reason, name + ' unexpected reason: ' + error.message);
      rejected.push({name, reason});
      return;
    }
    throw Error(name + ' accepted');
  }
  await expectRefusal('wrong root pin', 'bootstrap pin', () => bootstrap('0'.repeat(64)));
  const rotation = parse(read('metadata/2.root.json'));
  rotation.signatures.shift();
  await expectRefusal('missing prior threshold', 'root threshold', () => bootstrap(rootPin, rotation));
  await expectRefusal('stale timestamp', 'timestamp rollback', () => verify(root, 2, 3));
  const changedTimestamp = parse(read('stages/2/timestamp.json'));
  changedTimestamp.signed.expires = '2026-12-07T12:50:48Z';
  await expectRefusal('modified signed timestamp', 'timestamp threshold', () => verify(root, 2, 1, {timestamp: changedTimestamp}));
  await expectRefusal('mixed snapshot', 'snapshot bytes', () => verify(root, 2, 1, {snapshot: read('metadata/1.snapshot.json')}));
  const changedTarget = read('targets/cabins/' + accepted[1].targetSha256 + '.stable.json');
  changedTarget[0] ^= 1;
  await expectRefusal('modified target bytes', 'target bytes', () => verify(root, 2, 1, {target: changedTarget}));
  return {
    scope: 'fixed T1 metadata verification with browser WebCrypto',
    now: new Date(now).toISOString(),
    rootPin,
    rotatedRootSha256: await sha(read('metadata/2.root.json')),
    userAgent: navigator.userAgent,
    accepted,
    rejected
  };
}
