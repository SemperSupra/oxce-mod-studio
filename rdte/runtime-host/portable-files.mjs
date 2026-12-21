// Local, bounded ZIP transport. No filesystem writes or network operations.
export const LIMITS = Object.freeze({ files: 2000, bytes: 32 * 1024 * 1024, path: 240, text: 1024 * 1024 });
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function portablePath(path) {
  if (typeof path !== 'string' || !path || path.length > LIMITS.path || path.includes('\\') ||
      path !== path.normalize('NFC')) throw Error('Invalid or nonportable path');
  for (const part of path.split('/')) {
    if (!part || part === '.' || part === '..' || /[<>:"|?*\u0000-\u001f\u007f]/u.test(part) ||
        /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) ||
        /^(?:\.git|\.ssh|\.aws|\.env(?:\..*)?|\.npmrc|\.pypirc)$/i.test(part) ||
        /\.(?:pem|key|p12|pfx)$/i.test(part)) throw Error('Unsafe or private path: ' + path);
  }
  return path;
}
export function validateFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > LIMITS.files) throw Error('Invalid file count');
  let total = 0;
  const paths = new Set(), spelling = new Map(), directories = new Set();
  for (const file of files) {
    const path = portablePath(file.path);
    if (!(file.bytes instanceof Uint8Array)) throw Error('Expected file bytes');
    total += file.bytes.length;
    if (total > LIMITS.bytes) throw Error('Workspace exceeds the 32 MiB limit');
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join('/'), folded = prefix.toLowerCase();
      if (spelling.has(folded) && spelling.get(folded) !== prefix) throw Error('Case collision: ' + prefix);
      spelling.set(folded, prefix);
      if (i < parts.length) directories.add(folded);
    }
    const folded = path.toLowerCase();
    if (paths.has(folded)) throw Error('Duplicate path: ' + path);
    paths.add(folded);
  }
  for (const dir of directories) if (paths.has(dir)) throw Error('File/directory collision: ' + dir);
  return total;
}
function header(size) {
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  return { bytes, u16: (n,v) => view.setUint16(n,v,true), u32: (n,v) => view.setUint32(n,v,true) };
}
export function packZip(files) {
  validateFiles(files);
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const file of [...files].sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    const name = encoder.encode(file.path), size = file.bytes.length, crc = crc32(file.bytes);
    if (name.length > 65535) throw Error('Path exceeds ZIP limit');
    const l = header(30), c = header(46);
    l.u32(0,0x04034b50); l.u16(4,20); l.u16(6,0x800); l.u16(12,33);
    l.u32(14,crc); l.u32(18,size); l.u32(22,size); l.u16(26,name.length);
    c.u32(0,0x02014b50); c.u16(4,20); c.u16(6,20); c.u16(8,0x800); c.u16(14,33);
    c.u32(16,crc); c.u32(20,size); c.u32(24,size); c.u16(28,name.length); c.u32(42,offset);
    local.push(l.bytes,name,file.bytes); central.push(c.bytes,name);
    offset += 30 + name.length + size; centralSize += 46 + name.length;
  }
  const end = header(22);
  end.u32(0,0x06054b50); end.u16(8,files.length); end.u16(10,files.length);
  end.u32(12,centralSize); end.u32(16,offset);
  return new Blob([...local,...central,end.bytes], { type:'application/zip' });
}
async function inflate(bytes, expected) {
  let stream;
  try { stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')); }
  catch { throw Error('This browser cannot open compressed ZIPs. Use an uncompressed ZIP or folder.'); }
  const reader = stream.getReader(), chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > expected) throw Error('Expanded ZIP entry exceeds its declared size');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  if (length !== expected) throw Error('Expanded ZIP size differs');
  const out = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { out.set(chunk,offset); offset += chunk.length; }
  return out;
}
export async function unpackZip(input) {
  if (!(input instanceof Uint8Array) || input.length > LIMITS.bytes + 8 * 1024 * 1024) throw Error('ZIP exceeds input limit');
  const view = new DataView(input.buffer,input.byteOffset,input.byteLength);
  const u16 = n => view.getUint16(n,true), u32 = n => view.getUint32(n,true);
  let end = -1;
  for (let i = input.length - 22; i >= Math.max(0,input.length - 65557); i--) {
    if (u32(i) === 0x06054b50 && i + 22 + u16(i+20) === input.length) { end = i; break; }
  }
  if (end < 0 || u16(end+4) || u16(end+6) || u16(end+8) !== u16(end+10)) throw Error('Invalid or multi-volume ZIP');
  const count = u16(end+10), start = u32(end+16), length = u32(end+12);
  if (!count || count > LIMITS.files || start + length !== end) throw Error('Unsupported ZIP directory');
  const records = [], ranges = []; let pos = start, total = 0;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw Error('Invalid ZIP directory entry');
    const flags = u16(pos+8), method = u16(pos+10), crc = u32(pos+16), compressed = u32(pos+20);
    const size = u32(pos+24), nameLength = u16(pos+28), extra = u16(pos+30), comment = u16(pos+32);
    const attributes = u32(pos+38), local = u32(pos+42), next = pos + 46 + nameLength + extra + comment;
    if (next > end || (flags & ~0x808) || ![0,8].includes(method) || u16(pos+34)) throw Error('Unsupported ZIP entry');
    const name = decoder.decode(input.subarray(pos+46,pos+46+nameLength));
    const directory = name.endsWith('/'), path = portablePath(directory ? name.slice(0,-1) : name);
    const type = (attributes >>> 16) & 0xf000;
    if (type && type !== 0x8000 && !(directory && type === 0x4000)) throw Error('ZIP links and special files are not supported');
    if (local + 30 > start || u32(local) !== 0x04034b50 || u16(local+6) !== flags || u16(local+8) !== method) throw Error('Invalid local ZIP header');
    const localName = u16(local+26), localExtra = u16(local+28), data = local + 30 + localName + localExtra;
    if (data + compressed > start || decoder.decode(input.subarray(local+30,local+30+localName)) !== name) throw Error('Invalid ZIP data range');
    if (!(flags & 8) && (u32(local+14) !== crc || u32(local+18) !== compressed || u32(local+22) !== size)) throw Error('ZIP header sizes differ');
    ranges.push([local,data+compressed]);
    if (directory) {
      if (size || compressed) throw Error('Invalid ZIP directory');
    } else {
      total += size;
      if (total > LIMITS.bytes || (method === 0 && compressed !== size)) throw Error('Expanded ZIP exceeds limit or size differs');
      records.push({ path, data, compressed, size, crc, method });
    }
    pos = next;
  }
  if (pos !== end) throw Error('Unexpected ZIP directory bytes');
  ranges.sort((a,b) => a[0]-b[0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i-1][1]) throw Error('Overlapping ZIP entries');
  const files = [];
  for (const r of records) {
    const compressed = input.subarray(r.data,r.data+r.compressed);
    const bytes = r.method === 0 ? compressed.slice() : await inflate(compressed,r.size);
    if (crc32(bytes) !== r.crc) throw Error('ZIP checksum differs: ' + r.path);
    files.push({ path:r.path, bytes });
  }
  validateFiles(files);
  return files;
}
export function readText(bytes) {
  if (bytes.length > LIMITS.text || bytes.includes(0)) return null;
  try { return decoder.decode(bytes); } catch { return null; }
}
