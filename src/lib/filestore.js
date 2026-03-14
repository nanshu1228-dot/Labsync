// Steel Lab — IndexedDB file storage for inbox files
// Files persist across page refresh, auto-cleaned after assign

const DB_NAME = 'steellab-files';
const STORE_NAME = 'inbox-files';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeFile(id, file) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    // Store as ArrayBuffer + metadata for reconstruction
    const buffer = await file.arrayBuffer();
    tx.objectStore(STORE_NAME).put({
      id,
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified,
      buffer,
    });
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch (e) { console.error('IndexedDB store error:', e); }
}

export async function getFile(id) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    return new Promise((resolve, reject) => {
      req.onsuccess = () => {
        db.close();
        const data = req.result;
        if (!data) { resolve(null); return; }
        // Reconstruct File object
        const file = new File([data.buffer], data.name, {
          type: data.type,
          lastModified: data.lastModified,
        });
        resolve(file);
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch (e) { console.error('IndexedDB get error:', e); return null; }
}

export async function removeFile(id) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch (e) { console.error('IndexedDB remove error:', e); }
}

export async function getAllFileIds() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAllKeys();
    return new Promise((resolve, reject) => {
      req.onsuccess = () => { db.close(); resolve(req.result || []); };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch (e) { console.error('IndexedDB keys error:', e); return []; }
}

export async function clearAll() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch (e) { console.error('IndexedDB clear error:', e); }
}

// Generate thumbnail data URL from stored file
export async function getThumbnail(id) {
  const file = await getFile(id);
  if (!file || !/\.(png|jpg|jpeg|gif|webp|bmp)$/i.test(file.name)) return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}
