// Grunddaten: Gänge im Laden, Lagerorte, Läden, Schlagwörter zum Einsortieren.

const SHOPS = ['Aldi', 'Lidl', 'Rewe', 'Edeka', 'dm', 'Rossmann', 'Kaufland', 'Netto', 'Penny', 'Sonstige'];

const LOCS = [
  { k: 'kuehl', n: 'Kühlschrank' },
  { k: 'schrank', n: 'Vorratsschrank' },
  { k: 'tk', n: 'Gefrierschrank' },
  { k: 'keller', n: 'Keller' },
  { k: 'haushalt', n: 'Drogerie & Haushalt' },
];
const LOC_NAME = Object.fromEntries(LOCS.map(l => [l.k, l.n]));

// Reihenfolge = Weg durch den Laden
const AISLES = [
  'Obst & Gemüse', 'Brot & Backwaren', 'Kühlregal', 'Fisch', 'Tiefkühl',
  'Nudeln, Reis & Konserven', 'Backen & Gewürze', 'Frühstück', 'Süßes & Snacks',
  'Getränke', 'Drogerie', 'Haushalt', 'Sonstiges',
];

// Standard-Lagerort und Haltbarkeit (Tage, 0 = kein Datum) je Gang
const AISLE_DEF = {
  'Obst & Gemüse': { loc: 'kuehl', days: 7 },
  'Brot & Backwaren': { loc: 'schrank', days: 4 },
  'Kühlregal': { loc: 'kuehl', days: 10 },
  'Fisch': { loc: 'kuehl', days: 2 },
  'Tiefkühl': { loc: 'tk', days: 90 },
  'Nudeln, Reis & Konserven': { loc: 'schrank', days: 365 },
  'Backen & Gewürze': { loc: 'schrank', days: 365 },
  'Frühstück': { loc: 'schrank', days: 180 },
  'Süßes & Snacks': { loc: 'schrank', days: 120 },
  'Getränke': { loc: 'keller', days: 180 },
  'Drogerie': { loc: 'haushalt', days: 0 },
  'Haushalt': { loc: 'haushalt', days: 0 },
  'Sonstiges': { loc: 'schrank', days: 30 },
};

const AISLE_WORDS = {
  'Obst & Gemüse': 'apfel äpfel banane birne orange mandarine clementine zitrone limette traube weintrauben beere erdbeere himbeere heidelbeere blaubeere kiwi mango ananas avocado tomate cherrytomate rispentomate gurke salatgurke paprika zucchini aubergine brokkoli blumenkohl kohlrabi rosenkohl weißkohl rotkohl wirsing spinat blattspinat salat rucola feldsalat eisberg kopfsalat möhre karotte kartoffel süßkartoffel zwiebel frühlingszwiebel lauch porree knoblauch ingwer sellerie staudensellerie fenchel kürbis hokkaido champignon pilz radieschen rote bete spargel grüne bohnen petersilie basilikum schnittlauch dill koriander minze kräuter mangold pak choi',
  'Brot & Backwaren': 'brot brötchen toast baguette vollkornbrot laugen brezel croissant wrap tortilla knäckebrot fladenbrot ciabatta',
  'Kühlregal': 'milch vollmilch fettarme milch joghurt quark magerquark skyr käse gouda emmentaler bergkäse parmesan reibekäse mozzarella feta hirtenkäse halloumi ricotta frischkäse hüttenkäse butter margarine sahne schlagsahne schmand saure sahne crème fraîche creme fraiche ei eier tofu hummus pesto gnocchi schupfnudeln spätzle buttermilch kefir pudding',
  'Fisch': 'lachs lachsfilet räucherlachs fisch seelachs kabeljau forelle garnele garnelen scampi hering matjes makrele dorade',
  'Tiefkühl': 'tk tiefkühl tiefkuehl erbsen fischstäbchen pizza speiseeis rahmspinat beerenmischung',
  'Nudeln, Reis & Konserven': 'nudel spaghetti penne fusilli tagliatelle lasagne makkaroni vollkornnudel reis basmati risotto linse rote linsen kichererbse kidneybohne weiße bohnen bohnen couscous bulgur quinoa polenta hirse passata passierte tomaten stückige tomaten tomatenmark dose konserve mais thunfisch kokosmilch brühe gemüsebrühe oliven sauerkraut gewürzgurke',
  'Backen & Gewürze': 'mehl vollkornmehl zucker hefe backpulver salz pfeffer gewürz paprikapulver curry currypulver kreuzkümmel kurkuma zimt muskat oregano thymian öl olivenöl rapsöl sonnenblumenöl essig balsamico senf ketchup mayonnaise honig sojasauce vanille speisestärke sesam leinöl',
  'Frühstück': 'müsli haferflocken cornflakes marmelade konfitüre erdnussbutter aufstrich nussnougatcreme',
  'Süßes & Snacks': 'schokolade schoko keks kekse chips nüsse walnüsse mandeln haselnüsse cashew erdnüsse gummibärchen fruchtgummi bonbon kuchen riegel salzstangen cracker rosinen trockenobst',
  'Getränke': 'wasser mineralwasser sprudel saft apfelsaft orangensaft schorle cola limonade limo bier wein sekt kaffee tee kräutertee kakao',
  'Drogerie': 'shampoo duschgel spülung zahnpasta zahncreme zahnbürste zahnseide deo creme bodylotion seife rasier watte wattepads taschentücher toilettenpapier klopapier binden tampons pflaster sonnencreme haarspray handcreme',
  'Haushalt': 'spülmittel spülmaschinentabs tabs waschmittel weichspüler reiniger allzweckreiniger müllbeutel alufolie frischhaltefolie backpapier küchenrolle schwamm batterie batterien kerze glühbirne gefrierbeutel',
};

// Ausnahmen beim Lagerort und Haltbarkeit
const GUESS_OVERRIDE = {
  'kartoffel': { loc: 'keller', days: 30 }, 'süßkartoffel': { loc: 'schrank', days: 21 },
  'zwiebel': { loc: 'schrank', days: 30 }, 'knoblauch': { loc: 'schrank', days: 30 },
  'banane': { loc: 'schrank', days: 5 }, 'apfel': { loc: 'schrank', days: 14 }, 'äpfel': { loc: 'schrank', days: 14 },
  'kürbis': { loc: 'schrank', days: 30 }, 'hokkaido': { loc: 'schrank', days: 30 }, 'ingwer': { loc: 'kuehl', days: 21 },
  'eier': { loc: 'kuehl', days: 21 }, 'butter': { loc: 'kuehl', days: 30 }, 'käse': { loc: 'kuehl', days: 21 },
  'parmesan': { loc: 'kuehl', days: 60 }, 'joghurt': { loc: 'kuehl', days: 14 }, 'h-milch': { loc: 'schrank', days: 90 },
  'milch': { loc: 'kuehl', days: 7 }, 'tofu': { loc: 'kuehl', days: 14 }, 'räucherlachs': { loc: 'kuehl', days: 10 },
  'brot': { loc: 'schrank', days: 5 }, 'toast': { loc: 'schrank', days: 7 }, 'knäckebrot': { loc: 'schrank', days: 120 },
  'wrap': { loc: 'schrank', days: 30 }, 'tortilla': { loc: 'schrank', days: 30 },
};

// Gelten beim Kochen als immer vorhanden (in den Einstellungen änderbar)
const BASICS_DEFAULT = ['Salz', 'Pfeffer', 'Öl', 'Olivenöl', 'Rapsöl', 'Zucker', 'Wasser', 'Essig', 'Muskat', 'Oregano', 'Paprikapulver', 'Currypulver', 'Curry', 'Zimt'];

// ---------- Textvergleich ----------
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[éèê]/g, 'e').replace(/[àâ]/g, 'a')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Passt ein Schlüssel (z. B. "tomate" oder "möhre|karotte") zu einem Namen?
// "Cherrytomaten" passt zu "tomate", "Tomatenmark" nicht.
function keyMatches(key, text) {
  const t = ' ' + norm(text) + ' ';
  const words = t.trim().split(' ');
  for (const altRaw of String(key).split('|')) {
    const [base, ...excl] = altRaw.split('!');
    const a = norm(base);
    if (!a) continue;
    if (excl.some(x => t.includes(norm(x)))) continue;
    if (a.includes(' ')) { if (t.includes(' ' + a)) return true; continue; }
    for (const w of words) {
      const i = w.indexOf(a);
      if (i < 0) continue;
      if (a.length <= 3 && i > 0) continue;
      if (w.length - (i + a.length) <= 2) return true;
    }
  }
  return false;
}

let _aisleIndex = null;
function aisleIndex() {
  if (_aisleIndex) return _aisleIndex;
  const list = [];
  for (const [aisle, words] of Object.entries(AISLE_WORDS)) {
    // mehrteilige Begriffe: "rote bete", "saure sahne" … mit ~ verbunden schreiben wäre umständlich,
    // daher feste Liste bekannter Zweiwort-Begriffe
    const multi = ['rote bete', 'grüne bohnen', 'saure sahne', 'crème fraîche', 'creme fraiche', 'rote linsen',
      'weiße bohnen', 'passierte tomaten', 'stückige tomaten', 'fettarme milch', 'pak choi'];
    let rest = ' ' + words + ' ';
    for (const m of multi) if (rest.includes(' ' + m + ' ')) { list.push([norm(m), aisle]); rest = rest.replace(' ' + m + ' ', ' '); }
    for (const w of rest.trim().split(/\s+/)) if (w) list.push([norm(w), aisle]);
  }
  list.sort((x, y) => y[0].length - x[0].length);
  _aisleIndex = list;
  return list;
}

function wordHit(kw, t, words) {
  if (kw.length <= 3) return words.some(w => w === kw || (w.startsWith(kw) && w.length <= kw.length + 2));
  return t.includes(kw);
}

function guessAisle(name) {
  const t = norm(name), words = t.split(' ');
  for (const [kw, aisle] of aisleIndex()) if (wordHit(kw, t, words)) return aisle;
  return 'Sonstiges';
}

// Lagerort + Haltbarkeit für einen Namen raten
function guessStorage(name, aisle) {
  const t = norm(name), words = t.split(' ');
  const keys = Object.keys(GUESS_OVERRIDE).sort((a, b) => b.length - a.length);
  for (const k of keys) if (wordHit(norm(k), t, words)) return { ...GUESS_OVERRIDE[k] };
  return { ...AISLE_DEF[aisle || guessAisle(name)] };
}

// Strenger Vergleich für Produktnamen: "Milch" passt zu "Bio Vollmilch", aber nicht zu "Kokosmilch";
// "Gurke" zu "Salatgurke", "Kartoffeln" nicht zu "Süßkartoffeln".
const QUALIFIERS = ['bio', 'voll', 'frisch', 'fettarm', 'h', 'mager', 'halbfett', 'rispen', 'cherry', 'strauch', 'roma', 'cocktail',
  'freiland', 'bodenhaltung', 'land', 'bauern', 'weide', 'alpen', 'jung', 'mini', 'baby', 'speise', 'salat', 'schlangen', 'bund',
  'fein', 'grob', 'natur', 'vollkorn', 'dinkel', 'mittelalt', 'gold', 'jumbo', 'gross', 'klein', 'gelb', 'rot', 'gruen', 'tafel', 'block'];
function strictMatch(key, text) {
  const k = norm(key), t = norm(text);
  if (!k || !t) return false;
  if (k.includes(' ')) return (' ' + t + ' ').includes(' ' + k + ' ');
  for (const w of t.split(' ')) {
    const i = w.indexOf(k);
    if (i < 0 || w.length - (i + k.length) > 2) continue;
    if (i === 0) return true;
    if (QUALIFIERS.includes(w.slice(0, i))) return true;
  }
  return false;
}

// Bedeuten zwei Namen dasselbe? ("Milch" ~ "Bio Vollmilch", "Bananen" ~ "Banane", "Feta" ~ "Feta 200g")
function sameThing(a, b) {
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const stem = s => s.split(' ').length === 1 && s.length >= 5 ? s.replace(/(en|n|e|s)$/, '') : s;
  return strictMatch(stem(na), b) || strictMatch(stem(nb), a);
}
