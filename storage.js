/* Cero Falla: respaldo de almacenamiento sin borrar el historial de Chrome. */
const CFStore = (() => {
  const DB_NAME = 'CF_STORAGE_FALLBACK_V1', STORE_NAME = 'entries';
  const fallback = new Map();
  let db = null;
  // Mantener coherentes las pestañas de las aplicaciones del mismo dominio.
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('CF_STORAGE_FALLBACK_V1'):null;
  if(channel)channel.onmessage=({data})=>{if(data?.remove)fallback.delete(data.key);else if(data&&typeof data.key==='string')fallback.set(data.key,data.value)};
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME))
          req.result.createObjectStore(STORE_NAME, {keyPath:'key'});
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const ready = (async () => {
    try {
      db = await open();
      const rows = await new Promise((resolve,reject) => {
        const req = db.transaction(STORE_NAME,'readonly').objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      rows.forEach(row => fallback.set(row.key,row.value));
    } catch (err) { console.warn('Almacenamiento alternativo no disponible',err); }
  })();
  function getItem(key) {
    if (fallback.has(key)) return fallback.get(key);
    return localStorage.getItem(key);
  }
  function write(key, value, remove=false) {
    return new Promise((resolve,reject) => {
      if (!db) return reject(new Error('No hay almacenamiento alternativo disponible'));
      const tx = db.transaction(STORE_NAME,'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('No se pudo guardar en IndexedDB'));
      tx.onabort = () => reject(tx.error || new Error('Guardado cancelado'));
      if (remove) tx.objectStore(STORE_NAME).delete(key);
      else tx.objectStore(STORE_NAME).put({key,value});
    });
  }
  async function setItem(key,value) {
    value = String(value);
    // Nunca eliminamos datos anteriores para intentar liberar espacio.
    if (!fallback.has(key)) {
      try { localStorage.setItem(key,value); return; }
      catch (err) { if (err?.name !== 'QuotaExceededError' && err?.name !== 'SecurityError') throw err; }
    }
    const existed=fallback.has(key), previous=fallback.get(key);
    fallback.set(key,value);
    try { await write(key,value); channel?.postMessage({key,value}); }
    catch (err) {
      if (fallback.get(key) === value) {
        if (existed) fallback.set(key,previous); else fallback.delete(key);
      }
      throw err;
    }
  }
  async function removeItem(key) {
    // Solo se llama donde la aplicación ya eliminaba una clave explícitamente.
    if (fallback.has(key)) { await write(key,null,true); fallback.delete(key); channel?.postMessage({key,remove:true}); }
    localStorage.removeItem(key);
  }
  return {ready,getItem,setItem,removeItem};
})();
