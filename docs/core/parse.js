// parse.js: turn a free-text staff message into a structured intent.
// Rules only (no model). Languages: en, es, fr, pt, de, it.
// Output: { kind, room, category, priority, language, status, title, text, confidence }
//   kind: 'maintenance' | 'housekeeping' | 'request' | 'status' | 'unknown'
//   status (only for kind 'status'): 'clean' | 'dirty' | 'inspected' | 'dnd' | 'fixed'

export const LANGUAGES = ['en', 'es', 'fr', 'pt', 'de', 'it'];

export const CATEGORY_LABELS = {
  hvac: 'Air conditioning / heating',
  hot_water: 'Hot water',
  plumbing: 'Plumbing',
  electrical: 'Lights / power',
  tv_wifi: 'TV / Wi-Fi',
  lock: 'Door / lock',
  appliance: 'Appliance',
  furniture: 'Furniture / fixtures',
  pest: 'Pests',
  linen: 'Towels / linen',
  amenities: 'Amenities',
  cleaning: 'Cleaning',
  guest_request: 'Guest request',
  room_status: 'Room status',
  other: 'Other',
};

export const MAINTENANCE_CATEGORIES = new Set([
  'hvac', 'hot_water', 'plumbing', 'electrical', 'tv_wifi', 'lock', 'appliance', 'furniture', 'pest',
]);

// All phrases are written lower-case WITHOUT accents (input is normalised the same way).
const CATEGORY_RULES = [
  ['hot_water', ['hot water', 'agua caliente', 'eau chaude', 'agua quente', 'warmwasser', 'warmes wasser', 'kein warmes', 'acqua calda']],
  ['hvac', ['ac', 'a c', 'air con', 'aircon', 'air conditioning', 'air conditioner', 'heating', 'heater', 'radiator', 'aire acondicionado', 'aire', 'calefaccion', 'climatisation', 'clim', 'climatiseur', 'chauffage', 'radiateur', 'ar condicionado', 'aquecimento', 'aquecedor', 'klimaanlage', 'klima', 'heizung', 'aria condizionata', 'condizionatore', 'riscaldamento', 'termosifone']],
  ['pest', ['bug', 'bugs', 'bed bug', 'bed bugs', 'bedbugs', 'cockroach', 'cockroaches', 'roach', 'mouse', 'mice', 'ants', 'chinche', 'chinches', 'cucaracha', 'cucarachas', 'raton', 'hormigas', 'punaise', 'punaises', 'cafard', 'cafards', 'souris', 'fourmis', 'percevejo', 'percevejos', 'barata', 'baratas', 'rato', 'formigas', 'wanze', 'wanzen', 'kakerlake', 'kakerlaken', 'maus', 'ameisen', 'cimice', 'cimici', 'scarafaggio', 'scarafaggi', 'topo', 'formiche']],
  ['plumbing', ['leak', 'leaking', 'leaks', 'toilet', 'sink', 'drain', 'clogged', 'blocked', 'shower', 'tap', 'faucet', 'flood', 'flooding', 'water', 'fuga', 'inodoro', 'vater', 'lavabo', 'atascado', 'atascada', 'ducha', 'grifo', 'agua', 'inundacion', 'fuite', 'toilettes', 'wc', 'evier', 'bouche', 'douche', 'robinet', 'eau', 'inondation', 'vazamento', 'vaso sanitario', 'pia', 'entupido', 'entupida', 'chuveiro', 'torneira', 'inundacao', 'leck', 'undicht', 'toilette', 'waschbecken', 'verstopft', 'dusche', 'wasserhahn', 'wasser', 'perdita', 'perde', 'gabinetto', 'lavandino', 'intasato', 'doccia', 'rubinetto', 'acqua', 'allagamento']],
  ['electrical', ['smoke alarm', 'smoke detector', 'alarm', 'beeping', 'light', 'lights', 'bulb', 'lamp', 'power', 'socket', 'outlet', 'fuse', 'electricity', 'luz', 'luces', 'bombilla', 'enchufe', 'lampara', 'electricidad', 'lumiere', 'ampoule', 'prise', 'lampe', 'electricite', 'courant', 'lampada', 'tomada', 'energia', 'licht', 'birne', 'gluhbirne', 'steckdose', 'strom', 'luce', 'luci', 'lampadina', 'presa', 'corrente']],
  ['tv_wifi', ['tv', 'television', 'wifi', 'wi fi', 'internet', 'remote', 'mando', 'tele', 'telecommande', 'televisao', 'controle remoto', 'fernseher', 'fernbedienung', 'televisore', 'telecomando']],
  ['lock', ['lock', 'latch', 'gate', 'cerrojo', 'portillon', 'loquet', 'portail', 'trinco', 'portao', 'riegel', 'tor', 'chiavistello', 'cancello', 'key card', 'keycard', 'door', 'locked out', 'cerradura', 'llave', 'tarjeta', 'puerta', 'serrure', 'cle', 'badge', 'porte', 'fechadura', 'chave', 'cartao', 'schloss', 'schlussel', 'schlusselkarte', 'tur', 'serratura', 'chiave', 'tessera', 'porta']],
  ['appliance', ['dishwasher', 'washing machine', 'washer', 'dryer', 'tumble dryer', 'ice machine', 'lavavajillas', 'lavadora', 'secadora', 'lave vaisselle', 'lave linge', 'seche linge', 'maquina de lavar', 'lava louca', 'spulmaschine', 'waschmaschine', 'trockner', 'lavastoviglie', 'lavatrice', 'asciugatrice', 'fridge', 'minibar', 'mini bar', 'kettle', 'hair dryer', 'hairdryer', 'safe', 'nevera', 'frigo', 'secador', 'hervidor', 'caja fuerte', 'refrigerateur', 'seche cheveux', 'bouilloire', 'coffre', 'geladeira', 'frigobar', 'chaleira', 'cofre', 'kuhlschrank', 'fohn', 'wasserkocher', 'tresor', 'frigorifero', 'asciugacapelli', 'bollitore', 'cassaforte']],
  ['furniture', ['towel rail', 'towel bar', 'towel rack', 'shelf', 'handle', 'hinge', 'loose', 'wobbly', 'toallero', 'estante', 'suelto', 'suelta', 'porte serviette', 'etagere', 'poignee', 'toalheiro', 'prateleira', 'solto', 'solta', 'handtuchhalter', 'regal', 'griff', 'locker', 'portasciugamani', 'mensola', 'maniglia', 'allentato', 'bed', 'chair', 'table', 'window', 'curtain', 'curtains', 'blind', 'blinds', 'wardrobe', 'cama', 'silla', 'mesa', 'ventana', 'cortina', 'cortinas', 'armario', 'lit', 'chaise', 'fenetre', 'rideau', 'rideaux', 'cadeira', 'janela', 'bett', 'stuhl', 'tisch', 'fenster', 'vorhang', 'schrank', 'letto', 'sedia', 'tavolo', 'finestra', 'tenda', 'armadio']],
  ['linen', ['towel', 'towels', 'sheets', 'linen', 'pillow', 'pillows', 'blanket', 'blankets', 'toalla', 'toallas', 'sabanas', 'almohada', 'almohadas', 'manta', 'mantas', 'serviette', 'serviettes', 'draps', 'oreiller', 'oreillers', 'couverture', 'toalha', 'toalhas', 'lencois', 'travesseiro', 'travesseiros', 'cobertor', 'handtuch', 'handtucher', 'bettwasche', 'kissen', 'decke', 'asciugamano', 'asciugamani', 'lenzuola', 'cuscino', 'cuscini', 'coperta']],
  ['amenities', ['soap', 'shampoo', 'toilet paper', 'coffee', 'tea', 'water bottles', 'jabon', 'champu', 'papel higienico', 'cafe', 'savon', 'papier toilette', 'sabonete', 'xampu', 'seife', 'toilettenpapier', 'kaffee', 'sapone', 'carta igienica', 'caffe']],
  ['cleaning', ['dirty', 'mess', 'sticky', 'mop', 'mopping', 'needs cleaning', 'spill', 'stain', 'vomit', 'trash', 'rubbish', 'sucio', 'sucia', 'limpiar', 'limpieza', 'mancha', 'basura', 'sale', 'nettoyer', 'nettoyage', 'menage', 'tache', 'poubelle', 'sujo', 'suja', 'limpar', 'mancha', 'lixo', 'schmutzig', 'dreckig', 'reinigen', 'putzen', 'fleck', 'mull', 'sporco', 'sporca', 'pulire', 'pulizia', 'macchia', 'spazzatura']],
];

const FAULT_WORDS = ['broken', 'not working', 'doesnt work', 'doesn t work', 'does not work', 'wont', 'won t', 'out', 'fault', 'faulty', 'issue', 'problem', 'no', 'leak', 'leaking', 'stuck', 'noisy', 'dead', 'roto', 'rota', 'no funciona', 'averiado', 'averiada', 'sin', 'no hay', 'casse', 'cassee', 'panne', 'en panne', 'ne marche pas', 'ne fonctionne pas', 'pas de', 'plus de', 'quebrado', 'quebrada', 'nao funciona', 'sem', 'avariado', 'estragado', 'kaputt', 'defekt', 'funktioniert nicht', 'geht nicht', 'kein', 'keine', 'rotto', 'rotta', 'non funziona', 'guasto', 'guasta', 'senza', 'niente'];

const REQUEST_WORDS = ['guest wants', 'guest asks', 'guest asked', 'guest needs', 'guest would like', 'guest requests', 'extra', 'more', 'crib', 'cot', 'baby bed', 'late checkout', 'late check out', 'iron', 'huesped pide', 'cliente pide', 'huesped quiere', 'cliente quiere', 'mas', 'cuna', 'plancha', 'client demande', 'client veut', 'le client', 'supplementaire', 'lit bebe', 'fer a repasser', 'hospede pede', 'hospede quer', 'mais', 'berco', 'ferro de passar', 'gast mochte', 'gast will', 'gast braucht', 'zusatzlich', 'noch', 'babybett', 'bugeleisen', 'ospite chiede', 'ospite vuole', 'cliente chiede', 'altri', 'altre', 'culla', 'ferro da stiro'];

const ASK_WORDS = ['please', 'pls', 'plz', 'need', 'needs', 'needed', 'can you', 'could you', 'por favor', 'necesita', 'necesitan', 'hace falta', 's il vous plait', 'svp', 'stp', 'besoin', 'il faut', 'precisa', 'precisam', 'bitte', 'braucht', 'per favore', 'serve', 'servono', 'bisogno'];

const STATUS_RULES = [
  ['fixed', ['fixed', 'repaired', 'sorted', 'resolved', 'working again', 'works now', 'arreglado', 'arreglada', 'reparado', 'reparada', 'solucionado', 'repare', 'reparee', 'regle', 'consertado', 'consertada', 'resolvido', 'repariert', 'behoben', 'geht wieder', 'riparato', 'riparata', 'sistemato', 'sistemata', 'risolto']],
  ['inspected', ['inspected', 'checked ok', 'inspection ok', 'revisada', 'inspeccionada', 'inspectee', 'verifiee', 'controlee', 'inspecionado', 'inspecionada', 'vistoriado', 'inspiziert', 'gepruft', 'kontrolliert', 'controllata', 'ispezionata', 'verificata']],
  ['dnd', ['dnd', 'do not disturb', 'no molestar', 'ne pas deranger', 'nao perturbe', 'nao perturbar', 'bitte nicht storen', 'nicht storen', 'non disturbare']],
  ['dirty', ['checked out', 'check out', 'checkout', 'vacated', 'left', 'guest left', 'salida', 'salio', 'se fue', 'libre sucia', 'parti', 'partis', 'depart', 'liberee', 'saiu', 'check out feito', 'abgereist', 'ausgecheckt', 'partito', 'partiti', 'liberata']],
  ['clean', ['clean done', 'cleaned', 'cleaning done', 'done', 'ready', 'finished', 'all clean', 'lista', 'listo', 'limpia', 'limpio', 'terminada', 'terminado', 'hecha', 'hecho', 'prete', 'propre', 'faite', 'fini', 'finie', 'terminee', 'pronto', 'pronta', 'limpo', 'limpa', 'feito', 'feita', 'arrumado', 'arrumada', 'fertig', 'sauber', 'erledigt', 'gereinigt', 'pulita', 'pulito', 'fatta', 'finita', 'sistemata camera']],
];

const URGENT_WORDS = ['flood', 'flooding', 'fire', 'smoke', 'gas', 'sparks', 'sparking', 'emergency', 'urgent', 'asap', 'safety', 'unsafe', 'danger', 'dangerous', 'peligro', 'peligroso', 'dangereux', 'perigo', 'perigoso', 'gefahr', 'gefahrlich', 'pericolo', 'pericoloso', 'locked out', 'no power', 'burst', 'inundacion', 'inundado', 'inundada', 'fuego', 'humo', 'urgente', 'emergencia', 'chispas', 'inondation', 'inonde', 'inondee', 'feu', 'fumee', 'urgence', 'etincelles', 'inundacao', 'incendio', 'fumaca', 'faiscas', 'uberschwemmung', 'feuer', 'rauch', 'dringend', 'notfall', 'sofort', 'funken', 'allagamento', 'allagato', 'allagata', 'fuoco', 'fumo', 'subito', 'scintille', 'emergenza'];
const HIGH_WORDS = ['guest in room', 'guest waiting', 'complaint', 'complaining', 'angry', 'leak', 'leaking', 'cliente esperando', 'huesped esperando', 'queja', 'client attend', 'plainte', 'hospede esperando', 'reclamacao', 'gast wartet', 'beschwerde', 'ospite aspetta', 'reclamo', 'fuga', 'fuite', 'vazamento', 'leck', 'perdita'];
const LOW_WORDS = ['no rush', 'when you can', 'whenever', 'sin prisa', 'cuando puedas', 'pas presse', 'quand tu peux', 'sem pressa', 'quando puder', 'keine eile', 'wenn du zeit hast', 'senza fretta', 'quando puoi'];

// Language evidence: distinctive words per language (normalised).
const LANG_WORDS = {
  en: ['room', 'rm', 'the', 'is', 'broken', 'not', 'working', 'clean', 'done', 'ready', 'guest', 'please', 'towels', 'hot', 'water', 'no', 'leak', 'needs', 'fixed', 'wants', 'extra', 'and', 'in', 'dirty', 'light', 'door', 'toilet', 'checked', 'out'],
  es: ['habitacion', 'hab', 'cuarto', 'sin', 'agua', 'caliente', 'roto', 'rota', 'limpia', 'limpio', 'lista', 'listo', 'por', 'favor', 'funciona', 'toallas', 'huesped', 'el', 'la', 'de', 'hay', 'no', 'esta', 'puerta', 'luz', 'arreglado', 'necesita', 'mas', 'sucia'],
  fr: ['chambre', 'prete', 'propre', 'pas', 'de', 'eau', 'chaude', 'casse', 'cassee', 'panne', 'serviettes', 'le', 'la', 'est', 'client', 'fuite', 'marche', 'plus', 'faite', 'svp', 'dans', 'porte', 'lumiere', 'repare', 'il', 'y', 'a'],
  pt: ['quarto', 'sem', 'agua', 'quente', 'pronto', 'pronta', 'quebrado', 'quebrada', 'toalhas', 'nao', 'funciona', 'esta', 'hospede', 'limpo', 'limpa', 'do', 'da', 'porta', 'chuveiro', 'vazamento', 'consertado', 'mais', 'precisa', 'arrumado', 'feito'],
  de: ['zimmer', 'kein', 'keine', 'warmwasser', 'warmes', 'wasser', 'kaputt', 'fertig', 'sauber', 'handtucher', 'nicht', 'ist', 'gast', 'bitte', 'funktioniert', 'der', 'die', 'das', 'im', 'tur', 'licht', 'defekt', 'repariert', 'heizung', 'geht', 'mehr', 'braucht'],
  it: ['camera', 'stanza', 'senza', 'acqua', 'calda', 'rotto', 'rotta', 'pronta', 'pulita', 'pulito', 'asciugamani', 'non', 'funziona', 'ospite', 'il', 'la', 'e', 'della', 'porta', 'luce', 'riparato', 'perdita', 'guasto', 'per', 'favore', 'altri', 'nella'],
};

const ROOM_WORDS = ['room', 'rooms', 'rm', 'habitacion', 'hab', 'cuarto', 'chambre', 'ch', 'chb', 'quarto', 'qto', 'apto', 'zimmer', 'zi', 'zimmernummer', 'camera', 'stanza', 'suite', 'unit', 'no', 'nr', 'n', 'numero', 'num'];
const NOT_ROOM_AFTER = /^\s*(min|mins|minute|minutes|minutos|minuti|minuten|h|hr|hrs|hour|hours|horas|heures|stunden|ore|am|pm|x|deg|degrees|grados|degres|grad|gradi|c|f|percent|pct|euros?|dollars?|eur|usd|cad|ppl|people|personas|personnes|pessoas|personen|persone|pax|towels?|toallas|serviettes|toalhas|handtucher|asciugamani|pillows?|almohadas|oreillers|travesseiros|kissen|cuscini)\b/;

export function normalise(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/a\/c/g, 'ac')
    .replace(/\b(\d{1,2})[:h](\d{2})\b/g, ' ') // times like 14:05 or 9h30
    .replace(/[''`]/g, ' ')
    .replace(/[^a-z0-9#]+/g, ' ')
    .replace(/#/g, ' # ')
    .replace(/\s+/g, ' ')
    .trim();
}

function has(norm, phrase) {
  return (' ' + norm + ' ').includes(' ' + phrase + ' ');
}
function hits(norm, list) {
  return list.filter((p) => has(norm, p));
}

export function extractRoom(text) {
  const norm = normalise(text);
  const roomWord = new RegExp('(?:^| )(?:' + ROOM_WORDS.join('|') + ')(?: #)? (\\d{1,4}[a-z]?)(?= |$)');
  const m = norm.match(roomWord);
  if (m) return m[1].toUpperCase();
  const hash = norm.match(/(?:^| )# (\d{1,4}[a-z]?)(?= |$)/);
  if (hash) return hash[1].toUpperCase();
  const re = /(?:^| )(\d{1,4})(?= |$)/g;
  let n;
  while ((n = re.exec(norm))) {
    const after = norm.slice(n.index + n[0].length);
    if (!NOT_ROOM_AFTER.test(after)) return n[1];
  }
  return null;
}

export function detectLanguage(text) {
  const raw = String(text || '').toLowerCase();
  const norm = normalise(text);
  const tokens = new Set(norm.split(' '));
  const score = {};
  for (const lang of LANGUAGES) {
    score[lang] = LANG_WORDS[lang].reduce((s, w) => s + (tokens.has(w) ? 1 : 0), 0);
  }
  // Distinctive characters.
  if (/[ñ¿¡]/.test(raw)) score.es += 2;
  if (/[ãõç]/.test(raw)) score.pt += /ç/.test(raw) && /[êèàâ]/.test(raw) ? 0 : 2;
  if (/[äöüß]/.test(raw)) score.de += 2;
  if (/[êèâîûœ]|ç[aou]?/.test(raw) && !/[ãõ]/.test(raw)) score.fr += 1;
  if (/\b\w+[àèìòù]\b/.test(raw)) score.it += 1;
  let best = 'en';
  for (const lang of LANGUAGES) if (score[lang] > score[best]) best = lang;
  return best;
}

function categorise(norm) {
  for (const [cat, words] of CATEGORY_RULES) {
    if (hits(norm, words).length) return cat;
  }
  return null;
}

export function parseMessage(text, opts = {}) {
  const norm = normalise(text);
  const language = detectLanguage(text);
  const room = extractRoom(text);
  const category = categorise(norm);
  const faults = hits(norm, FAULT_WORDS);
  const asks = hits(norm, ASK_WORDS);
  const requestHits = hits(norm, REQUEST_WORDS);

  let kind = 'unknown';
  let status = null;
  let confidence = 0.4;

  // 1. Status reports ("room 14 clean done", "chambre 8 prete", "305 fixed").
  for (const [st, words] of STATUS_RULES) {
    const h = hits(norm, words);
    if (!h.length) continue;
    // "clean" alone only counts as a status report when nobody is asking for something.
    if (st === 'clean' && (asks.length || requestHits.length)) continue;
    if (st === 'dirty' && (requestHits.length || (h.every((w) => w === 'left') && category))) continue;
    kind = 'status';
    // "AC done room 12" is a fix report, not a clean room.
    status = st === 'clean' && category && MAINTENANCE_CATEGORIES.has(category) ? 'fixed' : st;
    confidence = 0.85;
    break;
  }
  if (kind === 'unknown' && has(norm, 'clean') && !asks.length && !requestHits.length && !faults.length && room) {
    kind = 'status'; status = 'clean'; confidence = 0.7;
  }

  // 2. Guest requests ("guest in 12 wants extra towels", "cuna hab 4").
  if (kind === 'unknown' && requestHits.length && !(category && MAINTENANCE_CATEGORIES.has(category) && faults.length)) {
    kind = 'request';
    confidence = 0.75;
  }
  // 3. Maintenance faults.
  if (kind === 'unknown' && category && MAINTENANCE_CATEGORIES.has(category)) {
    kind = 'maintenance';
    confidence = faults.length ? 0.9 : 0.65;
  }
  // 4. Housekeeping needs.
  if (kind === 'unknown' && (category === 'linen' || category === 'amenities' || category === 'cleaning' || has(norm, 'clean'))) {
    kind = 'housekeeping';
    confidence = 0.75;
  }
  if (kind === 'unknown' && faults.length && room) {
    kind = 'maintenance';
    confidence = 0.45;
  }

  let cat = category;
  if (kind === 'status') cat = status === 'fixed' ? (category || 'other') : 'room_status';
  if (kind === 'request' && (!cat || cat === 'cleaning')) cat = 'guest_request';
  if (kind === 'housekeeping' && !cat) cat = 'cleaning';
  if (kind === 'maintenance' && !cat) cat = 'other';
  if (kind === 'unknown') cat = cat || 'other';

  let priority = 'normal';
  const urgencyText = norm.replace(/smoke (alarm|detector)/g, 'alarm');
  if (hits(urgencyText, URGENT_WORDS).length) priority = 'urgent';
  else if (hits(norm, HIGH_WORDS).length) priority = 'high';
  else if (hits(norm, LOW_WORDS).length) priority = 'low';
  else if (kind === 'maintenance' && ['hvac', 'hot_water', 'lock', 'pest'].includes(cat)) priority = 'high';
  if (kind === 'status') priority = 'low';
  if (room == null) confidence = Math.min(confidence, 0.5);

  return {
    kind,
    room,
    category: cat,
    priority,
    language,
    status,
    title: makeTitle(kind, cat, status, room),
    text: String(text || '').trim(),
    confidence,
  };
}

export function makeTitle(kind, category, status, room) {
  const where = room ? 'Room ' + room : 'No room given';
  if (kind === 'status') {
    const s = { clean: 'cleaned', dirty: 'guest checked out, needs cleaning', inspected: 'inspected', dnd: 'do not disturb', fixed: 'reported fixed' }[status];
    return where + ' ' + s;
  }
  const label = CATEGORY_LABELS[category] || 'Other';
  if (kind === 'maintenance') return label + ' fault, ' + where.toLowerCase().replace('room', 'room');
  if (kind === 'request') return (category === 'guest_request' ? 'Guest request' : label) + ', ' + where.toLowerCase();
  if (kind === 'housekeeping') return label + ', ' + where.toLowerCase();
  return 'Message to check, ' + where.toLowerCase();
}
