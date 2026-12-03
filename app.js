'use strict';
// mealplanner – Einkaufsliste, Vorrat, Kassenzettel, Rezepte und Wochenplan

const APP_VERSION = '1.0';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => (n == null || isNaN(n)) ? '' : n.toFixed(2).replace('.', ',') + ' €';
const fmtQty = q => { const v = +q || 0; return Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ','); };
const parseNum = s => { const v = parseFloat(String(s ?? '').replace(',', '.')); return isNaN(v) ? null : v; };
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function isoDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function today() { return isoDate(new Date()); }
function addDays(iso, n) { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return isoDate(d); }
function daysUntil(iso) { return Math.round((new Date(iso + 'T12:00') - new Date(today() + 'T12:00')) / 864e5); }
function fmtDate(iso) { const d = new Date(iso + 'T12:00'); const y = d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()).slice(2) : ''; return d.getDate() + '.' + (d.getMonth() + 1) + '.' + y; }
function wdShort(iso) { return WD[new Date(iso + 'T12:00').getDay()]; }
function cap(s) { s = String(s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; }

const ui = { tab: 'liste', listId: null, loc: 'alle', pq: '', rq: '', rf: { quick: false, veg: false, fisch: false }, week: 0, bon: null, more: '', prodq: '', pickq: '' };

function settings() { return Store.get('settings', 'main') || { id: 'main', basics: BASICS_DEFAULT, budget: 0 }; }

// ---------- Produkte & Preise ----------
function products() { return Store.all('products'); }
function findProduct(name) {
  const n = norm(name); if (!n) return null;
  return products().find(p => norm(p.name) === n) || products().find(p => (p.aliases || []).includes(n)) || null;
}
function findProductForReceipt(name) {
  const n = norm(name); if (!n) return null;
  const byAlias = products().find(p => (p.aliases || []).includes(n));
  if (byAlias) return byAlias;
  const exact = products().find(p => norm(p.name) === n);
  if (exact) return exact;
  let best = null;
  for (const p of products()) if (sameThing(p.name, name) && (!best || p.name.length > best.name.length)) best = p;
  return best;
}
function ensureProduct(name) {
  let p = findProduct(name);
  if (p) return p;
  const aisle = guessAisle(name), g = guessStorage(name, aisle);
  return Store.put('products', { name: cap(name), aisle, loc: g.loc, shelf: g.days, prices: {}, aliases: [], buys: 0, minStock: 0, staple: false });
}
function storageFor(name, prod) {
  const g = guessStorage(name, prod ? prod.aisle : guessAisle(name));
  if (!prod) return g;
  return { loc: prod.loc || g.loc, days: prod.shelf != null ? prod.shelf : g.days };
}
function productFor(item) { return (item.productId && Store.get('products', item.productId)) || findProduct(item.name); }
function priceInfo(prod, shop) {
  if (!prod || !prod.prices) return null;
  const e = Object.entries(prod.prices).filter(([, v]) => v && v.p > 0);
  if (!e.length) return null;
  const [cs, cv] = e.reduce((a, b) => b[1].p < a[1].p ? b : a);
  let p = cv.p, from = cs, hint = '';
  if (shop && prod.prices[shop] && prod.prices[shop].p > 0) {
    p = prod.prices[shop].p; from = shop;
    if (cs !== shop && p - cv.p >= 0.1) hint = `bei ${cs} ${eur(p - cv.p)} günstiger`;
  } else if (shop) hint = `Preis von ${cs}`;
  else if (e.length > 1) hint = `am günstigsten bei ${cs}`;
  return { p, from, hint, cheapest: cs };
}

// ---------- Listen ----------
function lists() { return Store.all('lists').sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name)); }
function currentList() { const ls = lists(); const L = ls.find(l => l.id === ui.listId) || ls[0]; if (L) ui.listId = L.id; return L; }
function isDrugList(l) { return /dm|rossmann/i.test(l.shop || '') || /drogerie/i.test(l.name); }
function listFor(aisle) {
  const ls = lists();
  if (aisle === 'Drogerie' || aisle === 'Haushalt') { const d = ls.find(isDrugList); if (d) return d; }
  return ls.find(l => !isDrugList(l)) || ls[0];
}
function openItem(name, listId) {
  const n = norm(name);
  return Store.all('items').find(i => !i.done && norm(i.name) === n && (!listId || i.listId === listId));
}
function addItem(name, opt = {}) {
  name = cap(name); if (!name) return null;
  const prod = findProduct(name);
  const aisle = prod ? prod.aisle : guessAisle(name);
  const L = (opt.listId && Store.get('lists', opt.listId)) || listFor(aisle);
  if (!L) return null;
  const nm = prod ? prod.name : name;
  const ex = opt.src ? openItem(nm) : openItem(nm, L.id);
  if (ex) {
    if (!opt.src) { ex.qty = (ex.qty || 1) + (opt.qty || 1); Store.put('items', ex); }
    return null;
  }
  return Store.put('items', { listId: L.id, name: nm, productId: prod ? prod.id : '', qty: opt.qty || 1, done: false, aisle, note: opt.note || '', src: opt.src || '', t: Date.now() });
}

// ---------- Vorrat ----------
function pantry() { return Store.all('pantry'); }
function addToPantry(name, qty = 1, opt = {}) {
  const prod = (opt.productId && Store.get('products', opt.productId)) || findProduct(name);
  const st = storageFor(name, prod);
  const loc = opt.loc || st.loc;
  const mhd = opt.mhd !== undefined ? opt.mhd : (st.days ? addDays(opt.date || today(), st.days) : '');
  const nm = prod ? prod.name : cap(name);
  const ex = pantry().find(p => p.loc === loc && ((prod && p.productId === prod.id) || norm(p.name) === norm(nm)));
  if (ex) {
    ex.qty = +((ex.qty || 0) + qty).toFixed(2);
    if (mhd && (!ex.mhd || daysUntil(ex.mhd) < 0)) ex.mhd = mhd;
    else if (mhd && mhd < ex.mhd) ex.mhd = mhd;
    return Store.put('pantry', ex);
  }
  return Store.put('pantry', { name: nm, productId: prod ? prod.id : '', loc, qty, mhd });
}
function pantryQty(prod) {
  return pantry().filter(p => p.productId === prod.id || norm(p.name) === norm(prod.name)).reduce((s, p) => s + (+p.qty || 0), 0);
}
function checkMinStock() {
  let n = 0;
  for (const p of products()) {
    if (!(p.minStock > 0)) continue;
    if (pantryQty(p) < p.minStock && !openItem(p.name)) {
      if (addItem(p.name, { src: 'min', note: `Mindestbestand ${fmtQty(p.minStock)}` })) n++;
    }
  }
  if (n) toast(n === 1 ? '1 Artikel unter Mindestbestand – auf die Liste gesetzt' : `${n} Artikel unter Mindestbestand – auf die Liste gesetzt`);
}
function usedUp(entry) {
  Store.del('pantry', entry.id);
  const prod = (entry.productId && Store.get('products', entry.productId)) || findProduct(entry.name);
  if (prod && prod.minStock > 0) { checkMinStock(); return; }
  if (openItem(entry.name)) { toast(`${entry.name} aufgebraucht`); return; }
  toast(`${entry.name} aufgebraucht`, 'Auf die Liste', () => { addItem(entry.name); render(); toast('Auf die Einkaufsliste gesetzt'); });
}
function expiring(days = 3) {
  return pantry().filter(p => p.mhd && daysUntil(p.mhd) <= days).sort((a, b) => a.mhd.localeCompare(b.mhd));
}
function mhdLabel(mhd) {
  if (!mhd) return ['', ''];
  const d = daysUntil(mhd);
  if (d < 0) return [d === -1 ? 'seit gestern abgelaufen' : `seit ${-d} Tagen abgelaufen`, 'bad'];
  if (d === 0) return ['läuft heute ab', 'bad'];
  if (d === 1) return ['läuft morgen ab', 'warn'];
  if (d <= 3) return [`noch ${d} Tage`, 'warn'];
  return [`haltbar bis ${fmtDate(mhd)}`, ''];
}

// ---------- Rezepte ----------
function recipeById(id) { return RECIPES.find(r => r.id === id); }
function basicsSet() { return (settings().basics || BASICS_DEFAULT).map(norm).filter(Boolean); }
function isBasic(key, bs) { return String(key).split('|').some(a => bs.includes(norm(a.split('!')[0]))); }
function analyze(r, pan, bs) {
  pan = pan || pantry().filter(p => (+p.qty || 0) > 0); bs = bs || basicsSet();
  const have = [], miss = [], basic = [], exp = new Set();
  for (const ing of r.z) {
    if (isBasic(ing[0], bs)) { basic.push(ing); continue; }
    const hit = pan.find(p => keyMatches(ing[0], p.name));
    if (hit) { have.push({ ing, hit }); if (hit.mhd && daysUntil(hit.mhd) <= 3) exp.add(hit.name); }
    else miss.push(ing);
  }
  const tot = have.length + miss.length, ratio = tot ? have.length / tot : 0;
  return { have, miss, basic, exp: [...exp], ratio, score: ratio + exp.size * 0.35 };
}
function recipeBadges(r) {
  const b = [];
  if (r.tags.includes('fisch')) b.push(['Fisch', 'fish']);
  else if (r.tags.includes('vegan')) b.push(['Vegan', 'veg']);
  else b.push(['Vegetarisch', 'veg']);
  if (r.t <= 30) b.push(['Schnell', '']);
  const veggies = r.z.filter(z => guessAisle(z[1]) === 'Obst & Gemüse').length;
  if (veggies >= 3) b.push(['Viel Gemüse', 'green']);
  if (r.ew >= 25) b.push(['Eiweißreich', '']);
  if (r.kcal <= 450) b.push(['Leicht', '']);
  return b.map(([t, c]) => `<span class="badge ${c}">${t}</span>`).join('');
}
function addMissing(r, src, note) {
  const a = analyze(r);
  let n = 0;
  for (const [, name, amt] of a.miss) if (addItem(name, { src, note: [amt, note].filter(Boolean).join(' · ') })) n++;
  return n;
}

// ---------- Wochenplan ----------
function weekDates(offset) {
  const d = new Date(); const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day + offset * 7);
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return isoDate(x); });
}
function planClear(date) {
  for (const it of Store.all('items')) if (it.src === 'plan:' + date && !it.done) Store.del('items', it.id);
  Store.del('plan', date);
}
function planSet(date, rid) {
  if (Store.get('plan', date)) planClear(date);
  const r = recipeById(rid); if (!r) return 0;
  Store.put('plan', { id: date, r: rid });
  return addMissing(r, 'plan:' + date, `${wdShort(date)}: ${r.n}`);
}

// ---------- Rendern ----------
let renderPending = false, renderDeferred = false;
function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    const a = document.activeElement;
    if (a && a.closest('#view') && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { renderDeferred = true; return; }
    render();
  });
}
document.addEventListener('focusout', () => { if (renderDeferred) { renderDeferred = false; setTimeout(scheduleRender, 50); } });

const ICONS = {
  liste: '<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20.5" r="1.3"/><circle cx="17" cy="20.5" r="1.3"/>',
  vorrat: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M5 10h14M8.5 5.5v2M8.5 13v3"/>',
  bon: '<path d="M6 2.5h12v19l-3-2-3 2-3-2-3 2z"/><path d="M9 7.5h6M9 11.5h6M9 15.5h3"/>',
  rezepte: '<path d="M4 11h16v2.5a6.5 6.5 0 0 1-6.5 6.5h-3A6.5 6.5 0 0 1 4 13.5z"/><path d="M2 11h20M9.5 7.5c0-1 1-1 1-2s-1-1-1-2M14.5 7.5c0-1 1-1 1-2s-1-1-1-2"/>',
  woche: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>',
  mehr: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">${ICONS[k]}</svg>`;
const TABS = [['liste', 'Liste'], ['vorrat', 'Vorrat'], ['bon', 'Bon'], ['rezepte', 'Rezepte'], ['woche', 'Woche']];
const TITLES = { liste: 'Einkaufsliste', vorrat: 'Vorrat', bon: 'Kassenzettel', rezepte: 'Rezepte', woche: 'Wochenplan', mehr: 'Mehr' };

function render() {
  const views = { liste: viewListe, vorrat: viewVorrat, bon: viewBon, rezepte: viewRezepte, woche: viewWoche, mehr: viewMehr };
  $('#title').textContent = ui.tab === 'mehr' && ui.more ? MORE_TITLES[ui.more] : TITLES[ui.tab];
  $('#back').hidden = !(ui.tab === 'mehr' && ui.more);
  const dot = $('#syncdot');
  dot.className = 'dot ' + (Store.household ? Store.sync : 'aus');
  dot.title = Store.household ? 'Sync: ' + Store.sync : 'Nur auf diesem Gerät';
  $('#view').innerHTML = views[ui.tab]();
  const openCount = Store.all('items').filter(i => !i.done).length;
  const expCount = expiring(2).length;
  $('#tabs').innerHTML = TABS.map(([k, n]) => {
    const badge = k === 'liste' && openCount ? `<b class="cnt">${openCount}</b>` : k === 'vorrat' && expCount ? `<b class="cnt red">${expCount}</b>` : '';
    return `<button class="${ui.tab === k ? 'on' : ''}" data-a="tab" data-id="${k}">${icon(k)}${badge}<span>${n}</span></button>`;
  }).join('');
  $('#morebtn').classList.toggle('on', ui.tab === 'mehr');
}

function go(tab) { ui.tab = tab; if (tab !== 'mehr') ui.more = ''; render(); window.scrollTo(0, 0); }

// ---------- Ansicht: Einkaufsliste ----------
function viewListe() {
  const L = currentList();
  if (!L) return '<p class="empty">Lädt …</p>';
  const all = Store.all('items').filter(i => i.listId === L.id);
  const open = all.filter(i => !i.done), done = all.filter(i => i.done);
  let total = 0, unknown = 0;
  const groups = {};
  for (const it of open) {
    const pi = priceInfo(productFor(it), L.shop);
    if (pi) total += pi.p * (it.qty || 1); else unknown++;
    (groups[it.aisle || 'Sonstiges'] = groups[it.aisle || 'Sonstiges'] || []).push(itemRow(it, pi));
  }
  // Preisvergleich der Läden für die offenen Artikel
  const shopSums = {};
  for (const it of open) {
    const prod = productFor(it); if (!prod || !prod.prices) continue;
    for (const [s, v] of Object.entries(prod.prices)) if (v && v.p > 0) { shopSums[s] = shopSums[s] || { sum: 0, n: 0 }; shopSums[s].sum += v.p * (it.qty || 1); shopSums[s].n++; }
  }
  const cmp = Object.entries(shopSums).filter(([, v]) => v.n >= 2).sort((a, b) => b[1].n - a[1].n || a[1].sum - b[1].sum).slice(0, 4);
  const onList = new Set(open.map(i => norm(i.name)));
  const staples = products().filter(p => (p.staple || (p.buys || 0) >= 2) && !onList.has(norm(p.name)))
    .sort((a, b) => (Number(!!b.staple) - Number(!!a.staple)) || ((b.buys || 0) - (a.buys || 0))).slice(0, 14);
  const exp = expiring(2).length;

  return `
  <div class="chips">${lists().map(l => `<button class="chip ${l.id === L.id ? 'on' : ''}" data-a="list-pick" data-id="${l.id}">${esc(l.name)}</button>`).join('')}
    <button class="chip add" data-a="list-new">+ Liste</button></div>
  <div class="card summary">
    <div class="sumrow"><div><div class="big">${open.length ? 'ca. ' + eur(total) : 'Liste ist leer'}</div>
      <small>${open.length} ${open.length === 1 ? 'Artikel' : 'Artikel'}${unknown ? ` · ${unknown} ohne Preis` : ''}${L.shop ? ` · Preise von ${esc(L.shop)}` : ''}</small></div>
      <button class="ghost" data-a="list-edit" data-id="${L.id}">Liste bearbeiten</button></div>
    ${cmp.length >= 2 ? `<div class="cmp">${cmp.map(([s, v]) => `<span><b>${esc(s)}</b> ${eur(v.sum)} <small>(${v.n} Art.)</small></span>`).join('')}</div>` : ''}
  </div>
  ${exp ? `<button class="banner warn" data-a="tab" data-id="vorrat">⚠︎ ${exp === 1 ? '1 Sache läuft' : exp + ' Sachen laufen'} bald ab – im Vorrat ansehen</button>` : ''}
  <form class="addform" data-f="add"><input id="addInput" name="q" list="prodlist" placeholder="Was wird gebraucht? z. B. 2 Milch" autocomplete="off" enterkeyhint="done"><button class="primary" aria-label="Hinzufügen">+</button></form>
  ${datalist()}
  ${staples.length ? `<div class="label">Häufig gekauft</div><div class="chips wrap">${staples.map(p => `<button class="chip small" data-a="staple-add" data-id="${p.id}">+ ${esc(p.name)}</button>`).join('')}</div>` : ''}
  ${AISLES.filter(a => groups[a]).map(a => `<div class="label">${esc(a)}</div><div class="card list">${groups[a].join('')}</div>`).join('')}
  ${!open.length && !done.length ? `<p class="empty">Noch nichts auf der Liste. Oben eintippen, oder unter <b>Rezepte</b> und <b>Woche</b> Zutaten hinzufügen.</p>` : ''}
  ${done.length ? `<div class="label">Im Wagen (${done.length})</div><div class="card list done">${done.map(it => itemRow(it, null)).join('')}</div>
    <button class="primary wide" data-a="finish">Einkauf fertig</button>` : ''}
  `;
}
function itemRow(it, pi) {
  const sub = [it.note, pi && pi.hint].filter(Boolean).join(' · ');
  return `<div class="row">
    <button class="check ${it.done ? 'on' : ''}" data-a="item-toggle" data-id="${it.id}" aria-label="abhaken"></button>
    <div class="grow" data-a="item-edit" data-id="${it.id}"><div class="nm">${esc(it.name)}${(it.qty || 1) > 1 ? ` <span class="qty">× ${fmtQty(it.qty)}</span>` : ''}</div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${pi ? `<div class="price">${eur(pi.p * (it.qty || 1))}</div>` : ''}
  </div>`;
}
function datalist() {
  const names = new Set(products().map(p => p.name));
  for (const p of pantry()) names.add(p.name);
  return `<datalist id="prodlist">${[...names].sort().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
function selectHtml(name, options, value) {
  return `<select name="${name}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
}
const LOC_OPTS = () => LOCS.map(l => [l.k, l.n]);
const AISLE_OPTS = () => AISLES.map(a => [a, a]);
const SHOP_OPTS = (empty) => [...(empty ? [['', empty]] : []), ...SHOPS.map(s => [s, s])];

// ---------- Ansicht: Vorrat ----------
function viewVorrat() {
  const all = pantry();
  const exp = expiring(3);
  const counts = {}; for (const p of all) counts[p.loc] = (counts[p.loc] || 0) + 1;
  return `
  ${exp.length ? `<div class="card alert"><b>Bald verbrauchen</b>${exp.slice(0, 6).map(p => { const [t, c] = mhdLabel(p.mhd); return `<div class="arow" data-a="p-edit" data-id="${p.id}"><span>${esc(p.name)}</span><small class="${c}">${t}</small></div>`; }).join('')}
    <button class="ghost" data-a="tab" data-id="rezepte">Passende Rezepte ansehen →</button></div>` : ''}
  <div class="chips">
    <button class="chip ${ui.loc === 'alle' ? 'on' : ''}" data-a="loc" data-id="alle">Alle (${all.length})</button>
    ${LOCS.map(l => `<button class="chip ${ui.loc === l.k ? 'on' : ''}" data-a="loc" data-id="${l.k}">${l.n}${counts[l.k] ? ` (${counts[l.k]})` : ''}</button>`).join('')}
  </div>
  <div class="searchrow"><input id="pq" type="search" placeholder="Im Vorrat suchen" value="${esc(ui.pq)}" autocomplete="off"><button class="primary" data-a="p-add">+ Hinzufügen</button></div>
  <div id="plist">${pantryListHtml()}</div>`;
}
function pantryListHtml() {
  const q = norm(ui.pq);
  const items = pantry().filter(p => (ui.loc === 'alle' || p.loc === ui.loc) && (!q || norm(p.name).includes(q)))
    .sort((a, b) => (a.mhd || '9999').localeCompare(b.mhd || '9999') || a.name.localeCompare(b.name));
  if (!items.length) return pantry().length ? '<p class="empty">Nichts gefunden.</p>' :
    '<p class="empty">Der Vorrat ist noch leer. Am einfachsten: nach dem Einkauf den <b>Kassenzettel</b> fotografieren, dann landet alles automatisch hier.</p>';
  const locs = ui.loc === 'alle' ? LOCS.map(l => l.k) : [ui.loc];
  return locs.map(k => {
    const rows = items.filter(p => p.loc === k);
    if (!rows.length) return '';
    return `<div class="label">${LOC_NAME[k]}</div><div class="card list">${rows.map(p => {
      const [t, c] = mhdLabel(p.mhd);
      return `<div class="row"><div class="grow" data-a="p-edit" data-id="${p.id}"><div class="nm">${esc(p.name)}</div>${t ? `<small class="${c}">${t}</small>` : ''}</div>
        <div class="stepper"><button data-a="p-dec" data-id="${p.id}" aria-label="weniger">−</button><span>${fmtQty(p.qty)}</span><button data-a="p-inc" data-id="${p.id}" aria-label="mehr">+</button></div></div>`;
    }).join('')}</div>`;
  }).join('');
}

// ---------- Ansicht: Kassenzettel ----------
function viewBon() {
  const b = ui.bon;
  if (b && b.status === 'ocr') return `<div class="card center"><div class="spinner"></div><p id="bonmsg">${esc(b.msg || 'Text wird gelesen …')}</p>
    <div class="progress"><div id="bonbar" style="width:${Math.round((b.progress || 0) * 100)}%"></div></div>
    <small>Das dauert meist 10–30 Sekunden.</small></div>`;
  if (b && b.status === 'review') return viewBonReview();
  const last = Store.all('purchases').sort((x, y) => y.date.localeCompare(x.date) || (y.u || 0) - (x.u || 0)).slice(0, 3);
  return `
  ${b && b.status === 'error' ? `<div class="banner bad">${esc(b.msg)}</div>` : ''}
  <div class="card center bonstart">
    <p>Nach dem Einkauf den Kassenzettel fotografieren. Die App liest Artikel und Preise, aktualisiert die Preise und bucht alles in den Vorrat.</p>
    <label class="primary big">📷 Kassenzettel fotografieren<input type="file" accept="image/*" capture="environment" data-file="bon" hidden></label>
    <label class="ghost">Foto aus der Mediathek wählen<input type="file" accept="image/*" data-file="bon" hidden></label>
    <button class="ghost" data-a="bon-manual">Ohne Foto von Hand eingeben</button>
  </div>
  <div class="tips"><b>Tipps für gute Erkennung:</b> Bon glatt auf einen dunklen Tisch legen, gerade von oben und mit gutem Licht fotografieren. Bei langen Bons zwei Fotos machen (das zweite im nächsten Schritt anhängen).</div>
  ${last.length ? `<div class="label">Letzte Einkäufe</div><div class="card list">${last.map(purchaseRow).join('')}</div>` : ''}`;
}
function viewBonReview() {
  const b = ui.bon;
  return `
  <div class="card">
    <div class="grid2">
      <label>Laden${selectHtml('shop', SHOP_OPTS('– Laden wählen –'), b.shop).replace('<select', '<select data-b="shop"')}</label>
      <label>Datum<input type="date" data-b="date" value="${esc(b.date)}"></label>
    </div>
    <div class="bonsum" id="bonsum">${bonSumHtml()}</div>
  </div>
  <p class="hint">Bitte kurz prüfen: Namen korrigieren (die App merkt sich das für den nächsten Bon), falsche Zeilen abwählen. „Lagerort“ bestimmt, wo es im Vorrat landet.</p>
  ${b.lines.map((l, i) => bonLineHtml(l, i)).join('')}
  ${datalist()}
  <div class="btnrow">
    <button class="ghost" data-a="bon-addline">+ Zeile</button>
    <label class="ghost">+ Weiteres Foto<input type="file" accept="image/*" capture="environment" data-file="bon-append" hidden></label>
  </div>
  <button class="primary wide big" data-a="bon-save">Speichern &amp; Vorrat aktualisieren</button>
  <button class="ghost wide" data-a="bon-cancel">Verwerfen</button>
  ${b.text ? `<details class="raw"><summary>Erkannter Text</summary><pre>${esc(b.text)}</pre></details>` : ''}`;
}
function bonLineHtml(l, i) {
  return `<div class="card bonline ${l.on ? '' : 'off'}">
    <input type="checkbox" class="cb" data-b="on" data-i="${i}" ${l.on ? 'checked' : ''} aria-label="übernehmen">
    <div class="grow">
      <input class="bname" data-b="name" data-i="${i}" value="${esc(l.name)}" list="prodlist" placeholder="Artikel">
      ${l.raw ? `<small>Bon: ${esc(l.raw)}</small>` : ''}
      <div class="bonmeta">
        <input class="q" type="number" min="1" step="1" inputmode="numeric" data-b="qty" data-i="${i}" value="${esc(l.qty)}" aria-label="Menge"><span>×</span>
        <input class="p" inputmode="decimal" data-b="price" data-i="${i}" value="${esc(String(l.price ?? '').replace('.', ','))}" placeholder="Preis" aria-label="Preis gesamt"><span>€</span>
        ${selectHtml('loc', [['', 'nicht in den Vorrat'], ...LOC_OPTS()], l.loc).replace('<select', `<select data-b="loc" data-i="${i}" aria-label="Lagerort"`)}
      </div>
    </div>
    <button class="x" data-a="bon-del" data-id="${i}" aria-label="Zeile löschen">✕</button>
  </div>`;
}
function bonSumHtml() {
  const b = ui.bon;
  const sum = b.lines.filter(l => l.on).reduce((s, l) => s + (parseNum(l.price) || 0), 0);
  const tot = parseNum(b.total);
  const diff = tot != null ? +(tot - sum).toFixed(2) : null;
  return `<div><span>Erkannt: <b>${eur(sum)}</b></span>
    <label class="inline">Summe laut Bon <input inputmode="decimal" data-b="total" value="${tot != null ? String(tot).replace('.', ',') : ''}" placeholder="0,00"> €</label></div>
    ${diff ? `<small class="${Math.abs(diff) > 1 ? 'warn' : ''}">Differenz ${eur(diff)}${Math.abs(diff) < 3 ? ' – oft Pfand' : ' – fehlt eine Zeile?'}</small>` : (tot != null ? '<small class="ok">✓ passt zur Bonsumme</small>' : '')}`;
}
function purchaseRow(p) {
  return `<div class="row"><div class="grow"><div class="nm">${esc(p.shop)} · ${eur(p.total)}</div><small>${fmtDate(p.date)}${p.n ? ` · ${p.n} Artikel` : ''}</small></div>
    <button class="x" data-a="purchase-del" data-id="${p.id}" aria-label="Einkauf löschen">✕</button></div>`;
}
function reviewLine(l) {
  const prod = findProductForReceipt(l.name);
  let name = prod ? prod.name : '';
  if (!name) {
    // passt der Bon-Artikel zu etwas auf der Einkaufsliste? Dann deren Namen nehmen ("Milch" statt "Bio Vollmilch")
    const items = Store.all('items');
    const it = items.find(i => !i.done && sameThing(i.name, l.name)) || items.find(i => sameThing(i.name, l.name));
    name = it ? it.name : l.name;
  }
  return { raw: l.raw || '', orig: l.name, name, qty: l.qty || 1, price: l.price, loc: storageFor(name, prod).loc, on: true };
}
async function handleBonFile(file, append) {
  if (!file) return;
  if (!append || !ui.bon) ui.bon = { status: 'ocr', progress: 0, msg: '', lines: [], shop: '', date: today(), total: null, text: '' };
  ui.bon.status = 'ocr'; ui.bon.progress = 0;
  ui.tab = 'bon'; render();
  try {
    const text = await ocrReceipt(file, (p, msg) => {
      ui.bon.progress = p; ui.bon.msg = msg;
      const bar = $('#bonbar'), m = $('#bonmsg');
      if (bar) bar.style.width = Math.round(p * 100) + '%';
      if (m) m.textContent = msg;
    });
    const res = parseReceipt(text);
    const lines = res.lines.map(reviewLine);
    ui.bon.lines.push(...lines);
    if (!ui.bon.shop) ui.bon.shop = res.shop;
    if (res.date && !append) ui.bon.date = res.date;
    if (res.total != null) ui.bon.total = res.total;
    ui.bon.text = (ui.bon.text ? ui.bon.text + '\n— Foto 2 —\n' : '') + text;
    ui.bon.status = 'review';
    if (!lines.length) toast('Keine Artikel erkannt. Bitte ein schärferes Foto machen oder Zeilen von Hand ergänzen.');
  } catch (e) {
    console.error(e);
    ui.bon.msg = e.message || String(e);
    ui.bon.status = ui.bon.lines.length ? 'review' : 'error';
    if (ui.bon.status === 'review') toast(ui.bon.msg);
  }
  render();
}
function saveBon() {
  const b = ui.bon;
  const shop = b.shop || 'Sonstige', date = b.date || today();
  let n = 0, sum = 0;
  for (const l of b.lines) {
    if (!l.on || !String(l.name).trim()) continue;
    const qty = Math.max(1, Math.round(parseNum(l.qty) || 1));
    const price = parseNum(l.price) || 0;
    const prod = ensureProduct(l.name);
    const alias = norm(l.orig);
    if (alias && alias !== norm(prod.name)) {
      for (const other of products()) if (other.id !== prod.id && (other.aliases || []).includes(alias)) { other.aliases = other.aliases.filter(a => a !== alias); Store.put('products', other); }
      prod.aliases = [...new Set([...(prod.aliases || []), alias])];
    }
    if (price > 0) { prod.prices = prod.prices || {}; prod.prices[shop] = { p: +(price / qty).toFixed(2), d: date }; }
    prod.buys = (prod.buys || 0) + 1;
    if (l.loc && l.loc !== prod.loc && prod.buys <= 1) prod.loc = l.loc;
    Store.put('products', prod);
    if (l.loc) addToPantry(prod.name, qty, { productId: prod.id, loc: l.loc, date });
    for (const it of Store.all('items')) if (it.productId === prod.id || sameThing(it.name, prod.name) || (l.orig && sameThing(it.name, l.orig))) Store.del('items', it.id);
    n++; sum += price;
  }
  if (!n) { toast('Keine Zeile ausgewählt'); return; }
  const tot = parseNum(b.total);
  Store.put('purchases', { date, shop, total: +((tot && tot > 0) ? tot : sum).toFixed(2), n });
  ui.bon = null;
  toast(`Gespeichert: ${n} Artikel, ${eur(tot || sum)}`);
  go('vorrat');
}

// ---------- Ansicht: Rezepte ----------
function viewRezepte() {
  const exp = expiring(3);
  return `
  ${exp.length ? `<div class="banner info">🌱 Bald verbrauchen: ${exp.slice(0, 4).map(p => esc(p.name)).join(', ')}. Rezepte damit stehen oben.</div>` : ''}
  <input id="rq" type="search" placeholder="Rezept oder Zutat suchen" value="${esc(ui.rq)}" autocomplete="off">
  <div class="chips">
    <button class="chip ${ui.rf.quick ? 'on' : ''}" data-a="rf" data-id="quick">bis 30 Min.</button>
    <button class="chip ${ui.rf.veg ? 'on' : ''}" data-a="rf" data-id="veg">Vegetarisch</button>
    <button class="chip ${ui.rf.fisch ? 'on' : ''}" data-a="rf" data-id="fisch">Mit Fisch</button>
  </div>
  <div id="rlist">${recipeListHtml()}</div>`;
}
function filteredRecipes(q, opts = {}) {
  const pan = pantry().filter(p => (+p.qty || 0) > 0), bs = basicsSet();
  const nq = norm(q);
  return RECIPES
    .filter(r => !ui.rf.quick || r.t <= 30)
    .filter(r => !ui.rf.veg || r.tags.includes('veg'))
    .filter(r => !ui.rf.fisch || r.tags.includes('fisch'))
    .filter(r => !opts.noBreakfast || !r.tags.includes('fruehstueck'))
    .filter(r => !nq || norm(r.n).includes(nq) || r.z.some(z => norm(z[1]).includes(nq)))
    .map(r => ({ r, a: analyze(r, pan, bs) }))
    .sort((x, y) => y.a.score - x.a.score || x.r.t - y.r.t);
}
function recipeListHtml() {
  const list = filteredRecipes(ui.rq);
  if (!list.length) return '<p class="empty">Kein Rezept gefunden.</p>';
  const hasPantry = pantry().length > 0;
  return list.map(({ r, a }) => {
    const tot = a.have.length + a.miss.length;
    return `<div class="card recipe" data-a="r-open" data-id="${r.id}">
      <div class="rtop"><b>${esc(r.n)}</b><span class="time">${r.t} Min.</span></div>
      <div class="badges">${recipeBadges(r)}</div>
      ${hasPantry ? `<div class="have"><div class="bar"><div style="width:${Math.round(a.ratio * 100)}%"></div></div>
        <small>${a.have.length} von ${tot} Zutaten da${a.miss.length && a.miss.length <= 3 ? ' · fehlt: ' + a.miss.map(m => esc(m[1])).join(', ') : ''}</small></div>` : ''}
      ${a.exp.length ? `<small class="warn">Verbraucht: ${a.exp.map(esc).join(', ')}</small>` : ''}
    </div>`;
  }).join('');
}
function openRecipe(id) {
  const r = recipeById(id); if (!r) return;
  const a = analyze(r);
  const haveMap = new Map(a.have.map(h => [h.ing, h.hit]));
  const days = weekDates(0).concat(weekDates(1)).filter(d => d >= today()).slice(0, 8);
  const dayOpts = days.map(d => { const p = Store.get('plan', d); const pr = p && recipeById(p.r); return [d, `${WD_LONG[new Date(d + 'T12:00').getDay()]}, ${fmtDate(d)}${pr ? ' – ' + pr.n : ''}`]; });
  openModal(`
    <h2>${esc(r.n)}</h2>
    <div class="meta">⏱ ${r.t} Min. · ca. ${r.kcal} kcal · ${r.ew} g Eiweiß · für 2 Personen</div>
    <div class="badges">${recipeBadges(r)}</div>
    <h3>Zutaten</h3>
    <ul class="ings">${r.z.map(ing => {
      const hit = haveMap.get(ing), basic = a.basic.includes(ing);
      const cls = hit ? 'have' : basic ? 'basic' : 'miss';
      const extra = hit ? (hit.mhd && daysUntil(hit.mhd) <= 3 ? ` <small class="warn">${esc(hit.name)}, ${mhdLabel(hit.mhd)[0]}</small>` : ` <small>${esc(hit.name)}</small>`) : basic ? ' <small>Grundzutat</small>' : '';
      return `<li class="${cls}"><span class="amt">${esc(ing[2])}</span> ${esc(ing[1])}${extra}</li>`;
    }).join('')}</ul>
    ${a.miss.length ? `<button class="primary wide" data-a="r-missing" data-id="${r.id}">${a.miss.length} fehlende Zutat${a.miss.length > 1 ? 'en' : ''} auf die Einkaufsliste</button>` : '<p class="ok">✓ Alles da!</p>'}
    <div class="planrow">${selectHtml('planday', dayOpts, days[0]).replace('<select', '<select id="planday"')}<button class="ghost" data-a="r-plan" data-id="${r.id}">Einplanen</button></div>
    <h3>Zubereitung</h3>
    <ol class="steps">${r.s.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    ${a.have.length ? `<button class="ghost wide" data-a="r-cooked" data-id="${r.id}">Gekocht – Vorrat aktualisieren</button>` : ''}
  `, 'tall');
}
function openCooked(id) {
  const r = recipeById(id); const a = analyze(r);
  const hits = [...new Map(a.have.map(h => [h.hit.id, h.hit])).values()];
  openModal(`<h2>Was ist jetzt aufgebraucht?</h2><p class="hint">Angehakte Sachen werden aus dem Vorrat genommen. Was noch übrig ist, einfach nicht anhaken.</p>
    <form data-f="cooked">${hits.map(p => `<label class="checkrow"><input type="checkbox" name="p" value="${p.id}"> ${esc(p.name)} <small>(${fmtQty(p.qty)} da)</small></label>`).join('')}
    <button class="primary wide">Übernehmen</button></form>`);
}

// ---------- Ansicht: Wochenplan ----------
function viewWoche() {
  const dates = weekDates(ui.week);
  const t = today();
  const label = ui.week === 0 ? 'Diese Woche' : ui.week === 1 ? 'Nächste Woche' : ui.week === -1 ? 'Letzte Woche' : `${fmtDate(dates[0])} – ${fmtDate(dates[6])}`;
  const planItems = Store.all('items').filter(i => !i.done && dates.some(d => i.src === 'plan:' + d)).length;
  return `
  <div class="weeknav"><button class="ghost" data-a="week" data-id="-1" aria-label="Woche zurück">‹</button><div><b>${label}</b><small>${fmtDate(dates[0])} – ${fmtDate(dates[6])}</small></div><button class="ghost" data-a="week" data-id="1" aria-label="Woche vor">›</button></div>
  <div class="card list">${dates.map(d => {
    const p = Store.get('plan', d), r = p && recipeById(p.r);
    const past = d < t;
    return `<div class="row day ${d === t ? 'today' : ''} ${past ? 'past' : ''}">
      <div class="dname"><b>${wdShort(d)}</b><small>${fmtDate(d)}</small></div>
      ${r ? `<div class="grow" data-a="r-open" data-id="${r.id}"><div class="nm">${esc(r.n)}</div><small>${r.t} Min. · ca. ${r.kcal} kcal</small></div>
        <button class="x" data-a="plan-clear" data-id="${d}" aria-label="Gericht entfernen">✕</button>`
      : `<div class="grow"><button class="ghost small" data-a="plan-pick" data-id="${d}">+ Gericht wählen</button></div>`}
    </div>`;
  }).join('')}</div>
  <button class="primary wide" data-a="plan-auto">Freie Tage automatisch füllen</button>
  <p class="hint">Fehlende Zutaten kommen beim Einplanen automatisch auf die Einkaufsliste${planItems ? ` (gerade ${planItems} Artikel für diese Woche)` : ''}. Wird ein Gericht entfernt, verschwinden seine noch nicht gekauften Zutaten wieder.</p>`;
}
function openPicker(date) {
  ui.pickq = '';
  openModal(`<h2>Gericht für ${WD_LONG[new Date(date + 'T12:00').getDay()]}, ${fmtDate(date)}</h2>
    <input id="pickq" type="search" placeholder="Suchen" autocomplete="off" data-date="${date}">
    <div id="picklist">${pickListHtml(date)}</div>`, 'tall');
}
function pickListHtml(date) {
  return filteredRecipes(ui.pickq).slice(0, 40).map(({ r, a }) =>
    `<div class="row pick" data-a="plan-set" data-id="${r.id}" data-date="${date}"><div class="grow"><div class="nm">${esc(r.n)}</div>
      <small>${r.t} Min. · ${a.have.length}/${a.have.length + a.miss.length} Zutaten da${a.exp.length ? ' · verbraucht ' + a.exp.map(esc).join(', ') : ''}</small></div></div>`).join('');
}
function autoPlan() {
  const dates = weekDates(ui.week).filter(d => d >= today() && !Store.get('plan', d));
  if (!dates.length) { toast('Keine freien Tage in dieser Woche'); return; }
  const recent = new Set(Store.all('plan').filter(p => Math.abs(daysUntil(p.id)) <= 14).map(p => p.r));
  // etwas Zufall, damit nicht jede Woche dieselben Gerichte kommen
  const cands = filteredRecipes('', { noBreakfast: true }).filter(x => !recent.has(x.r.id))
    .map(x => ({ ...x, k: x.a.score + Math.random() * 0.2 })).sort((x, y) => y.k - x.k);
  let n = 0, fish = 0, added = 0;
  for (const d of dates) {
    // ca. 2× Fisch pro Woche, sonst vegetarisch
    let pick = cands.find(x => (fish < 2 || !x.r.tags.includes('fisch')));
    if (!pick) break;
    cands.splice(cands.indexOf(pick), 1);
    if (pick.r.tags.includes('fisch')) fish++;
    added += planSet(d, pick.r.id); n++;
  }
  toast(`${n} Tage geplant${added ? `, ${added} Zutaten auf der Liste` : ''}`);
}

// ---------- Ansicht: Mehr ----------
const MORE_TITLES = { ausgaben: 'Ausgaben', produkte: 'Produkte & Preise', haushalt: 'Haushalt & Sync', einstellungen: 'Einstellungen' };
function viewMehr() {
  if (ui.more === 'ausgaben') return viewAusgaben();
  if (ui.more === 'produkte') return viewProdukte();
  if (ui.more === 'haushalt') return viewHaushalt();
  if (ui.more === 'einstellungen') return viewEinstellungen();
  const syncTxt = !Store.syncAvailable() ? 'noch nicht eingerichtet' : Store.household ? ({ online: 'verbunden', verbinde: 'verbindet …', fehler: 'Fehler', lokal: 'aus' }[Store.sync]) : 'nicht verbunden';
  return `<div class="card list menu">
    <div class="row" data-a="more" data-id="ausgaben"><div class="grow"><div class="nm">Ausgaben</div><small>Monatsübersicht, Budget, Läden</small></div><span>›</span></div>
    <div class="row" data-a="more" data-id="produkte"><div class="grow"><div class="nm">Produkte &amp; Preise</div><small>Preise je Laden, Mindestbestand, Stammartikel</small></div><span>›</span></div>
    <div class="row" data-a="more" data-id="haushalt"><div class="grow"><div class="nm">Haushalt &amp; Sync</div><small>Zweites Handy verbinden · ${syncTxt}</small></div><span>›</span></div>
    <div class="row" data-a="more" data-id="einstellungen"><div class="grow"><div class="nm">Einstellungen &amp; Backup</div><small>Grundzutaten, Budget, Daten sichern</small></div><span>›</span></div>
  </div>
  <p class="hint center">mealplanner ${APP_VERSION}</p>`;
}
function monthKey(iso) { return iso.slice(0, 7); }
function viewAusgaben() {
  const ps = Store.all('purchases');
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1); return isoDate(d).slice(0, 7); });
  const sums = Object.fromEntries(months.map(m => [m, 0]));
  for (const p of ps) if (sums[monthKey(p.date)] != null) sums[monthKey(p.date)] += p.total || 0;
  const cur = months[5], curSum = sums[cur], budget = +settings().budget || 0;
  const max = Math.max(1, ...Object.values(sums), budget);
  const byShop = {};
  for (const p of ps) if (monthKey(p.date) === cur) byShop[p.shop] = (byShop[p.shop] || 0) + (p.total || 0);
  const recent = ps.sort((a, b) => b.date.localeCompare(a.date) || (b.u || 0) - (a.u || 0)).slice(0, 20);
  const mName = m => MONTHS[+m.slice(5) - 1];
  return `
  <div class="card">
    <small>${mName(cur)} ${cur.slice(0, 4)}</small>
    <div class="big">${eur(curSum)}</div>
    ${budget ? `<div class="progress ${curSum > budget ? 'over' : ''}"><div style="width:${Math.min(100, curSum / budget * 100)}%"></div></div>
      <small>${curSum > budget ? `${eur(curSum - budget)} über dem Budget` : `noch ${eur(budget - curSum)} von ${eur(budget)} Budget`}</small>`
      : '<small>Ein Monatsbudget lässt sich unter Einstellungen festlegen.</small>'}
  </div>
  <div class="card"><b>Letzte 6 Monate</b>
    <div class="bars">${months.map(m => `<div class="barcol"><small>${sums[m] ? Math.round(sums[m]) + ' €' : ''}</small><div class="b ${budget && sums[m] > budget ? 'over' : ''}" style="height:${Math.round(sums[m] / max * 100)}%"></div><span>${mName(m).slice(0, 3)}</span></div>`).join('')}
</div>
  </div>
  ${Object.keys(byShop).length ? `<div class="card"><b>Diesen Monat nach Laden</b>${Object.entries(byShop).sort((a, b) => b[1] - a[1]).map(([s, v]) => `<div class="shoprow"><span>${esc(s)}</span><div class="sbar"><div style="width:${v / curSum * 100}%"></div></div><span>${eur(v)}</span></div>`).join('')}</div>` : ''}
  <button class="ghost wide" data-a="purchase-new">+ Einkauf ohne Bon eintragen</button>
  ${recent.length ? `<div class="label">Einkäufe</div><div class="card list">${recent.map(purchaseRow).join('')}</div>` : '<p class="empty">Noch keine Einkäufe. Sie werden beim Speichern eines Kassenzettels automatisch erfasst.</p>'}`;
}
function viewProdukte() {
  return `<input id="prodq" type="search" placeholder="Produkt suchen" value="${esc(ui.prodq)}" autocomplete="off">
    <button class="ghost wide" data-a="prod-new">+ Neues Produkt</button>
    <div id="prodlistview">${productListHtml()}</div>`;
}
function productListHtml() {
  const q = norm(ui.prodq);
  const ps = products().filter(p => !q || norm(p.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  if (!ps.length) return '<p class="empty">Noch keine Produkte. Sie entstehen automatisch beim ersten Kassenzettel.</p>';
  return `<div class="card list">${ps.map(p => {
    const pi = priceInfo(p, '');
    const tags = [p.staple ? 'Stammartikel' : '', p.minStock > 0 ? `min. ${fmtQty(p.minStock)}` : ''].filter(Boolean).join(' · ');
    return `<div class="row" data-a="prod-edit" data-id="${p.id}"><div class="grow"><div class="nm">${esc(p.name)}</div><small>${esc(p.aisle)}${tags ? ' · ' + tags : ''}</small></div>
      ${pi ? `<div class="price">${eur(pi.p)}<small>${esc(pi.cheapest)}</small></div>` : ''}</div>`;
  }).join('')}</div>`;
}
function openProduct(id) {
  const p = id ? Store.get('products', id) : { name: '', aisle: 'Sonstiges', loc: 'schrank', shelf: 30, prices: {}, aliases: [], minStock: 0, staple: false };
  if (!p) return;
  openModal(`<h2>${id ? esc(p.name) : 'Neues Produkt'}</h2>
    <form data-f="product" data-id="${id || ''}">
      <label>Name<input name="name" value="${esc(p.name)}" required></label>
      <div class="grid2"><label>Gang im Laden${selectHtml('aisle', AISLE_OPTS(), p.aisle)}</label><label>Lagerort${selectHtml('loc', LOC_OPTS(), p.loc)}</label></div>
      <div class="grid2"><label>Haltbar (Tage, 0 = kein Datum)<input name="shelf" type="number" min="0" inputmode="numeric" value="${p.shelf ?? ''}"></label>
        <label>Mindestbestand<input name="minStock" type="number" min="0" step="1" inputmode="numeric" value="${p.minStock || 0}"></label></div>
      <label class="checkrow"><input type="checkbox" name="staple" ${p.staple ? 'checked' : ''}> Stammartikel (immer unter „Häufig gekauft“)</label>
      <h3>Preise je Laden <small>(pro Stück)</small></h3>
      <div class="pricegrid">${SHOPS.map(s => { const v = p.prices && p.prices[s]; return `<label>${s}<input name="price_${s}" inputmode="decimal" value="${v ? String(v.p).replace('.', ',') : ''}" placeholder="–">${v && v.d ? `<small>${fmtDate(v.d)}</small>` : ''}</label>`; }).join('')}</div>
      ${(p.aliases || []).length ? `<h3>Namen auf dem Bon</h3><div class="chips wrap">${p.aliases.map(a => `<span class="chip small">${esc(a)} <button type="button" data-a="alias-del" data-id="${p.id}" data-alias="${esc(a)}" aria-label="entfernen">✕</button></span>`).join('')}</div>` : ''}
      <button class="primary wide">Speichern</button>
      ${id ? `<button type="button" class="danger wide" data-a="prod-del" data-id="${id}">Produkt löschen</button>` : ''}
    </form>`, 'tall');
}
function viewHaushalt() {
  if (!Store.syncAvailable()) return `<div class="card"><b>Sync ist noch nicht eingerichtet</b>
    <p>Damit beide Handys dieselbe Liste sehen, braucht die App einmalig ein kostenloses Firebase-Projekt. Die Schritte stehen in der Anleitung (ANLEITUNG.md). Bis dahin speichert die App alles nur auf diesem Gerät.</p></div>`;
  if (!Store.household) return `<div class="card"><b>Neuen Haushalt anlegen</b>
      <p>Auf dem ersten Handy: legt einen Haushalt an und lädt die Daten dieses Geräts hoch. Danach bekommst du einen Code und einen Link fürs zweite Handy.</p>
      <button class="primary wide" data-a="hh-create">Haushalt anlegen</button></div>
    <div class="card"><b>Einem Haushalt beitreten</b>
      <p>Auf dem zweiten Handy: Code eingeben (oder einfach den geteilten Link öffnen). Die Daten auf diesem Gerät werden dabei durch die gemeinsamen ersetzt.</p>
      <form data-f="join"><input name="code" placeholder="MP-XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off"><button class="primary wide">Beitreten</button></form></div>`;
  const st = { online: ['ok', 'Verbunden – Änderungen erscheinen sofort auf beiden Handys.'], verbinde: ['warn', 'Verbindet … (ohne Internet wird später abgeglichen)'], fehler: ['bad', 'Fehler: ' + Store.syncMsg], lokal: ['', ''] }[Store.sync] || ['', ''];
  return `<div class="card"><b>Haushalts-Code</b><div class="code">${esc(Store.household)}</div>
      <p class="${st[0]}">${esc(st[1])}</p>
      <button class="primary wide" data-a="hh-share">Link fürs zweite Handy teilen</button></div>
    <div class="card"><p class="hint">Wer den Code kennt, kann die Liste sehen und ändern. Gebt ihn also nur in der Familie weiter.</p>
      <button class="ghost wide" data-a="hh-leave">Haushalt auf diesem Gerät trennen</button></div>`;
}
function viewEinstellungen() {
  const s = settings();
  return `<form class="card" data-f="settings">
      <label>Monatsbudget für Einkäufe (€)<input name="budget" inputmode="decimal" value="${s.budget ? String(s.budget).replace('.', ',') : ''}" placeholder="z. B. 400"></label>
      <label>Grundzutaten (gelten beim Kochen als immer da, mit Komma trennen)<textarea name="basics" rows="3">${esc((s.basics || BASICS_DEFAULT).join(', '))}</textarea></label>
      <button class="primary wide">Speichern</button></form>
    <div class="card"><b>Backup</b><p class="hint">Sichert alle Daten (Listen, Vorrat, Preise, Plan) als Datei.</p>
      <button class="ghost wide" data-a="backup">Backup herunterladen</button>
      <label class="ghost wide">Backup einspielen<input type="file" accept="application/json,.json" data-file="restore" hidden></label></div>
    <div class="card"><button class="ghost wide" data-a="update">Nach Update suchen</button></div>`;
}

// ---------- Modal & Toast ----------
function openModal(html, cls = '') {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet ${cls}" role="dialog"><button class="close" data-a="close" aria-label="Schließen">✕</button>${html}</div>`;
  m.classList.add('open');
  document.body.classList.add('noscroll');
}
function closeModal() { $('#modal').classList.remove('open'); $('#modal').innerHTML = ''; document.body.classList.remove('noscroll'); }
function toast(msg, label, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (label ? `<button id="toastbtn">${esc(label)}</button>` : '');
  t.classList.add('show');
  if (label) $('#toastbtn').onclick = () => { t.classList.remove('show'); fn(); };
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), label ? 6000 : 3000);
}

// ---------- Aktionen ----------
const ACTIONS = {
  tab: id => go(id),
  more: id => { ui.tab = 'mehr'; ui.more = id; render(); window.scrollTo(0, 0); },
  back: () => { ui.more = ''; render(); },
  close: () => closeModal(),

  'list-pick': id => { ui.listId = id; render(); },
  'list-new': () => openModal(`<h2>Neue Liste</h2><form data-f="list"><label>Name<input name="name" placeholder="z. B. Aldi oder Wochenmarkt" required></label>
      <label>Laden (für die Preise)${selectHtml('shop', SHOP_OPTS('egal / gemischt'), '')}</label><button class="primary wide">Anlegen</button></form>`),
  'list-edit': id => { const l = Store.get('lists', id); openModal(`<h2>Liste bearbeiten</h2><form data-f="list" data-id="${id}"><label>Name<input name="name" value="${esc(l.name)}" required></label>
      <label>Laden (für die Preise)${selectHtml('shop', SHOP_OPTS('egal / gemischt'), l.shop || '')}</label><button class="primary wide">Speichern</button>
      <button type="button" class="ghost wide" data-a="list-cleardone" data-id="${id}">Abgehakte entfernen</button>
      ${lists().length > 1 ? `<button type="button" class="danger wide" data-a="list-del" data-id="${id}">Liste löschen</button>` : ''}</form>`); },
  'list-del': id => {
    if (!confirm('Liste mit allen Einträgen löschen?')) return;
    for (const it of Store.all('items')) if (it.listId === id) Store.del('items', it.id);
    Store.del('lists', id); ui.listId = null; closeModal(); render();
  },
  'list-cleardone': id => { for (const it of Store.all('items')) if (it.listId === id && it.done) Store.del('items', it.id); closeModal(); render(); },
  'staple-add': id => { const p = Store.get('products', id); if (p) { addItem(p.name, { listId: ui.listId }); render(); } },
  'item-toggle': id => { const it = Store.get('items', id); if (!it) return; it.done = !it.done; Store.put('items', it); render(); },
  'item-edit': id => {
    const it = Store.get('items', id); if (!it) return;
    const prod = productFor(it);
    const prices = prod && prod.prices ? Object.entries(prod.prices).filter(([, v]) => v && v.p > 0).sort((a, b) => a[1].p - b[1].p) : [];
    openModal(`<h2>${esc(it.name)}</h2><form data-f="item" data-id="${id}">
      <label>Name<input name="name" value="${esc(it.name)}" required></label>
      <div class="grid2"><label>Menge<input name="qty" type="number" min="1" step="1" inputmode="numeric" value="${it.qty || 1}"></label>
        <label>Liste${selectHtml('listId', lists().map(l => [l.id, l.name]), it.listId)}</label></div>
      <label>Gang im Laden${selectHtml('aisle', AISLE_OPTS(), it.aisle || 'Sonstiges')}</label>
      <label>Notiz<input name="note" value="${esc(it.note)}" placeholder="z. B. Bio, 1 kg"></label>
      ${prices.length ? `<div class="pricelist">${prices.map(([s, v]) => `<span><b>${esc(s)}</b> ${eur(v.p)}</span>`).join('')}</div>` : ''}
      <button class="primary wide">Speichern</button>
      <button type="button" class="danger wide" data-a="item-del" data-id="${id}">Löschen</button></form>`);
  },
  'item-del': id => { Store.del('items', id); closeModal(); render(); },
  finish: () => openModal(`<h2>Einkauf fertig</h2><p>Wie sollen die abgehakten Sachen übernommen werden?</p>
      <button class="primary wide" data-a="finish-bon">📷 Kassenzettel scannen (mit Preisen)</button>
      <button class="ghost wide" data-a="finish-pantry">Ohne Bon in den Vorrat buchen</button>
      <button class="ghost wide" data-a="list-cleardone" data-id="${ui.listId}">Nur von der Liste entfernen</button>`),
  'finish-bon': () => { closeModal(); go('bon'); },
  'finish-pantry': () => {
    let n = 0;
    for (const it of Store.all('items')) if (it.listId === ui.listId && it.done) {
      const prod = ensureProduct(it.name); prod.buys = (prod.buys || 0) + 1; Store.put('products', prod);
      addToPantry(prod.name, it.qty || 1, { productId: prod.id }); Store.del('items', it.id); n++;
    }
    closeModal(); toast(`${n} Sachen in den Vorrat gebucht`); render();
  },

  loc: id => { ui.loc = id; render(); },
  'p-inc': id => { const p = Store.get('pantry', id); if (!p) return; p.qty = (+p.qty || 0) + 1; Store.put('pantry', p); render(); },
  'p-dec': id => {
    const p = Store.get('pantry', id); if (!p) return;
    const q = +((+p.qty || 0) - 1).toFixed(2);
    if (q <= 0) usedUp(p); else { p.qty = q; Store.put('pantry', p); checkMinStock(); }
    render();
  },
  'p-add': () => openModal(`<h2>In den Vorrat</h2><form data-f="pantry">
      <label>Was?<input name="name" list="prodlist" required autocomplete="off"></label>${datalist()}
      <div class="grid2"><label>Menge<input name="qty" type="number" min="0" step="1" inputmode="numeric" value="1"></label>
        <label>Lagerort${selectHtml('loc', [['', 'automatisch'], ...LOC_OPTS()], ui.loc === 'alle' ? '' : ui.loc)}</label></div>
      <label>Haltbar bis <small>(leer = automatisch geschätzt)</small><input name="mhd" type="date"></label>
      <button class="primary wide">Hinzufügen</button></form>`),
  'p-edit': id => {
    const p = Store.get('pantry', id); if (!p) return;
    const prod = (p.productId && Store.get('products', p.productId)) || findProduct(p.name);
    openModal(`<h2>${esc(p.name)}</h2><form data-f="pantry" data-id="${id}">
      <label>Name<input name="name" value="${esc(p.name)}" required></label>
      <div class="grid2"><label>Menge<input name="qty" type="number" min="0" step="any" inputmode="decimal" value="${p.qty}"></label>
        <label>Lagerort${selectHtml('loc', LOC_OPTS(), p.loc)}</label></div>
      <label>Haltbar bis<input name="mhd" type="date" value="${esc(p.mhd || '')}"></label>
      <div class="chips wrap"><button type="button" class="chip small" data-a="mhd-set" data-id="3">+3 Tage</button><button type="button" class="chip small" data-a="mhd-set" data-id="7">+1 Woche</button><button type="button" class="chip small" data-a="mhd-set" data-id="30">+1 Monat</button><button type="button" class="chip small" data-a="mhd-set" data-id="">kein Datum</button></div>
      <label>Mindestbestand <small>(fällt der Vorrat darunter, kommt es auf die Liste)</small><input name="minStock" type="number" min="0" step="1" inputmode="numeric" value="${prod ? prod.minStock || 0 : 0}"></label>
      <button class="primary wide">Speichern</button>
      <button type="button" class="ghost wide" data-a="p-tolist" data-id="${id}">Auf die Einkaufsliste</button>
      <button type="button" class="danger wide" data-a="p-used" data-id="${id}">Aufgebraucht</button></form>`);
  },
  'mhd-set': (days) => { const f = $('#modal form'); f.mhd.value = days === '' ? '' : addDays(today(), +days); },
  'p-tolist': id => { const p = Store.get('pantry', id); if (p) { addItem(p.name); toast('Auf die Einkaufsliste gesetzt'); } closeModal(); render(); },
  'p-used': id => { const p = Store.get('pantry', id); closeModal(); if (p) usedUp(p); render(); },

  'bon-manual': () => { ui.tab = 'bon'; ui.bon = { status: 'review', lines: [{ raw: '', orig: '', name: '', qty: 1, price: '', loc: 'kuehl', on: true }], shop: '', date: today(), total: null, text: '' }; render(); },
  'bon-addline': () => { ui.bon.lines.push({ raw: '', orig: '', name: '', qty: 1, price: '', loc: 'kuehl', on: true }); render(); const ins = document.querySelectorAll('.bname'); ins[ins.length - 1]?.focus(); },
  'bon-del': i => { ui.bon.lines.splice(+i, 1); render(); },
  'bon-save': () => saveBon(),
  'bon-cancel': () => { if (confirm('Erkannten Bon verwerfen?')) { ui.bon = null; render(); } },
  'purchase-del': id => { if (confirm('Diesen Einkauf aus der Ausgabenübersicht löschen?')) { Store.del('purchases', id); render(); } },
  'purchase-new': () => openModal(`<h2>Einkauf eintragen</h2><form data-f="purchase">
      <div class="grid2"><label>Laden${selectHtml('shop', SHOP_OPTS(), 'Aldi')}</label><label>Datum<input name="date" type="date" value="${today()}"></label></div>
      <label>Betrag (€)<input name="total" inputmode="decimal" required placeholder="0,00"></label>
      <button class="primary wide">Speichern</button></form>`),

  rf: id => { ui.rf[id] = !ui.rf[id]; if (id === 'veg' && ui.rf.veg) ui.rf.fisch = false; if (id === 'fisch' && ui.rf.fisch) ui.rf.veg = false; render(); },
  'r-open': id => openRecipe(id),
  'r-missing': id => { const r = recipeById(id); const n = addMissing(r, '', r.n); closeModal(); toast(n ? `${n} Zutaten auf die Einkaufsliste gesetzt` : 'Steht schon alles auf der Liste'); render(); },
  'r-plan': id => { const d = $('#planday').value; const n = planSet(d, id); closeModal(); toast(`Für ${WD_LONG[new Date(d + 'T12:00').getDay()]} eingeplant${n ? `, ${n} Zutaten auf der Liste` : ''}`); render(); },
  'r-cooked': id => openCooked(id),

  week: d => { ui.week += +d; render(); },
  'plan-pick': d => openPicker(d),
  'plan-set': (rid, el) => { const d = el.dataset.date; const n = planSet(d, rid); closeModal(); toast(n ? `Eingeplant, ${n} Zutaten auf der Liste` : 'Eingeplant'); render(); },
  'plan-clear': d => { planClear(d); render(); },
  'plan-auto': () => { autoPlan(); render(); },

  'prod-new': () => openProduct(''),
  'prod-edit': id => openProduct(id),
  'prod-del': id => { if (!confirm('Produkt mit allen gespeicherten Preisen löschen?')) return; Store.del('products', id); closeModal(); render(); },
  'alias-del': (id, el) => { const p = Store.get('products', id); p.aliases = (p.aliases || []).filter(a => a !== el.dataset.alias); Store.put('products', p); el.closest('.chip').remove(); },

  'hh-create': async () => {
    const code = newHouseholdCode();
    await Store.connect(code, 'create');
    if (Store.sync !== 'fehler') { toast('Haushalt angelegt'); }
    render();
  },
  'hh-share': async () => {
    const url = location.origin + location.pathname + '?haushalt=' + encodeURIComponent(Store.household);
    const text = 'Unsere gemeinsame Einkaufsliste (mealplanner): Link auf dem iPhone in Safari öffnen und dann „Zum Home-Bildschirm“.';
    if (navigator.share) { try { await navigator.share({ title: 'mealplanner', text, url }); } catch (e) { /* abgebrochen */ } }
    else { try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch (e) { prompt('Link kopieren:', url); } }
  },
  'hh-leave': () => { if (!confirm('Sync auf diesem Gerät beenden? Die Daten bleiben auf dem Gerät, werden aber nicht mehr abgeglichen.')) return; Store.leave(); render(); },
  'hh-join-url': (code) => { closeModal(); joinHousehold(code); },

  backup: () => {
    const blob = new Blob([JSON.stringify({ app: 'mealplanner', v: 1, date: today(), data: Store.data }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `mealplanner-backup-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  },
  update: async () => {
    if (navigator.serviceWorker) { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }
    location.reload();
  },
};

async function joinHousehold(code) {
  code = String(code || '').trim().toUpperCase();
  if (!/^MP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) { toast('Der Code sieht nicht richtig aus (MP-XXXX-XXXX-XXXX)'); return; }
  await Store.connect(code, 'join');
  if (Store.sync !== 'fehler') toast('Mit dem Haushalt verbunden');
  ui.tab = 'liste'; ui.listId = null; render();
}

const FORMS = {
  add: f => {
    const v = f.q.value.trim(); if (!v) return;
    let qty = 1, name = v, m;
    if ((m = v.match(/^(\d+)\s*(?:x|×|stk\.?|stück)?\s+(.+)$/i))) { qty = +m[1]; name = m[2]; }
    else if ((m = v.match(/^(.+?)\s+(\d+)\s*(?:x|×)$/i))) { name = m[1]; qty = +m[2]; }
    addItem(name, { qty, listId: ui.listId });
    render();
    $('#addInput')?.focus();
  },
  list: f => {
    const id = f.dataset.id;
    const l = id ? Store.get('lists', id) : { order: lists().length };
    l.name = f.name.value.trim(); l.shop = f.shop.value;
    const saved = Store.put('lists', l); ui.listId = saved.id; closeModal(); render();
  },
  item: f => {
    const it = Store.get('items', f.dataset.id); if (!it) return;
    it.name = cap(f.name.value); it.qty = Math.max(1, parseInt(f.qty.value, 10) || 1); it.listId = f.listId.value;
    it.aisle = f.aisle.value; it.note = f.note.value.trim();
    const prod = findProduct(it.name); it.productId = prod ? prod.id : '';
    if (prod && prod.aisle !== it.aisle) { prod.aisle = it.aisle; Store.put('products', prod); } // Gang merken
    Store.put('items', it); closeModal(); render();
  },
  pantry: f => {
    const id = f.dataset.id;
    const name = cap(f.name.value); if (!name) return;
    const qty = parseNum(f.qty.value) ?? 1;
    if (!id) {
      addToPantry(name, qty, { loc: f.loc.value || undefined, mhd: f.mhd.value || undefined });
    } else {
      const p = Store.get('pantry', id); if (!p) return;
      p.name = name; p.loc = f.loc.value; p.mhd = f.mhd.value || '';
      if (qty <= 0) { closeModal(); usedUp(p); render(); return; }
      p.qty = qty;
      const ms = parseInt(f.minStock.value, 10) || 0;
      const prod = (p.productId && Store.get('products', p.productId)) || findProduct(name);
      if (prod || ms > 0) {
        const pr = prod || ensureProduct(name);
        if ((pr.minStock || 0) !== ms) { pr.minStock = ms; Store.put('products', pr); }
        p.productId = pr.id;
      }
      Store.put('pantry', p);
    }
    closeModal(); checkMinStock(); render();
  },
  cooked: f => {
    const ids = [...f.querySelectorAll('input[name=p]:checked')].map(i => i.value);
    closeModal();
    for (const id of ids) { const p = Store.get('pantry', id); if (p) usedUp(p); }
    if (!ids.length) toast('Guten Appetit!');
    render();
  },
  purchase: f => {
    const total = parseNum(f.total.value); if (!total) return;
    Store.put('purchases', { date: f.date.value || today(), shop: f.shop.value, total: +total.toFixed(2), n: 0 });
    closeModal(); render();
  },
  product: f => {
    const id = f.dataset.id;
    const p = id ? Store.get('products', id) : { prices: {}, aliases: [], buys: 0 };
    const name = cap(f.name.value);
    const clash = findProduct(name);
    if (clash && clash.id !== id) { toast('Ein Produkt mit diesem Namen gibt es schon'); return; }
    p.name = name; p.aisle = f.aisle.value; p.loc = f.loc.value;
    p.shelf = parseInt(f.shelf.value, 10); if (isNaN(p.shelf)) p.shelf = 0;
    p.minStock = parseInt(f.minStock.value, 10) || 0; p.staple = f.staple.checked;
    p.prices = p.prices || {};
    for (const s of SHOPS) {
      const v = parseNum(f['price_' + s].value);
      if (v && v > 0) { if (!p.prices[s] || p.prices[s].p !== v) p.prices[s] = { p: v, d: today() }; }
      else delete p.prices[s];
    }
    Store.put('products', p); closeModal(); checkMinStock(); render();
  },
  join: f => joinHousehold(f.code.value),
  settings: f => {
    const s = settings();
    s.budget = parseNum(f.budget.value) || 0;
    s.basics = f.basics.value.split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
    Store.put('settings', s); toast('Gespeichert'); render();
  },
};

// ---------- Ereignisse ----------
document.addEventListener('click', e => {
  if (e.target.id === 'modal') { closeModal(); return; }
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.a];
  if (fn) { e.preventDefault(); fn(el.dataset.id, el, e); }
});
document.addEventListener('submit', e => {
  const fn = FORMS[e.target.dataset.f];
  if (fn) { e.preventDefault(); fn(e.target); }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.b !== undefined) return bonInput(el, false);
  if (el.id === 'pq') { ui.pq = el.value; $('#plist').innerHTML = pantryListHtml(); }
  else if (el.id === 'rq') { ui.rq = el.value; $('#rlist').innerHTML = recipeListHtml(); }
  else if (el.id === 'prodq') { ui.prodq = el.value; $('#prodlistview').innerHTML = productListHtml(); }
  else if (el.id === 'pickq') { ui.pickq = el.value; $('#picklist').innerHTML = pickListHtml(el.dataset.date); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.b !== undefined) return bonInput(el, true);
  if (el.dataset.file) {
    const file = el.files && el.files[0]; const kind = el.dataset.file; el.value = '';
    if (!file) return;
    if (kind === 'bon') handleBonFile(file, false);
    else if (kind === 'bon-append') handleBonFile(file, true);
    else if (kind === 'restore') restoreBackup(file);
  }
});
function bonInput(el, isChange) {
  const b = ui.bon; if (!b) return;
  const f = el.dataset.b;
  if (el.dataset.i === undefined) { b[f] = el.value; if (f === 'total') $('#bonsum').innerHTML = bonSumHtml(); return; }
  const l = b.lines[+el.dataset.i]; if (!l) return;
  if (f === 'on') { l.on = el.checked; el.closest('.bonline').classList.toggle('off', !l.on); }
  else l[f] = el.value;
  if (f === 'name' && isChange) {
    // Lagerort neu raten, wenn der Name geändert wurde
    const prod = findProduct(l.name);
    l.loc = storageFor(l.name, prod).loc;
    const sel = el.closest('.bonline').querySelector('select[data-b=loc]'); if (sel) sel.value = l.loc;
  }
  if (f === 'price' || f === 'on') {
    // Summe aktualisieren, ohne das Eingabefeld für "Summe laut Bon" neu zu bauen, falls es gerade bearbeitet wird
    const sum = $('#bonsum'); if (sum && !sum.contains(document.activeElement)) sum.innerHTML = bonSumHtml();
  }
}
async function restoreBackup(file) {
  try {
    const j = JSON.parse(await file.text());
    if (!j || j.app !== 'mealplanner' || !j.data) throw new Error('Keine mealplanner-Sicherung');
    if (!confirm(`Sicherung vom ${j.date} einspielen? Die aktuellen Daten werden ersetzt.`)) return;
    Store.replaceAll(j.data);
    toast('Sicherung eingespielt'); render();
  } catch (e) { toast('Fehler: ' + e.message); }
}

// ---------- Start ----------
function ensureDefaults() {
  if (!Store.ready) return;
  if (!Store.all('lists').length) {
    Store.put('lists', { name: 'Einkauf', shop: '', order: 0 });
    Store.put('lists', { name: 'Drogerie', shop: 'dm', order: 1 });
  }
  if (!Store.get('settings', 'main')) Store.put('settings', { id: 'main', basics: BASICS_DEFAULT, budget: 0 });
}
function onStoreReady() { ensureDefaults(); scheduleRender(); }

function start() {
  Store.init();
  Store.onChange(scheduleRender);
  ensureDefaults();
  $('#morebtn').innerHTML = icon('mehr');
  $('#morebtn').onclick = () => go('mehr');
  $('#back').onclick = () => { ui.more = ''; render(); };
  render();
  const code = new URLSearchParams(location.search).get('haushalt');
  if (code) {
    history.replaceState(null, '', location.pathname);
    if (!Store.syncAvailable()) toast('Sync ist in dieser App noch nicht eingerichtet');
    else if (code.toUpperCase() !== Store.household) openModal(`<h2>Gemeinsamer Haushalt</h2>
      <p>Mit dem Haushalt <b>${esc(code)}</b> verbinden? Danach seht ihr auf beiden Handys dieselben Listen, denselben Vorrat und denselben Wochenplan.</p>
      <p class="hint">Die Daten, die bisher nur auf diesem Gerät waren, werden dabei ersetzt.</p>
      <button class="primary wide" data-a="hh-join-url" data-id="${esc(code)}">Verbinden</button>
      <button class="ghost wide" data-a="close">Abbrechen</button>`);
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
}
start();
