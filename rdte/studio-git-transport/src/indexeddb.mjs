// One atomic source record per bounded working copy; saves use a separate object store.
export async function openIndexedStore(name = 'oxce-studio-working-copies-v1') {
  if (!globalThis.indexedDB) throw new Error('IndexedDB is unavailable in this host');
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('source');
      request.result.createObjectStore('saves');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Working-copy database upgrade is blocked by another tab'));
  });
  const listeners = new Set(), channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name + '-changes') : null;
  const notify = event => { for (const listener of listeners) {
    try { listener(event); } catch (error) { console.error('Working-copy change listener failed', error); }
  } };
  if (channel) channel.onmessage = event => notify(event.data);
  const read = (table, key) => new Promise((resolve, reject) => {
    const tx = db.transaction(table, 'readonly'), request = tx.objectStore(table).get(key);
    let value;
    request.onsuccess = () => { value = request.result; };
    tx.oncomplete = () => resolve(value ?? null);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Read transaction aborted'));
  });
  const update = (table, key, change) => new Promise((resolve, reject) => {
    const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table), request = store.get(key);
    let value, failure;
    request.onsuccess = () => {
      try { value = change(request.result ?? null); store.put(value, key); }
      catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => {
      const event = { table, key }; notify(event); channel?.postMessage(event);
      resolve(structuredClone(value));
    };
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Write transaction aborted'));
  });
  return {
    readSource: key => read('source', key),
    updateSource: (key, change) => update('source', key, change),
    readSave: key => read('saves', key),
    updateSave: (key, change) => update('saves', key, change),
    listSaveKeys: prefix => new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readonly'), request = tx.objectStore('saves').openKeyCursor(), keys = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (Array.isArray(cursor.key) && prefix.every((part, index) => cursor.key[index] === part)) keys.push(cursor.key);
        cursor.continue();
      };
      tx.oncomplete = () => resolve(keys);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Save listing aborted'));
    }),
    listSaves: prefix => new Promise((resolve, reject) => {
      const tx = db.transaction('saves', 'readonly'), request = tx.objectStore('saves').openCursor(), entries = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (Array.isArray(cursor.key) && prefix.every((part, index) => cursor.key[index] === part)) entries.push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      };
      tx.oncomplete = () => resolve(entries);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Save listing aborted'));
    }),
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    close: () => { listeners.clear(); channel?.close(); db.close(); },
  };
}

