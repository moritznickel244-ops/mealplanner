// Datenspeicher: lokal im Gerät (localStorage) und, wenn ein Haushalt verbunden ist,
// live über Firebase Firestore mit dem zweiten Handy geteilt.

const COLLS = ['lists', 'items', 'products', 'pantry', 'purchases', 'plan', 'settings'];
const FB_VERSION = '10.12.2';
const LS_DATA = 'mp-data-v1', LS_HH = 'mp-haushalt';

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const Store = {
  data: {},
  household: null,
  sync: 'lokal',       // lokal | verbinde | online | fehler
  syncMsg: '',
  ready: false,        // erste Daten aus dem Haushalt sind da (oder kein Haushalt)
  _listeners: [],
  _unsubs: [],
  _fs: null, _db: null,

  init() {
    try { this.data = JSON.parse(localStorage.getItem(LS_DATA)) || {}; } catch (e) { this.data = {}; }
    for (const c of COLLS) this.data[c] = this.data[c] || {};
    this.household = localStorage.getItem(LS_HH) || null;
    if (this.household && this.syncAvailable()) this.connect(this.household);
    else this.ready = true;
  },

  syncAvailable() {
    return typeof FIREBASE_CONFIG === 'object' && !!FIREBASE_CONFIG.apiKey && !!FIREBASE_CONFIG.projectId;
  },

  onChange(fn) { this._listeners.push(fn); },
  _emit() { for (const fn of this._listeners) fn(); },
  _save() { try { localStorage.setItem(LS_DATA, JSON.stringify(this.data)); } catch (e) { console.warn(e); } },
  _state(s, msg) { this.sync = s; this.syncMsg = msg || ''; this._emit(); },

  all(c) { return Object.values(this.data[c] || {}); },
  get(c, id) { return id ? (this.data[c] || {})[id] : undefined; },

  put(c, obj) {
    if (!obj.id) obj.id = uid();
    obj.u = Date.now();
    const clean = JSON.parse(JSON.stringify(obj));
    this.data[c][obj.id] = clean;
    this._save();
    this._push(c, clean);
    this._emit();
    return clean;
  },

  del(c, id) {
    if (!this.data[c][id]) return;
    delete this.data[c][id];
    this._save();
    if (this._db) this._fs.deleteDoc(this._fs.doc(this._db, 'haushalte', this.household, c, id))
      .catch(e => this._state('fehler', e.message));
    this._emit();
  },

  _push(c, obj) {
    if (!this._db) return;
    this._fs.setDoc(this._fs.doc(this._db, 'haushalte', this.household, c, obj.id), obj)
      .catch(e => this._state('fehler', e.message));
  },

  // Alle Daten ersetzen (Backup einspielen)
  replaceAll(newData) {
    for (const c of COLLS) {
      for (const id of Object.keys(this.data[c])) if (!(newData[c] || {})[id]) this.del(c, id);
      for (const obj of Object.values(newData[c] || {})) this.put(c, obj);
    }
  },

  async _loadFirebase() {
    if (this._fs) return;
    const app = await import(`https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-app.js`);
    const fs = await import(`https://www.gstatic.com/firebasejs/${FB_VERSION}/firebase-firestore.js`);
    const fapp = app.getApps().length ? app.getApp() : app.initializeApp(FIREBASE_CONFIG);
    let db;
    try {
      db = fs.initializeFirestore(fapp, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    } catch (e) { db = fs.getFirestore(fapp); }
    this._fs = fs; this._firestore = db;
  },

  // Haushalt verbinden. mode: 'create' lädt die Daten dieses Geräts hoch,
  // 'join' ersetzt die Daten dieses Geräts durch die des Haushalts.
  async connect(code, mode) {
    this._state('verbinde');
    try {
      await this._loadFirebase();
      const fs = this._fs, db = this._firestore;
      if (mode === 'join') { for (const c of COLLS) this.data[c] = {}; this._save(); this.ready = false; }
      if (mode === 'create') {
        const docs = [];
        for (const c of COLLS) for (const o of Object.values(this.data[c])) docs.push([c, o]);
        for (let i = 0; i < docs.length; i += 400) {
          const b = fs.writeBatch(db);
          for (const [c, o] of docs.slice(i, i + 400)) b.set(fs.doc(db, 'haushalte', code, c, o.id), o);
          await b.commit();
        }
      }
      this.household = code;
      localStorage.setItem(LS_HH, code);
      this._db = db;
      this._unsubs.forEach(u => u()); this._unsubs = [];
      const pending = new Set(COLLS);
      for (const c of COLLS) {
        const unsub = fs.onSnapshot(fs.collection(db, 'haushalte', code, c), snap => {
          for (const ch of snap.docChanges()) {
            if (ch.type === 'removed') delete this.data[c][ch.doc.id];
            else this.data[c][ch.doc.id] = ch.doc.data();
          }
          pending.delete(c);
          if (!pending.size && !this.ready) { this.ready = true; if (typeof onStoreReady === 'function') onStoreReady(); }
          this._save();
          this.sync = snap.metadata.fromCache && !navigator.onLine ? 'verbinde' : 'online';
          this.syncMsg = '';
          this._emit();
        }, err => this._state('fehler', err.message));
        this._unsubs.push(unsub);
      }
    } catch (e) {
      console.error(e);
      this.ready = true;
      this._state('fehler', e.message || String(e));
    }
  },

  leave() {
    this._unsubs.forEach(u => u()); this._unsubs = [];
    this._db = null; this.household = null;
    localStorage.removeItem(LS_HH);
    this._state('lokal');
  },
};

function newHouseholdCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(12));
  const s = Array.from(r, x => abc[x % abc.length]).join('');
  return `MP-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
