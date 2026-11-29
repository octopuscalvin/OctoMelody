// IndexedDB 儲存：songs（歌曲）、clips（旋律片段）、settings
const DB_NAME = 'octomelody';
const DB_VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('clips')) {
        const s = db.createObjectStore('clips', { keyPath: 'id' });
        s.createIndex('songId', 'songId');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const db = {
  async allSongs() {
    const list = await tx('songs', 'readonly', s => reqP(s.getAll()));
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  getSong: id => tx('songs', 'readonly', s => reqP(s.get(id))),
  putSong: song => { song.updatedAt = Date.now(); return tx('songs', 'readwrite', s => reqP(s.put(song))); },
  async deleteSong(id, deleteClips) {
    const clips = await db.clipsOf(id);
    for (const c of clips) {
      if (deleteClips) await db.deleteClip(c.id);
      else { c.songId = null; await db.putClip(c); }
    }
    return tx('songs', 'readwrite', s => reqP(s.delete(id)));
  },
  async allClips() {
    const list = await tx('clips', 'readonly', s => reqP(s.getAll()));
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  async clipsOf(songId) {
    const all = await db.allClips();
    // 歌曲內按 order 排序（無 order 就按建立時間）
    return all.filter(c => (c.songId || null) === (songId || null))
      .sort((a, b) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt));
  },
  getClip: id => tx('clips', 'readonly', s => reqP(s.get(id))),
  putClip: clip => { clip.updatedAt = Date.now(); return tx('clips', 'readwrite', s => reqP(s.put(clip))); },
  deleteClip: id => tx('clips', 'readwrite', s => reqP(s.delete(id))),
  async getSetting(key, def) {
    const v = await tx('settings', 'readonly', s => reqP(s.get(key)));
    return v === undefined ? def : v;
  },
  setSetting: (key, val) => tx('settings', 'readwrite', s => reqP(s.put(val, key))),
};

export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
  return false;
}
