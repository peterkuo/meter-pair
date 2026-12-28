'use strict';

// Storage layer for MeterPair: IndexedDB primary + localStorage/memory fallback.
// 100% local, zero network, strict schema validation for JSON backup/restore.

const MeterDB = (() => {
  const DB_NAME = 'meter-pair-db';
  const DB_VERSION = 1;
  const FALLBACK_KEY = 'meter-pair.fallback.v1';
  const SCHEMA_VERSION = 1;

  let db = null;
  let mode = 'memory'; // 'indexeddb' | 'localStorage' | 'memory'
  let memRooms = [];
  let memReadings = [];

  function uid(prefix = 'id') {
    const rnd = Math.random().toString(36).slice(2, 8);
    return prefix + '_' + Date.now().toString(36) + '_' + rnd;
  }

  function persistFallback() {
    if (mode !== 'localStorage') return;
    try {
      const payload = JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        rooms: memRooms,
        readings: memReadings
      });
      localStorage.setItem(FALLBACK_KEY, payload);
    } catch {
      mode = 'memory';
    }
  }

  function loadFallback() {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rooms) && Array.isArray(parsed.readings)) {
          memRooms = parsed.rooms;
          memReadings = parsed.readings;
        }
      }
      mode = 'localStorage';
      // Verify writability
      const probe = '__mp_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
    } catch {
      mode = 'memory';
    }
  }

  function open() {
    return new Promise(resolve => {
      if (typeof indexedDB === 'undefined') {
        loadFallback();
        return resolve(mode);
      }
      let settled = false;
      const done = result => { if (!settled) { settled = true; resolve(result); } };
      const timer = setTimeout(() => { loadFallback(); done(mode); }, 2500);
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const idb = req.result;
          if (!idb.objectStoreNames.contains('rooms')) {
            idb.createObjectStore('rooms', { keyPath: 'id' });
          }
          if (!idb.objectStoreNames.contains('readings')) {
            const store = idb.createObjectStore('readings', { keyPath: 'id' });
            store.createIndex('roomId', 'roomId', { unique: false });
          }
        };
        req.onsuccess = () => {
          clearTimeout(timer);
          db = req.result;
          mode = 'indexeddb';
          db.onversionchange = () => { try { db.close(); } catch {} };
          done(mode);
        };
        req.onerror = () => {
          clearTimeout(timer);
          loadFallback();
          done(mode);
        };
        req.onblocked = () => {
          clearTimeout(timer);
          loadFallback();
          done(mode);
        };
      } catch {
        clearTimeout(timer);
        loadFallback();
        done(mode);
      }
    });
  }

  function tx(storeName, access, fn) {
    return new Promise((resolve, reject) => {
      if (!db) return reject(Error('No IndexedDB'));
      try {
        const transaction = db.transaction(storeName, access);
        const store = transaction.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || Error('IDB error'));
      } catch (err) {
        reject(err);
      }
    });
  }

  async function listRooms() {
    if (mode === 'indexeddb') {
      try {
        const rows = await tx('rooms', 'readonly', s => s.getAll());
        return rows.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      } catch {
        loadFallback();
      }
    }
    return [...memRooms].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  async function putRoom(room) {
    const clean = { ...room, updatedAt: new Date().toISOString() };
    if (!clean.id) clean.id = uid('room');
    if (!clean.createdAt) clean.createdAt = clean.updatedAt;
    if (mode === 'indexeddb') {
      await tx('rooms', 'readwrite', s => s.put(clean));
      return clean;
    }
    const idx = memRooms.findIndex(r => r.id === clean.id);
    if (idx >= 0) memRooms[idx] = clean;
    else memRooms.push(clean);
    persistFallback();
    return clean;
  }

  async function deleteRoom(roomId) {
    const readings = await listReadings(roomId);
    for (const r of readings) await deleteReading(r.id);
    if (mode === 'indexeddb') {
      await tx('rooms', 'readwrite', s => s.delete(roomId));
      return;
    }
    memRooms = memRooms.filter(r => r.id !== roomId);
    persistFallback();
  }

  async function listReadings(roomId) {
    let rows;
    if (mode === 'indexeddb') {
      try {
        if (roomId) {
          rows = await tx('readings', 'readonly', s => s.index('roomId').getAll(roomId));
        } else {
          rows = await tx('readings', 'readonly', s => s.getAll());
        }
      } catch {
        rows = memReadings.filter(r => !roomId || r.roomId === roomId);
      }
    } else {
      rows = memReadings.filter(r => !roomId || r.roomId === roomId);
    }
    return rows.sort((a, b) => {
      const cmp = (b.date || '').localeCompare(a.date || '');
      if (cmp !== 0) return cmp;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }

  // Compare the bill's original basis and commit in the same transaction.
  // A separate listReadings() followed by putReading() races another tab.
  async function checkBill(room, expected, draft, write) {
    function decide(actualRoom, rows) {
      if (!actualRoom || ['rate', 'currency', 'rounding', 'type', 'unit'].some(k => actualRoom[k] !== room[k])) {
        return { ok: false, reason: 'room' };
      }
      const sorted = rows.filter(r => r.roomId === room.id).sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
      const base = draft.id ? sorted.find(r => r.id === draft.id) : sorted[0];
      if ((draft.id && !base) || JSON.stringify(base || null) !== JSON.stringify(expected || null)) {
        return { ok: false, reason: 'changed', sorted };
      }
      if (!draft.id && base && draft.date < base.date) return { ok: false, reason: 'date' };
      const saved = { ...draft, id: draft.id || uid('rec'), createdAt: draft.id ? base.createdAt : new Date().toISOString() };
      // Re-sharing an older bill must not rewrite its room rate or the chain.
      if (draft.id && base !== sorted[0]) {
        if (['readingStr', 'date', 'rate', 'amount', 'meterReset'].some(k => saved[k] !== base[k])) {
          return { ok: false, reason: 'date' };
        }
        return { ok: true, saved: base, skip: true };
      }
      const updated = saved.rate !== actualRoom.rate
        ? { ...actualRoom, rate: saved.rate, updatedAt: new Date().toISOString() } : null;
      return { ok: true, saved, updated };
    }

    if (mode === 'indexeddb') {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['rooms', 'readings'], write ? 'readwrite' : 'readonly');
        const rooms = tx.objectStore('rooms');
        const readings = tx.objectStore('readings');
        const previous = rooms.get(room.id);
        const list = readings.index('roomId').getAll(room.id);
        let result;
        list.onsuccess = () => {
          result = decide(previous.result, list.result);
          if (!write || !result.ok || result.skip) return;
          if (result.updated) rooms.put(result.updated);
          readings.put(result.saved);
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error || Error('Bill transaction failed'));
      });
    }

    async function fallback() {
      if (mode === 'localStorage') {
        await new Promise(resolve => setTimeout(resolve, 20));
        const raw = localStorage.getItem(FALLBACK_KEY);
        if (!raw) return { ok: false, reason: 'room' };
        const data = JSON.parse(raw);
        memRooms = data.rooms;
        memReadings = data.readings;
      }
      const result = decide(memRooms.find(r => r.id === room.id), memReadings);
      if (write && result.ok && !result.skip) {
        const rooms = memRooms.map(r => r.id === room.id && result.updated ? result.updated : r);
        const readings = memReadings.filter(r => r.id !== result.saved.id).concat(result.saved);
        if (mode === 'localStorage') {
          localStorage.setItem(FALLBACK_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, rooms, readings }));
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        memRooms = rooms;
        memReadings = readings;
      }
      return result;
    }
    return mode === 'localStorage' ? navigator.locks.request(FALLBACK_KEY, fallback) : fallback();
  }

  async function putReading(reading) {
    const clean = { ...reading };
    if (!clean.id) clean.id = uid('rec');
    if (!clean.createdAt) clean.createdAt = new Date().toISOString();
    if (mode === 'indexeddb') {
      await tx('readings', 'readwrite', s => s.put(clean));
      return clean;
    }
    const idx = memReadings.findIndex(r => r.id === clean.id);
    if (idx >= 0) memReadings[idx] = clean;
    else memReadings.push(clean);
    persistFallback();
    return clean;
  }

  async function deleteReading(id) {
    if (mode === 'indexeddb') {
      await tx('readings', 'readwrite', s => s.delete(id));
      return;
    }
    memReadings = memReadings.filter(r => r.id !== id);
    persistFallback();
  }

  async function exportBackup() {
    const rooms = await listRooms();
    const readings = await listReadings(null);
    return {
      app: 'meter-pair',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      rooms,
      readings
    };
  }

  function validateBackup(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: 'invalid_json' };
    }
    if (data.app && data.app !== 'meter-pair') {
      return { ok: false, error: 'wrong_app' };
    }
    if (!Array.isArray(data.rooms) || !Array.isArray(data.readings)) {
      return { ok: false, error: 'missing_arrays' };
    }
    const validTypes = new Set(['electric', 'water', 'gas']);
    const rooms = [];
    for (const r of data.rooms) {
      if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) continue;
      const type = validTypes.has(r.type) ? r.type : 'electric';
      rooms.push({
        id: r.id.slice(0, 64),
        name: r.name.trim().slice(0, 48),
        type,
        unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim().slice(0, 12) : (type === 'electric' ? 'kWh' : 'm³'),
        currency: typeof r.currency === 'string' && r.currency.trim() ? r.currency.trim().slice(0, 8) : 'NT$',
        rate: Number.isFinite(Number(r.rate)) && Number(r.rate) >= 0 ? Number(r.rate) : 5,
        intDigits: [4, 5, 6].includes(Number(r.intDigits)) ? Number(r.intDigits) : (type === 'water' ? 4 : 5),
        hasRedDecimal: Boolean(r.hasRedDecimal),
        redMaskOn: r.redMaskOn !== undefined ? Boolean(r.redMaskOn) : Boolean(r.hasRedDecimal),
        rounding: r.rounding === 'exact' ? 'exact' : 'round',
        note: typeof r.note === 'string' ? r.note.slice(0, 120) : '',
        isDemo: Boolean(r.isDemo),
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString()
      });
    }
    const roomIds = new Set(rooms.map(r => r.id));
    const readings = [];
    for (const rec of data.readings) {
      if (!rec || typeof rec.id !== 'string' || !roomIds.has(rec.roomId)) continue;
      if (typeof rec.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) continue;
      const readingVal = Number(rec.readingVal);
      if (!Number.isFinite(readingVal) || readingVal < 0) continue;
      const stripDataUrl = typeof rec.stripDataUrl === 'string' &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rec.stripDataUrl)
        ? rec.stripDataUrl : '';
      readings.push({
        id: rec.id.slice(0, 64),
        roomId: rec.roomId,
        date: rec.date,
        readingStr: typeof rec.readingStr === 'string' ? rec.readingStr.slice(0, 20) : String(readingVal),
        readingVal,
        prevReadingStr: typeof rec.prevReadingStr === 'string' ? rec.prevReadingStr.slice(0, 20) : '',
        prevDate: typeof rec.prevDate === 'string' ? rec.prevDate.slice(0, 10) : '',
        prevStripDataUrl: typeof rec.prevStripDataUrl === 'string' &&
          /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rec.prevStripDataUrl)
          ? rec.prevStripDataUrl : '',
        usageVal: Number.isFinite(Number(rec.usageVal)) ? Number(rec.usageVal) : 0,
        rate: Number.isFinite(Number(rec.rate)) && Number(rec.rate) >= 0 ? Number(rec.rate) : 0,
        currency: typeof rec.currency === 'string' ? rec.currency.slice(0, 8) : 'NT$',
        amount: Number.isFinite(Number(rec.amount)) ? Number(rec.amount) : 0,
        meterReset: Boolean(rec.meterReset),
        note: typeof rec.note === 'string' ? rec.note.slice(0, 120) : '',
        stripDataUrl,
        createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString()
      });
    }
    return { ok: true, rooms, readings };
  }

  async function importBackup(validated, strategy = 'merge') {
    if (!validated?.ok) throw Error('Invalid backup');
    if (strategy === 'replace') {
      if (mode === 'indexeddb') {
        await tx('rooms', 'readwrite', s => s.clear());
        await tx('readings', 'readwrite', s => s.clear());
      } else {
        memRooms = [];
        memReadings = [];
        persistFallback();
      }
    }
    for (const room of validated.rooms) await putRoom(room);
    for (const rec of validated.readings) await putReading(rec);
    return { rooms: validated.rooms.length, readings: validated.readings.length };
  }

  return {
    open,
    getMode: () => mode,
    uid,
    listRooms,
    putRoom,
    deleteRoom,
    listReadings,
    putReading,
    checkBill,
    deleteReading,
    exportBackup,
    validateBackup,
    importBackup
  };
})();

if (typeof module !== 'undefined') module.exports = { MeterDB };
