// Kassenzettel: Foto vorbereiten, Texterkennung (Tesseract.js, kostenlos im Browser)
// und die erkannten Zeilen in Artikel + Preise zerlegen.

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Texterkennung konnte nicht geladen werden (Internet?)'));
    document.head.appendChild(s);
  });
}

// Foto verkleinern/vergrößern, in Graustufen umwandeln und Kontrast erhöhen
async function prepareImage(file) {
  const img = await new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => { res(i); };
    i.onerror = () => rej(new Error('Foto konnte nicht geöffnet werden'));
    i.src = url;
  });
  const targetW = Math.min(1800, Math.max(1200, img.naturalWidth));
  const scale = targetW / img.naturalWidth;
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h), px = d.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
    px[i] = g; hist[g]++;
  }
  // 2 % dunkelste/hellste Pixel als Grenzen für die Kontrastdehnung
  const n = w * h; let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.02) { hi = v; break; } }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / span));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

async function ocrReceipt(file, onProgress) {
  onProgress && onProgress(0, 'Foto wird vorbereitet …');
  const canvas = await prepareImage(file);
  onProgress && onProgress(0.05, 'Texterkennung wird geladen …');
  await loadScript(TESSERACT_URL);
  const worker = await Tesseract.createWorker('deu', 1, {
    logger: m => {
      if (!onProgress) return;
      if (m.status === 'recognizing text') onProgress(0.15 + m.progress * 0.85, 'Text wird gelesen …');
      else if (/load|download/i.test(m.status)) onProgress(0.05 + (m.progress || 0) * 0.1, 'Sprachdaten werden geladen (nur beim ersten Mal) …');
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

// ---------- Bontext auswerten ----------

const SHOP_PATTERNS = [
  ['Aldi', /\baldi\b/i], ['Lidl', /\blidl\b/i], ['Rewe', /\brewe\b/i], ['Edeka', /\bedeka\b|\be\s?center\b/i],
  ['Rossmann', /rossmann/i], ['dm', /\bdm\b|dm-drogerie|drogerie\s*markt/i], ['Kaufland', /kaufland/i],
  ['Netto', /\bnetto\b(?!\s*\d)/i], ['Penny', /\bpenny\b/i],
];

const SKIP = /(^|\s)(summe|zwischensumme|zu\s*zahlen|gesamt|total|mwst|ust|steuer|netto|brutto|bar\b|gegeben|r[uü]ckgeld|zur[uü]ck|ec[-\s]?karte|karte|kartenzahlung|visa|mastercard|girocard|maestro|betrag|payback|punkte|bonus|tse|transaktion|beleg|kasse|filiale|datum|uhrzeit|vielen\s*dank|danke|kundenbeleg|terminal|ihre\s*ersparnis|sie\s*sparen|gesamtersparnis)/i;
const DEPOSIT = /pfand|leergut|einweg|mehrweg/i;
const DISCOUNT = /rabatt|preisvorteil|coupon|aktion|nachlass|preisreduzierung|abzgl|sofortrabatt|treue/i;
const TOTAL = /(summe|zu\s*zahlen|gesamt(betrag)?|total)\b/i;

// "1,99" / "1.99" / "1, 99" / "-0,30" am Zeilenende, danach evtl. Steuerkennzeichen (A, B, 1, 2, *)
const PRICE_END = /(-?\s?\d{1,4})\s?[.,]\s?(\d{2})\s*(?:€|eur)?\s*[*]?\s*(?:[ABCabc12]\b|[ABC]\s?\*)?\s*$/i;
// "2 x 0,99" / "2 Stk x 0,99" / "3 St x 1,29"
const QTY_LINE = /^\s*(\d{1,2})\s*(?:stk\.?|st\.?|stück)?\s*[x×*]\s*(\d{1,4}[.,]\d{2})/i;
// "0,512 kg x 2,99 EUR/kg"
const WEIGHT_LINE = /^\s*\d+[.,]\d{1,3}\s*kg\s*[x×*]/i;

function fixOcrDigits(line) {
  // häufige Verwechslungen in Preisen: O→0, l/I→1, S→5 direkt an Ziffern
  return line.replace(/(\d)[oO](?=\d|\b)/g, '$10').replace(/[oO](\d)/g, '0$1')
    .replace(/(\d)[lI](?=\d)/g, '$11').replace(/(\d)\s?,\s?[oO]{2}\b/g, '$1,00');
}

function cleanName(s) {
  let n = s.replace(/\s{2,}/g, ' ').replace(/[_|~"'`]+/g, ' ')
    .replace(/^\s*\d{4,}\s+/, '')            // Artikelnummer vorne
    .replace(/\s+\d+[.,]\d{2}\s*$/, '')      // übrig gebliebener Stückpreis
    .replace(/[^\p{L}\p{N}%.,&+\-/ ]/gu, ' ')
    .replace(/(^|\s)\d+([.,]\d+)?\s?(g|gr|kg|ml|l|ltr|cl|%|er|st|stk|x\d+)(?=\s|$)/gi, ' ')  // Mengen/Größen
    .replace(/\s{2,}/g, ' ').trim();
  // GROSSBUCHSTABEN in normale Schreibweise
  if (n === n.toUpperCase()) n = n.toLowerCase().replace(/(^|[\s\-/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return n;
}

function toNum(intPart, dec) {
  const neg = /-/.test(intPart);
  const v = parseInt(intPart.replace(/[^\d]/g, ''), 10) + parseInt(dec, 10) / 100;
  return neg ? -v : v;
}

function parseReceipt(text) {
  const rawLines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let shop = '';
  const head = rawLines.slice(0, 12).join(' ');
  for (const [name, re] of SHOP_PATTERNS) if (re.test(head)) { shop = name; break; }
  // "Netto" steht auch in jeder Steuertabelle, daher im ganzen Text nur die anderen Läden suchen
  if (!shop) for (const [name, re] of SHOP_PATTERNS) if (name !== 'Netto' && re.test(text)) { shop = name; break; }
  let date = '';
  const dm = String(text).match(/\b(\d{2})[.\/](\d{2})[.\/](\d{2,4})\b/);
  if (dm) {
    let y = dm[3]; if (y.length === 2) y = '20' + y;
    const iso = `${y}-${dm[2]}-${dm[1]}`;
    if (!isNaN(new Date(iso + 'T12:00'))) date = iso;
  }

  const lines = [];
  let total = null, pendingQty = null, started = false;
  for (let raw of rawLines) {
    const line = fixOcrDigits(raw);
    // Summe gefunden → danach kommen nur noch Zahlungsinfos
    if (TOTAL.test(line) && !/zwischensumme/i.test(line)) {
      const m = line.match(PRICE_END);
      if (m && lines.length) { total = Math.abs(toNum(m[1], m[2])); break; }
      if (lines.length) continue;
    }
    const q = line.match(QTY_LINE);
    if (q) {
      const qty = parseInt(q[1], 10), unit = toNum(q[2].split(/[.,]/)[0], q[2].split(/[.,]/)[1]);
      const prev = lines[lines.length - 1];
      if (prev && prev.qty === 1 && Math.abs(prev.price - qty * unit) < 0.03) prev.qty = qty;
      else pendingQty = { qty, unit };
      // Manche Bons schreiben den Artikel in dieselbe Zeile: "2 x 0,99 Milch 1,98"
      const rest = line.slice(q[0].length);
      const m2 = rest.match(PRICE_END);
      const name2 = m2 ? cleanName(rest.slice(0, m2.index)) : '';
      if (m2 && /\p{L}{3,}/u.test(name2)) {
        lines.push({ raw, name: name2, qty, price: toNum(m2[1], m2[2]) });
        pendingQty = null;
      }
      continue;
    }
    if (WEIGHT_LINE.test(line)) continue;
    const m = line.match(PRICE_END);
    if (!m) continue;
    const before = line.slice(0, m.index);
    if (SKIP.test(before)) continue;
    const price = toNum(m[1], m[2]);
    const name = cleanName(before);
    if (!/\p{L}{2,}/u.test(name)) continue;          // keine Buchstaben → keine Artikelzeile
    if (DEPOSIT.test(name)) continue;                   // Pfand wird nicht als Artikel gezählt
    if (price < 0 || DISCOUNT.test(name)) {             // Rabatt gehört zum vorigen Artikel
      const prev = lines[lines.length - 1];
      if (prev) prev.price = Math.max(0, +(prev.price - Math.abs(price)).toFixed(2));
      continue;
    }
    if (price > 500) continue;                          // unplausibel (z. B. Telefonnummer)
    started = true;
    let qty = 1;
    if (pendingQty && Math.abs(pendingQty.qty * pendingQty.unit - price) < 0.03) qty = pendingQty.qty;
    pendingQty = null;
    lines.push({ raw, name, qty, price: +price.toFixed(2) });
  }
  return { shop, date, total, lines };
}

if (typeof module !== 'undefined') module.exports = { parseReceipt, cleanName };
