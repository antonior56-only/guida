/* GuidaPA – gestione richieste e servizi per guida turistica (Palermo / Cefalù)
   App a pagina singola, dati salvati nel browser (localStorage). Nessun server necessario. */

// ---------- Stato e persistenza ----------
const LS_KEY = 'guidapa_v1';
let db = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY));
    if (raw) return migrate(raw);
  } catch (e) { console.error(e); }
  return structuredClone(DEFAULT_DB);
}
function migrate(d) {
  d.agenzie ??= [];
  d.servizi ??= [];
  d.siti ??= structuredClone(DEFAULT_DB.siti);
  const defById = Object.fromEntries(DEFAULT_DB.siti.map(x => [x.id, x]));
  d.siti.forEach(s => {
    const def = defById[s.id];
    if (def) {
      if (s.coperto === undefined) s.coperto = def.coperto;
      if (s.altCoperto === undefined && def.altCoperto) s.altCoperto = [...def.altCoperto];
      if (s.url === undefined && def.url !== undefined) s.url = def.url;
      if (s.lat === undefined && def.lat !== undefined) s.lat = def.lat;
      if (s.lng === undefined && def.lng !== undefined) s.lng = def.lng;
      if (s.orariFeriali === undefined && def.orariFeriali !== undefined) s.orariFeriali = def.orariFeriali;
      if (s.orariFestivi === undefined && def.orariFestivi !== undefined) s.orariFestivi = def.orariFestivi;
    } else if (s.coperto === undefined) {
      s.coperto = true;
    }
  });
  if ((d.versione || 1) < 7) {
    // Separa il vecchio "Oratori del Serpotta (Santa Cita / San Lorenzo)" aggiornando Santa Cita se non rinominata manualmente
    const sc = d.siti.find(x => x.id === 'santacita');
    const defSc = defById['santacita'];
    if (sc && defSc && sc.nome === 'Oratori del Serpotta (Santa Cita / San Lorenzo)') {
      sc.nome = defSc.nome;
      sc.durata = defSc.durata;
      sc.note = defSc.note;
    }
    // Aggiunge tutte le nuove tappe di Palermo e Cefalù senza toccare prezzi/note personalizzati sui siti già presenti
    DEFAULT_DB.siti.forEach(def => {
      if (!d.siti.some(x => x.id === def.id)) d.siti.push(structuredClone(def));
    });
  }
  d.pacchetti ??= [];
  d.pois ??= structuredClone(DEFAULT_POIS);
  if ((d.versione || 1) < 7) {
    DEFAULT_POIS.forEach(defP => {
      if (!d.pois.some(x => x.id === defP.id)) d.pois.push(structuredClone(defP));
    });
  }
  d.versione = 7;
  d.profilo = { ...structuredClone(DEFAULT_DB.profilo), ...(d.profilo || {}) };
  d.profilo.tariffe = { ...DEFAULT_DB.profilo.tariffe, ...(d.profilo.tariffe || {}) };
  d.seq ??= 1;
  d.seqFatt ??= 1;
  return d;
}
function save({ skipCloud = false } = {}) {
  db.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(db));
  } catch (err) {
    console.error(err);
    toast('⚠️ Memoria locale piena (QuotaExceeded): esporta un backup o rimuovi dati pesanti');
    return false;
  }
  if (!skipCloud && typeof pianificaCloudSync === 'function') pianificaCloudSync();
  return true;
}

// ---------- Utilità ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(String(v ?? '').replace(',', '.')) || 0;
const numOr = (v, def) => {
  if (v === '' || v == null) return def;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : def;
};
const eur = n => num(n).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const oggiISO = () => iso(new Date());
const isRealDateISO = v => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
  const d = new Date(v + 'T00:00');
  return !Number.isNaN(d.getTime()) && iso(d) === v;
};
const normOraISO = v => {
  const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
};
async function fetchConTimeout(url, opts = {}, ms = 10000) {
  if (typeof AbortController === 'undefined' || opts.signal) return fetch(url, opts);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}
const addDays = (isoDate, n) => { const d = new Date(isoDate + 'T00:00'); if (Number.isNaN(d.getTime())) return ''; d.setDate(d.getDate() + n); return iso(d); };
const fmtData = d => {
  if (!d) return '';
  const dt = new Date(d + 'T00:00');
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
};
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

const STATI = [
  { k: 'nuova', l: 'Nuova' },
  { k: 'preventivata', l: 'Preventivata' },
  { k: 'confermata', l: 'Confermata' },
  { k: 'svolta', l: 'Svolta' },
  { k: 'fatturata', l: 'Fatturata' },
  { k: 'pagata', l: 'Pagata' },
  { k: 'annullata', l: 'Annullata' }
];
const statoLabel = k => STATI.find(s => s.k === k)?.l || k;
const FONTI = [['whatsapp', 'WhatsApp'], ['email', 'Email'], ['telefono', 'Telefono'], ['altro', 'Altro']];
const LINGUE = ['Italiano', 'Inglese', 'Francese', 'Tedesco', 'Spagnolo', 'Portoghese', 'Altro'];

const agenzia = id => db.agenzie.find(a => a.id === id);
const sito = id => db.siti.find(s => s.id === id);
const safeUrl = u => {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w.-]+\.[a-z]{2,}/i.test(s)) return 'https://' + s;
  return '';
};
const dominioUrl = u => { try { return new URL(safeUrl(u)).hostname.replace(/^www\./, ''); } catch { return u; } };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Logica di dominio ----------
const durataOre = s => (s.durata === 'intera' ? 8 : 4) + num(s.oreExtra);
const minuti = hhmm => { const [h, m] = (hhmm || '09:00').split(':').map(Number); return h * 60 + (m || 0); };
const intervallo = s => { const a = minuti(s.ora); return [a, a + durataOre(s) * 60]; };
const oraFine = s => { const e = intervallo(s)[1]; return String(Math.floor(e / 60) % 24).padStart(2, '0') + ':' + String(e % 60).padStart(2, '0'); };
const attivo = s => s.stato !== 'annullata';
const validoContabile = s => attivo(s) || Boolean(s.isPenale && numOr(s.penalePct, 50) > 0);
const occupaAgenda = s => attivo(s) && !s.isPenale; // una cancellazione con penale si fattura ma libera lo slot in agenda

function intervalloAssolutoMin(s) {
  if (!s?.data) return null;
  const base = Date.parse(s.data + 'T00:00');
  if (Number.isNaN(base)) return null;
  const baseMin = Math.round(base / 60000);
  const [a, b] = intervallo(s);
  return [baseMin + a, baseMin + b];
}

function conflitti(s) {
  if (!occupaAgenda(s) || !s.data) return [];
  const r1 = intervalloAssolutoMin(s);
  if (!r1) return [];
  return db.servizi.filter(o => {
    if (o.id === s.id || !occupaAgenda(o) || !o.data) return false;
    const r2 = intervalloAssolutoMin(o);
    return Boolean(r2 && r1[0] < r2[1] && r2[0] < r1[1]);
  });
}

function avvisiSiti(s) {
  if (!s.data) return [];
  const g = new Date(s.data + 'T00:00').getDay();
  return (s.tappe || []).map(sito).filter(t => t && (t.chiuso || []).includes(g))
    .map(t => `${t.nome}: di solito chiuso di ${GIORNI[g]}`);
}

function tariffePer(s) {
  const ag = agenzia(s.agenziaId);
  const t = { ...db.profilo.tariffe };
  if (ag?.tariffe) for (const [k, v] of Object.entries(ag.tariffe)) if (v !== '' && v != null) t[k] = num(v);
  return t;
}

const haPrezzoManuale = s => s.prezzoManuale !== '' && s.prezzoManuale != null;

function calcola(s) {
  const t = tariffePer(s);
  const p = db.profilo || {};
  const base = num(s.durata === 'intera' ? t.intera : t.mezza);
  const extra = num(s.oreExtra) * num(t.oraExtra);
  const lingua = s.suppLingua ? num(t.lingua) : 0;
  const festivo = s.festivo ? (base + extra + lingua) * num(t.festivoPct) / 100 : 0;
  const guidaPiena = base + extra + lingua + festivo;
  const pctPenale = s.isPenale ? numOr(s.penalePct, 50) : 100;
  const guida = s.isPenale ? guidaPiena * pctPenale / 100 : guidaPiena;
  const whispers = !s.isPenale && s.whispersInclusi ? num(s.whispersCosto) : 0;
  const ingressiPP = (s.tappe || []).reduce((a, id) => a + num(sito(id)?.costo), 0);
  const ingressi = !s.isPenale && s.ingressiInclusi ? ingressiPP * num(s.pax) : 0;
  const calcolato = guida + whispers + ingressi;
  const imponibile = haPrezzoManuale(s) ? num(s.prezzoManuale) : calcolato;
  const regime = p.regimeFiscale || 'forfettario';
  const ivaPct = numOr(p.ivaPct, 22);
  const ritenutaPct = numOr(p.ritenutaPct, 20);
  const iva = regime === 'ordinario' ? imponibile * ivaPct / 100 : 0;
  const bollo = regime !== 'ordinario' && p.bolloCliente && imponibile > 77.47 ? 2 : 0;
  const totale = imponibile + iva + bollo;
  const ivaListino = regime === 'ordinario' ? calcolato * ivaPct / 100 : 0;
  const bolloListino = regime !== 'ordinario' && p.bolloCliente && calcolato > 77.47 ? 2 : 0;
  const totaleListino = calcolato + ivaListino + bolloListino;
  const ritenuta = regime === 'ritenuta' ? imponibile * ritenutaPct / 100 : 0;
  const netto = totale - ritenuta;
  return { t, base, extra, lingua, festivo, guidaPiena, pctPenale, guida, whispers, ingressiPP, ingressi, calcolato, imponibile, regime, ivaPct, ritenutaPct, iva, bollo, ritenuta, netto, totale, totaleListino };
}

function durataTappe(s) { return (s.tappe || []).reduce((a, id) => a + num(sito(id)?.durata), 0); }
function percorsoTesto(s) { return (s.tappe || []).map(id => sito(id)?.nome).filter(Boolean).join(' → '); }

function scadenzaPagamento(s) {
  if (!s.dataFattura || !isRealDateISO(s.dataFattura)) return '';
  const ag = agenzia(s.agenziaId);
  const gg = numOr(ag?.giorniPagamento, numOr(db.profilo.giorniPagamento, 30));
  return addDays(s.dataFattura, gg);
}

const ordinaPerData = (a, b) => `${a?.data || ''} ${a?.ora || ''}`.localeCompare(`${b?.data || ''} ${b?.ora || ''}`);

// ---------- Componenti form ----------
const field = (label, html, cls = '') => `<label class="f ${cls}"><span>${label}</span>${html}</label>`;
const inp = (name, val, type = 'text', extra = '') => `<input name="${name}" type="${type}" value="${esc(val ?? '')}" ${extra}>`;
const sel = (name, val, opts) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const chk = (name, val, label) => `<label class="chk"><input type="checkbox" name="${name}" ${val ? 'checked' : ''}> ${label}</label>`;
const ta = (name, val, rows = 3, extra = '') => `<textarea name="${name}" rows="${rows}" ${extra}>${esc(val ?? '')}</textarea>`;
function formData(form) {
  const o = {};
  $$('[name]', form).forEach(el => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
  return o;
}

function card(s, { azioni = false } = {}) {
  const ag = agenzia(s.agenziaId);
  const c = conflitti(s);
  const titolo = s.titolo || percorsoTesto(s) || 'Itinerario da definire';
  const stCls = esc(s.stato || 'nuova');
  const body = `
    <div class="card-h"><strong>${fmtData(s.data)} · ${esc(s.ora)}–${oraFine(s)}</strong><span class="badge b-${stCls}">${s.isPenale ? `⚖️ Penale ${numOr(s.penalePct, 50)}% · ` : ''}${esc(statoLabel(s.stato))}</span></div>
    <div>${esc(ag?.nome || '— agenzia non indicata')} · ${s.pax || '?'} pax · ${esc(s.lingua || '')}${s.whispers && s.whispers !== 'nessuno' ? ' · 🎧' : ''}</div>
    <div class="muted">${esc(titolo)}</div>
    ${c.length ? `<div class="warn">⚠️ Si sovrappone a ${c.length} altro/i servizio/i</div>` : ''}`;
  if (!azioni) return `<a class="card st-${stCls}" href="#/servizio/${esc(s.id)}">${body}</a>`;
  return `<div class="card st-${stCls}">
    <a href="#/servizio/${esc(s.id)}" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;gap:5px">${body}</a>
    <div class="row wrap" style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--line);align-items:center">
      <select class="sel-stato-rapido" data-stato-serv="${esc(s.id)}" aria-label="Cambia stato" style="width:auto;min-height:0;padding:4px 8px;font-size:.85rem">
        ${STATI.map(st => `<option value="${esc(st.k)}" ${st.k === s.stato ? 'selected' : ''}>${esc(st.l)}</option>`).join('')}
      </select>
      <a class="btn small" href="#/servizio/${esc(s.id)}">✏️ Modifica</a>
      <a class="btn small" href="#/fattura/${esc(s.id)}">🧾 Fattura</a>
      <button type="button" class="btn small danger" data-del-serv="${esc(s.id)}">🗑 Elimina</button>
    </div>
  </div>`;
}
const lista = (arr, vuoto = 'Nessun servizio', opts = {}) => arr.length ? `<div class="cards">${arr.map(s => card(s, opts)).join('')}</div>` : `<p class="muted">${vuoto}</p>`;

// ---------- Router ----------
let filtroAgenziaPendente = null;
const routes = {
  dashboard: vDashboard, richieste: vRichieste, agenda: vAgenda, agenzie: vAgenzie,
  siti: vSiti, impostazioni: vImpostazioni, servizio: vServizio, preventivo: vPreventivo, fattura: vFattura,
  tour: p => vTour(p), // definita in tour.js
  statistiche: p => vStatistiche(p), // definita in extra.js
  ospiti: p => vOspiti(p) // definita in tourforge_plus.js (vista sola lettura per i turisti via QR)
};
function render() {
  const raw = location.hash.slice(2) || 'dashboard';
  const slashIdx = raw.indexOf('/');
  const r = slashIdx >= 0 ? raw.slice(0, slashIdx) : raw;
  const pRaw = slashIdx >= 0 ? raw.slice(slashIdx + 1) : undefined;
  let p = pRaw;
  if (pRaw !== undefined) {
    try { p = decodeURIComponent(pRaw); } catch { p = pRaw; }
  }
  const route = routes[r] ? r : 'dashboard';
  if (typeof fermaDettaturaAttiva === 'function') fermaDettaturaAttiva();
  window._formSporco = false;
  if (route !== 'tour' && typeof fermaGeofenceTour === 'function') fermaGeofenceTour(true);
  if (route !== 'ospiti') document.body.classList.remove('guest-mode');
  $$('.tabs a').forEach(a => a.classList.toggle('active', a.dataset.route === route || (['servizio', 'preventivo', 'fattura'].includes(route) && a.dataset.route === 'richieste')));
  try { $('.tabs a.active')?.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch {}
  window.scrollTo(0, 0);
  routes[route](p);
}
window.addEventListener('hashchange', render);

// ---------- Dashboard ----------
function vDashboard() {
  const oggi = oggiISO(), domani = addDays(oggi, 1), settimana = addDays(oggi, 7);
  const att = db.servizi.filter(attivo).sort(ordinaPerData);
  const contabili = db.servizi.filter(validoContabile).sort(ordinaPerData);
  const diOggi = att.filter(s => s.data === oggi && ['confermata', 'preventivata', 'nuova'].includes(s.stato));
  const diDomani = att.filter(s => s.data === domani && ['confermata', 'preventivata', 'nuova'].includes(s.stato));
  const prossimi = att.filter(s => s.data > domani && s.data <= settimana && s.stato === 'confermata');
  const daPrev = att.filter(s => s.stato === 'nuova');
  const inAttesa = att.filter(s => s.stato === 'preventivata');
  const daFatt = contabili.filter(s => s.stato === 'svolta' || (s.stato === 'confermata' && s.data < oggi));
  const daIncassare = contabili.filter(s => s.stato === 'fatturata');
  const totIncassare = daIncassare.reduce((a, s) => a + calcola(s).totale, 0);
  const scaduti = daIncassare.filter(s => scadenzaPagamento(s) && scadenzaPagamento(s) < oggi);
  const conConflitti = att.filter(s => s.data >= oggi && conflitti(s).length);

  const vuoto = !db.servizi.length;
  app.innerHTML = `
    ${vuoto ? `<div class="panel hint">
      <h2>Benvenuta/o in GuidaPA 👋</h2>
      <ol>
        <li>Compila il tuo <a href="#/impostazioni">profilo, le tariffe, il salvataggio Cloud (JSONBin) e Gemini AI</a>.</li>
        <li>Aggiungi le <a href="#/agenzie">agenzie</a> con cui lavori (anche con tariffe dedicate).</li>
        <li>Quando arriva un messaggio WhatsApp o un'email, premi <b>+ Nuova richiesta</b> e incolla il testo.</li>
      </ol>
      <div class="row wrap">
        <button class="btn primary" id="btnEsempio">Carica dati di esempio</button>
        <a class="btn" href="Manuale_Uso_GuidaPA.pdf" target="_blank" rel="noopener">📖 Apri Manuale d'uso (PDF)</a>
      </div>
    </div>` : ''}
    <div class="stats">
      <a class="stat" href="#/richieste/nuova"><b>${daPrev.length}</b><span>da preventivare</span></a>
      <a class="stat" href="#/richieste/preventivata"><b>${inAttesa.length}</b><span>in attesa di conferma</span></a>
      <a class="stat" href="#/richieste/svolta"><b>${daFatt.length}</b><span>da fatturare</span></a>
      <a class="stat ${scaduti.length ? 'alert' : ''}" href="#/richieste/fatturata"><b>${eur(totIncassare)}</b><span>da incassare${scaduti.length ? ` · ${scaduti.length} scaduti` : ''}</span></a>
    </div>
    ${conConflitti.length ? `<div class="panel warnbox"><h3>⚠️ Sovrapposizioni in agenda</h3>${lista(conConflitti)}</div>` : ''}
    ${daFatt.some(s => s.stato === 'confermata') ? `<div class="panel warnbox"><b>Hai servizi confermati con data passata</b>: segnali come "Svolta" per tenere aggiornato lo storico.</div>` : ''}
    <section class="panel"><h2>Oggi · ${fmtData(oggi)}</h2>
      ${diOggi.filter(s => s.stato === 'confermata').map(s => `<a class="bigbtn go" href="#/tour/${s.id}"><b>▶ Modalità tour · ${esc(s.ora)} ${esc(s.titolo || percorsoTesto(s) || '')}</b><span>${esc(agenzia(s.agenziaId)?.nome || '')} · ${s.pax || '?'} pax${s.tour?.avviatoIl && !s.tour?.chiusoIl ? ' · IN CORSO' : s.tour?.chiusoIl ? ' · concluso' : ''}</span></a>`).join('')}
      ${lista(diOggi, 'Nessun servizio oggi')}</section>
    <section class="panel">
      <div class="row between"><h2>Domani · ${fmtData(domani)}</h2>
        ${diDomani.length ? `<div class="row wrap">${diDomani.map(s => `<button type="button" class="btn small" data-vigilia="${s.id}">📲 Vigilia ${esc(s.ora)} (${esc(agenzia(s.agenziaId)?.nome || 'gruppo')})</button>`).join('')}</div>` : ''}
      </div>
      ${lista(diDomani, 'Nessun servizio domani')}
    </section>
    <section class="panel"><h2>Prossimi 7 giorni (confermati)</h2>${lista(prossimi, 'Niente in programma')}</section>
    <section class="panel"><h2>Nuove richieste da preventivare</h2>${lista(daPrev, 'Tutto preventivato 👍')}</section>
  `;
  $('#btnEsempio')?.addEventListener('click', caricaEsempio);
  $$('[data-vigilia]').forEach(b => b.addEventListener('click', () => apriModaleVigilia(b.dataset.vigilia)));
}

function caricaEsempio() {
  const a1 = { id: uid(), nome: 'Sicilia Travel Srl', referente: 'Giulia', telefono: '+39 333 0000000', email: 'booking@esempio.it', piva: '', giorniPagamento: 60, tariffe: { mezza: 170, intera: 290 }, note: 'Gruppi da crociera, porto di Palermo.' };
  const a2 = { id: uid(), nome: 'Cefalù Incoming', referente: 'Marco', telefono: '+39 333 1111111', email: 'info@esempio.it', piva: '', giorniPagamento: 30, tariffe: {}, note: '' };
  db.agenzie.push(a1, a2);
  const o = oggiISO();
  db.servizi.push(
    { id: uid(), agenziaId: a1.id, fonte: 'whatsapp', rifAgenzia: 'MSC-1203', data: o, ora: '09:00', durata: 'mezza', oreExtra: 0, pax: 32, lingua: 'Inglese', puntoIncontro: 'Porto di Palermo – Stazione Marittima', titolo: 'Palermo arabo-normanna', tappe: ['normanni', 'cattedrale', 'quattrocanti', 'martorana'], stato: 'confermata', suppLingua: false, festivo: false, ingressiInclusi: false, prezzoManuale: '', contatto: 'Tour leader John', telContatto: '+44 7700 900000', autista: 'Bus 54 posti – Salvo', telAutista: '333 2222222', orarioLimite: '13:30', nomi: 'John Smith\nMary Smith\nPaul Brown\nLinda Brown\nGeorge White', esigenze: '1 persona con difficoltà a camminare', note: '', testoOriginale: 'Hi! Confirm 32 pax tomorrow 9am port, Norman Palermo tour. Thanks', creato: new Date().toISOString() },
    { id: uid(), agenziaId: a2.id, fonte: 'email', rifAgenzia: '', data: addDays(o, 3), ora: '10:00', durata: 'mezza', oreExtra: 0, pax: 18, lingua: 'Tedesco', puntoIncontro: 'Cefalù – Piazza Duomo', titolo: '', tappe: ['duomocefalu', 'corsoruggero', 'lavatoio', 'lungomare'], stato: 'nuova', suppLingua: true, festivo: false, ingressiInclusi: false, prezzoManuale: '', contatto: '', telContatto: '', autista: '', esigenze: '', note: '', testoOriginale: 'Buongiorno, ci servirebbe una guida in tedesco per 18 persone a Cefalù...', creato: new Date().toISOString() },
    { id: uid(), agenziaId: a1.id, fonte: 'telefono', rifAgenzia: '', data: addDays(o, 3), ora: '12:00', durata: 'mezza', oreExtra: 0, pax: 25, lingua: 'Francese', puntoIncontro: 'Hotel Politeama', titolo: 'Monreale', tappe: ['monreale', 'chiostro'], stato: 'preventivata', suppLingua: false, festivo: false, ingressiInclusi: false, prezzoManuale: '', contatto: '', telContatto: '', autista: '', esigenze: '', note: '', testoOriginale: '', creato: new Date().toISOString() }
  );
  save();
  toast('Dati di esempio caricati');
  render();
}

// ---------- Elenco richieste ----------
let richiestePassatiOn = true;
function vRichieste(filtro, { keepQ = '', keepAg = '' } = {}) {
  const f = filtro || 'tutte';
  app.innerHTML = `
    <div class="panel">
      <div class="row wrap filter-bar">
        <input id="q" type="search" placeholder="Cerca agenzia, luogo, riferimento, note…" class="grow">
        <select id="fAg" class="sel-auto"><option value="">Tutte le agenzie</option>${db.agenzie.map(a => `<option value="${esc(a.id)}">${esc(a.nome)}</option>`).join('')}</select>
        <label class="chk"><input type="checkbox" id="fPassati"> mostra passati</label>
      </div>
      <div class="chips">
        ${[['tutte', 'Tutte'], ...STATI.map(s => [s.k, s.l])].map(([k, l]) => `<a class="chip ${k === f ? 'on' : ''}" href="#/richieste/${k}">${l} <small>${k === 'tutte' ? db.servizi.length : db.servizi.filter(s => s.stato === k).length}</small></a>`).join('')}
      </div>
    </div>
    <div id="out"></div>`;
  const out = $('#out');
  $('#fPassati').checked = richiestePassatiOn;
  if (keepQ) $('#q').value = keepQ;
  if (keepAg && db.agenzie.some(a => a.id === keepAg)) $('#fAg').value = keepAg;
  if (filtroAgenziaPendente && db.agenzie.some(a => a.id === filtroAgenziaPendente)) {
    $('#fAg').value = filtroAgenziaPendente;
    $('#fPassati').checked = true;
    richiestePassatiOn = true;
  }
  filtroAgenziaPendente = null;
  const draw = () => {
    const q = $('#q').value.toLowerCase().trim();
    const ag = $('#fAg').value;
    const passati = $('#fPassati').checked;
    richiestePassatiOn = passati;
    const oggiCur = oggiISO();
    let arr = db.servizi.filter(s => (f === 'tutte' || s.stato === f) && (!ag || s.agenziaId === ag) && (passati || s.data >= oggiCur));
    if (q) arr = arr.filter(s => [agenzia(s.agenziaId)?.nome, s.puntoIncontro, s.rifAgenzia, s.note, s.titolo, s.contatto, s.testoOriginale, percorsoTesto(s)].join(' ').toLowerCase().includes(q));
    arr.sort(ordinaPerData);
    if (passati) arr.reverse();
    out.innerHTML = lista(arr, 'Nessuna richiesta con questi filtri', { azioni: true });
    $$('[data-stato-serv]', out).forEach(selEl => selEl.addEventListener('change', () => {
      const idSt = selEl.dataset.statoServ;
      const sv = db.servizi.find(x => x.id === idSt);
      if (!sv) return;
      const nuovoStato = selEl.value;
      sv.stato = nuovoStato;
      if (nuovoStato === 'pagata' && !sv.dataPagamento) sv.dataPagamento = oggiISO();
      if (nuovoStato === 'fatturata' && !sv.dataFattura) sv.dataFattura = oggiISO();
      sv.aggiornato = new Date().toISOString();
      const keep = { keepQ: $('#q').value, keepAg: $('#fAg').value };
      if (save() === false) { vRichieste(f, keep); return; }
      toast(`Stato aggiornato: ${statoLabel(nuovoStato)}`);
      vRichieste(f, keep);
    }));
    $$('[data-del-serv]', out).forEach(btn => btn.addEventListener('click', () => {
      const idDel = btn.dataset.delServ;
      const sv = db.servizi.find(x => x.id === idDel);
      if (!sv) return;
      if (!confirm(`Eliminare definitivamente il servizio del ${fmtData(sv.data)} (${agenzia(sv.agenziaId)?.nome || sv.titolo || 'senza agenzia'})?`)) return;
      const keep = { keepQ: $('#q').value, keepAg: $('#fAg').value };
      db.servizi = db.servizi.filter(x => x.id !== idDel);
      if (save() === false) return;
      toast('Servizio eliminato');
      vRichieste(f, keep);
    }));
  };
  $('#q').oninput = draw;
  $('#fAg').onchange = draw;
  $('#fPassati').onchange = draw;
  draw();
}

// ---------- Scheda servizio (nuovo / modifica) ----------
function vServizio(id) {
  const nuovo = id === 'nuovo' || !id;
  const orig = nuovo ? null : db.servizi.find(x => x.id === id);
  if (!nuovo && !orig) { app.innerHTML = '<p class="panel">Servizio non trovato.</p>'; return; }
  const s = nuovo ? {
    id: uid(), stato: 'nuova', fonte: 'whatsapp', agenziaId: db.agenzie[0]?.id || '', rifAgenzia: '',
    data: addDays(oggiISO(), 1), ora: '09:00', durata: 'mezza', oreExtra: 0, pax: '', lingua: 'Italiano',
    puntoIncontro: '', titolo: '', tappe: [], slots: {}, whispers: 'nessuno', whispersNote: '', whispersCosto: '', whispersInclusi: false,
    isPenale: false, penalePct: 50, suppLingua: false, festivo: false, ingressiInclusi: false, prezzoManuale: '',
    contatto: '', telContatto: '', autista: '', esigenze: '', note: '', testoOriginale: ''
  } : structuredClone(orig);
  let tappe = [...(s.tappe || [])];
  let slots = structuredClone(s.slots || {});
  const tuttiPacchetti = () => [...PACCHETTI_TOUR, ...(db.pacchetti || [])];

  const zone = [...new Set(db.siti.map(x => x.zona))];
  const agOpts = [['', '— seleziona —'], ...db.agenzie.map(a => [a.id, a.nome])];

  app.innerHTML = `
  <form id="fServ" class="grid2">
    <div class="col">
      <section class="panel">
        <div class="row between"><h2>${nuovo ? 'Nuova richiesta' : 'Servizio'}</h2>
          <div class="row wrap">
            ${!nuovo ? `<a class="btn primary" href="#/tour/${s.id}">🚶 Modalità tour</a><a class="btn" href="#/preventivo/${s.id}">📄 Preventivo</a><a class="btn" href="#/fattura/${s.id}">🧾 Fattura</a><button type="button" class="btn" id="btnVigiliaServ">📲 Vigilia</button><button type="button" class="btn" id="btnDup">⧉ Duplica</button>` : ''}
            <button class="btn ${nuovo ? 'primary' : ''}" type="submit">💾 Salva</button>
          </div>
        </div>
        <div class="row between" style="margin-bottom:4px">
          <span class="small muted"><b>📋 Testo originale</b> (incolla WhatsApp o email ricevuta)</span>
          <button type="button" class="btn small" id="btnEstrai">🪄 Compila campi dal testo (Gemini)</button>
        </div>
        ${ta('testoOriginale', s.testoOriginale, 4, 'placeholder="Incolla il messaggio dell\'agenzia: resta salvato come riferimento e puoi estrarre i dati in automatico"')}
        <div class="row wrap">
          ${field('Arrivata via', sel('fonte', s.fonte, FONTI))}
          ${field('Agenzia', `<div class="row">${sel('agenziaId', s.agenziaId, agOpts)}<button type="button" class="btn small" id="btnNuovaAg" title="Nuova agenzia">+</button></div>`, 'grow')}
          ${field('Rif. pratica agenzia', inp('rifAgenzia', s.rifAgenzia))}
        </div>
      </section>

      <section class="panel">
        <h3>Quando e chi</h3>
        <div class="row wrap">
          ${field('Data', inp('data', s.data, 'date', 'required'))}
          ${field('Ora inizio', inp('ora', s.ora, 'time', 'required'))}
          ${field('Durata', sel('durata', s.durata, [['mezza', 'Mezza giornata (4h)'], ['intera', 'Giornata intera (8h)']]))}
          ${field('Ore extra', inp('oreExtra', s.oreExtra, 'number', 'min="0" step="0.5"'))}
        </div>
        <div class="row wrap">
          ${field('N° partecipanti', inp('pax', s.pax, 'number', 'min="1"'))}
          ${field('Lingua', sel('lingua', s.lingua || 'Italiano', LINGUE.map(l => [l, l])))}
          ${field('Punto d\'incontro (varia l\'ordine di vicinanza delle tappe)', `<div class="row"><input name="puntoIncontro" value="${esc(s.puntoIncontro ?? '')}" placeholder="Hotel, porto, piazza, indirizzo…" list="luoghi"><button type="button" class="btn small" id="btnGeoIncontro" title="Trova coordinate GPS di un hotel o indirizzo specifico">📍</button></div>`, 'grow')}
        </div>
        <div id="infoIncontro" class="small muted" style="margin:-4px 0 8px"></div>
        <datalist id="luoghi">${[...new Set([...LUOGHI_INCONTRO.map(x => x.nome), ...db.servizi.map(x => x.puntoIncontro).filter(Boolean)])].map(l => `<option value="${esc(l)}">`).join('')}</datalist>
        <div class="row wrap">
          ${field('Capogruppo / contatto', inp('contatto', s.contatto), 'grow')}
          ${field('Tel. contatto', inp('telContatto', s.telContatto, 'tel'))}
        </div>
        <div class="row wrap">
          ${field('Autista / bus', inp('autista', s.autista), 'grow')}
          ${field('Tel. autista (WhatsApp)', inp('telAutista', s.telAutista, 'tel'))}
          ${field('Orario limite rientro (nave/volo)', inp('orarioLimite', s.orarioLimite, 'time'))}
        </div>
        ${field('Esigenze speciali (mobilità, allergie, bambini…)', inp('esigenze', s.esigenze))}
        <div class="row wrap">
          ${field('🎧 Radioguide (whispers)', sel('whispers', s.whispers || 'nessuno', [
            ['nessuno', 'Non previste'],
            ['agenzia', 'Fornite da agenzia / capogruppo'],
            ['noleggio', 'Noleggio fornitore locale'],
            ['propri', 'Proprie della guida']
          ]))}
          ${field('Fornitore / consegna whispers', inp('whispersNote', s.whispersNote, 'text', 'placeholder="es. AudioTour consegna porto 08:45"'), 'grow')}
          ${field('Costo whispers €', inp('whispersCosto', s.whispersCosto, 'number', 'step="0.01" min="0"'))}
        </div>
        ${field('Lista partecipanti (un nome per riga, facoltativa – serve per l\'appello in modalità tour)', ta('nomi', s.nomi, 3))}
      </section>

      <section class="panel">
        <div class="row between">
          <h3>Itinerario</h3>
          <div class="row wrap">
            <button type="button" class="btn small primary" id="btnOttimizza" title="Riordina automaticamente le tappe partendo dal punto d'incontro e rispettando gli orari di apertura/chiusura">🧭 Ottimizza ordine</button>
            <button type="button" class="btn small" id="btnMappaInterna" title="Visualizza la mappa interattiva interna con tappe, bagni, bus e POI">🗺️ Mappa interna</button>
            <button type="button" class="btn small" id="btnMappaTragitto" title="Apri indicazioni esterne su Google Maps">↗ Maps</button>
            <button type="button" class="btn small" id="btnPioggiaServ">🌧️ Cattivo tempo</button>
            <button type="button" class="btn small" id="btnAiServ">✨ Gemini AI</button>
            <button type="button" class="btn small" id="btnTtsServ" title="Ascolta il ripasso vocale degli appunti in cuffia">🔊 Ascolta</button>
          </div>
        </div>
        <div class="row wrap">
          ${field('📦 Carica itinerario tipo (pacchetto pronto)', `<select id="selPacchetto">
            <option value="">— Scegli un pacchetto classico o personalizzato —</option>
            ${tuttiPacchetti().map(pk => `<option value="${esc(pk.id)}">${esc(pk.titolo)} (${pk.durata === 'intera' ? '8h' : '4h'} · ${pk.tappe.length} tappe)</option>`).join('')}
          </select>`, 'grow')}
          <button type="button" class="btn small" id="btnSalvaPacchetto" style="margin-bottom:10px" title="Salva le tappe attualmente selezionate come tuo pacchetto riutilizzabile">💾 Salva come pacchetto</button>
        </div>
        ${field('Titolo del tour (facoltativo)', inp('titolo', s.titolo, 'text', 'placeholder="es. Palermo arabo-normanna"'))}
        <div id="percorso" class="percorso" style="margin:0 0 12px"></div>
        <p class="muted small" style="margin:6px 0">➕ <b>Aggiungi o rimuovi siti dal catalogo</b> (spuntali qui sotto; l'ordine si gestisce nel riquadro qui sopra con <b>🧭 Ottimizza ordine</b> o coi tasti <b>↑ Su</b> / <b>↓ Giù</b>):</p>
        <div class="tappe">
          ${zone.map(z => {
            const sitiZona = db.siti.filter(x => x.zona === z);
            return `<fieldset class="${sitiZona.length > 8 ? 'zona-ampia' : ''}"><legend>${esc(z)}</legend><div class="zona-list">${sitiZona.map(t => `
            <label class="chk tappa"><input type="checkbox" data-sito="${t.id}" ${tappe.includes(t.id) ? 'checked' : ''}><span class="ord-pill" data-ord="${t.id}"></span> <span title="${t.coperto ? 'Al coperto' : 'All\'aperto'}">${t.coperto ? '🏛️' : '☀️'}</span> ${esc(t.nome)} <small class="muted">${t.durata}'</small></label>`).join('')}</div></fieldset>`;
          }).join('')}
        </div>
      </section>

      <section class="panel">
        <div class="row between">
          <h3>Note</h3>
          <button type="button" class="btn small" id="micNote" title="Detta a voce le note">🎤 Detta nota</button>
        </div>
        ${ta('note', s.note, 3, 'placeholder="Note interne (non compaiono nel preventivo)"')}
      </section>
    </div>

    <div class="col side">
      <section class="panel sticky">
        ${field('Stato', sel('stato', s.stato, STATI.map(x => [x.k, x.l])))}
        <div id="avvisi"></div>
        <h3>Prezzo</h3>
        ${chk('suppLingua', s.suppLingua, 'Supplemento lingua')}
        ${chk('festivo', s.festivo, 'Festivo / domenica')}
        ${chk('whispersInclusi', s.whispersInclusi, 'Addebita radioguide (whispers)')}
        ${chk('ingressiInclusi', s.ingressiInclusi, 'Ingressi inclusi nel prezzo')}
        <details ${s.isPenale ? 'open' : ''} style="margin:6px 0">
          <summary class="small">⚖️ Cancellazione sotto data / No-show</summary>
          ${chk('isPenale', s.isPenale, 'Applica penale di cancellazione (libera lo slot in agenda)')}
          ${field('Percentuale penale %', inp('penalePct', s.penalePct ?? 50, 'number', 'min="0" max="100" step="5"'))}
        </details>
        <div id="riepilogo"></div>
        ${field('Prezzo concordato (lascia vuoto per usare il calcolo)', inp('prezzoManuale', s.prezzoManuale, 'number', 'step="0.01" min="0"'))}
        <details ${['fatturata', 'pagata', 'svolta'].includes(s.stato) ? 'open' : ''}>
          <summary>Fattura e pagamento</summary>
          ${field('N° fattura', inp('numFattura', s.numFattura))}
          ${field('Data fattura', inp('dataFattura', s.dataFattura, 'date'))}
          ${field('Data incasso', inp('dataPagamento', s.dataPagamento, 'date'))}
          <div id="scadenza" class="muted small"></div>
        </details>
        <div class="row actions">
          <button class="btn primary grow" type="submit">💾 Salva</button>
          ${!nuovo ? `<button type="button" class="btn danger" id="btnDel">🗑</button>` : ''}
        </div>
      </section>
    </div>
  </form>`;

  const form = $('#fServ');
  const read = () => {
    const o = formData(form);
    o.tappe = tappe;
    o.slots = slots;
    o.pax = num(o.pax) || '';
    o.oreExtra = num(o.oreExtra);
    return o;
  };

  const upd = () => {
    const cur = { ...s, ...read() };
    const c = calcola(cur);
    const confl = conflitti(cur);
    const chiusi = avvisiSiti(cur);
    const minTappe = durataTappe(cur);
    const sim = simulaScaletta(cur, tappe);
    const minDisp = durataOre(cur) * 60;
    const minTotStimati = minTappe + sim.totSpost + sim.totAttesa;
    const ptStart = sim.startCoord;
    $('#infoIncontro').innerHTML = !cur.puntoIncontro?.trim()
      ? '💡 Suggerimento: indica il punto d\'incontro per calcolare l\'ordine di vicinanza dalla partenza.'
      : ptStart
        ? `📍 Posizione partenza riconosciuta (${esc(ptStart.nome)})`
        : `⚠️ Indirizzo non in elenco: clicca <b>📍</b> accanto al punto d'incontro (con internet) per localizzare l'hotel esatto.`;

    const av = [];
    confl.forEach(o => av.push(`⚠️ Sovrapposto a: <a href="#/servizio/${o.id}">${esc(agenzia(o.agenziaId)?.nome || 'servizio')} ${esc(o.ora)}–${oraFine(o)}</a>`));
    chiusi.forEach(m => av.push(`🚫 ${esc(m)}`));
    avvisiDataCritica(cur.data, tappe).forEach(m => av.push(m));
    sim.steps.filter(st => st.esito === 'fuori_orario').forEach(st =>
      av.push(`⏰ <b>${esc(st.st.nome)}</b>: arrivo previsto ${fmtOrario(st.arrivo)}–${fmtOrario(st.fine)}, fuori orario/slot (${esc(st.notaOrario || st.orariTesto)}).`)
    );
    if (!cur.isPenale && minTotStimati > minDisp) av.push(`⏱️ Visite (${minTappe}') + spostamenti (~${sim.totSpost}') richiedono circa ${Math.round(minTotStimati / 6) / 10}h su ${durataOre(cur)}h previste.`);
    if (cur.data && cur.data < oggiISO() && ['nuova', 'preventivata'].includes(cur.stato)) av.push('📆 La data è già passata.');
    if (cur.isPenale) av.push(`⚖️ Penale attiva (${c.pctPenale}%): lo slot in agenda risulta libero per altri servizi.`);
    $('#avvisi').innerHTML = av.length ? `<div class="warn">${av.join('<br>')}</div>` : `<div class="ok">✅ Nessun conflitto · fine servizio ${oraFine(cur)}${tappe.length ? ` (fine tappe ~${fmtOrario(sim.fineTotale)})` : ''}</div>`;

    $('#riepilogo').innerHTML = `<table class="tot">
      <tr><td>${cur.durata === 'intera' ? 'Giornata intera' : 'Mezza giornata'}</td><td>${eur(c.base)}</td></tr>
      ${c.extra ? `<tr><td>Ore extra (${cur.oreExtra} × ${eur(c.t.oraExtra)})</td><td>${eur(c.extra)}</td></tr>` : ''}
      ${c.lingua ? `<tr><td>Supplemento lingua</td><td>${eur(c.lingua)}</td></tr>` : ''}
      ${c.festivo ? `<tr><td>Festivo (+${c.t.festivoPct}%)</td><td>${eur(c.festivo)}</td></tr>` : ''}
      ${cur.isPenale ? `<tr><td>Riduzione penale (${c.pctPenale}%)</td><td>${eur(c.guida - c.guidaPiena)}</td></tr>` : ''}
      ${c.whispers ? `<tr><td>Radioguide (whispers)</td><td>${eur(c.whispers)}</td></tr>` : ''}
      ${cur.ingressiInclusi && !cur.isPenale ? `<tr><td>Ingressi (${eur(c.ingressiPP)} × ${cur.pax || 0} pax)</td><td>${eur(c.ingressi)}</td></tr>` : ''}
      ${c.iva ? `<tr><td>IVA (${c.ivaPct}%)</td><td>${eur(c.iva)}</td></tr>` : ''}
      ${c.bollo ? `<tr><td>Marca da bollo virtuale</td><td>${eur(c.bollo)}</td></tr>` : ''}
      <tr class="big"><td>Totale${haPrezzoManuale(cur) ? ' (concordato)' : ''}</td><td>${eur(c.totale)}</td></tr>
      ${c.ritenuta ? `<tr class="muted"><td>Ritenuta d'acconto (−${c.ritenutaPct}%) · Netto</td><td>${eur(c.netto)}</td></tr>` : ''}
      ${haPrezzoManuale(cur) ? `<tr class="muted"><td>Calcolato da listino</td><td>${eur(c.totaleListino)}</td></tr>` : ''}
    </table>
    ${!cur.ingressiInclusi && c.ingressiPP ? `<p class="muted small">Ingressi stimati a carico turisti/agenzia: ${eur(c.ingressiPP)} a persona.</p>` : ''}`;

    $('#percorso').innerHTML = tappe.length
      ? `<div class="row between small" style="margin-bottom:6px">
          <div class="row wrap" style="gap:8px;align-items:center">
            <button type="button" class="btn primary small" id="btnScalettaMaps" title="Apri l'intero itinerario su Google Maps">🗺️ Percorso (Google Maps ↗)</button>
            <b>Scaletta (${esc(cur.ora || '09:00')} → ~${fmtOrario(sim.fineTotale)})</b>
          </div>
          <span class="muted">visite ${minTappe}' · spostamenti ~${sim.totSpost}'${s.tappePrePioggia ? ' · 🌧️ variante pioggia' : ''}</span>
        </div>
        <div class="scaletta">${sim.steps.map((x, i) => {
          const u = safeUrl(x.st.url);
          const badgeCls = x.esito === 'chiuso' || x.esito === 'fuori_orario' ? 'sc-bad' : x.esito === 'attesa' || x.notaOrario.startsWith('⚠️') ? 'sc-warn' : 'sc-ok';
          return `<div class="sc-row ${badgeCls}">
            <div class="sc-main">
              <div>
                ${x.spost.min ? `<span class="sc-move" title="Spostamento stimato">${x.spost.mezzo} ${x.spost.min}' →</span> ` : ''}
                <b>${fmtOrario(x.inizio)}–${fmtOrario(x.fine)}</b> · ${x.st.coperto ? '🏛️' : '☀️'} <b>${i + 1}. ${esc(x.st.nome)}</b>
                ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" title="Verifica orari sul sito ufficiale (${esc(dominioUrl(u))})">🌐</a>` : ''}
              </div>
              ${x.notaOrario ? `<div class="small muted">${esc(x.notaOrario)}</div>` : ''}
              <div class="slot-inline small">
                <span>🎟️ Slot:</span>
                <input type="time" data-slot-ora="${esc(x.id)}" value="${esc(slots[x.id]?.ora || '')}" title="Orario slot prenotato tassativo">
                <input type="text" data-slot-cod="${esc(x.id)}" value="${esc(slots[x.id]?.codice || '')}" placeholder="Cod. prenotazione / PNR">
              </div>
            </div>
            <div class="sc-act">
              <button type="button" class="btn small" data-move="${i}:-1" ${i === 0 ? 'disabled' : ''} title="Sposta su (anticipa tappa)">↑ Su</button>
              <button type="button" class="btn small" data-move="${i}:1" ${i === tappe.length - 1 ? 'disabled' : ''} title="Sposta giù (posticipa tappa)">↓ Giù</button>
              <button type="button" class="btn small" data-rm="${i}" title="Rimuovi tappa">✕</button>
            </div>
          </div>`;
        }).join('')}</div>`
      : '<span class="muted">Nessuna tappa ancora selezionata: spunta i siti dall\'elenco qui sotto.</span>';

    $$('[data-ord]', form).forEach(el => {
      const idx = tappe.indexOf(el.dataset.ord);
      el.textContent = idx >= 0 ? `${idx + 1}°` : '';
      el.style.display = idx >= 0 ? 'inline-block' : 'none';
    });

    $('#btnScalettaMaps', $('#percorso'))?.addEventListener('click', () => {
      const u = urlGoogleMapsPercorso(cur);
      if (!u) { toast('Seleziona almeno una tappa per aprire la mappa'); return; }
      window.open(u, '_blank', 'noopener');
    });
    $$('[data-move]', $('#percorso')).forEach(b => b.onclick = () => {
      const [idx, dir] = b.dataset.move.split(':').map(Number);
      const j = idx + dir;
      if (j < 0 || j >= tappe.length) return;
      [tappe[idx], tappe[j]] = [tappe[j], tappe[idx]];
      upd();
    });
    $$('[data-rm]', $('#percorso')).forEach(b => b.onclick = () => {
      const idRm = tappe[Number(b.dataset.rm)];
      tappe = tappe.filter((_, k) => k !== Number(b.dataset.rm));
      const cb = form.querySelector(`[data-sito="${idRm}"]`);
      if (cb) cb.checked = false;
      upd();
    });
    $$('[data-slot-ora]', $('#percorso')).forEach(inpEl => inpEl.onchange = () => {
      const idS = inpEl.dataset.slotOra;
      slots[idS] = { ...(slots[idS] || {}), ora: inpEl.value };
      if (!slots[idS].ora && !slots[idS].codice) delete slots[idS];
      upd();
    });
    $$('[data-slot-cod]', $('#percorso')).forEach(inpEl => inpEl.onchange = () => {
      const idS = inpEl.dataset.slotCod;
      slots[idS] = { ...(slots[idS] || {}), codice: inpEl.value.trim() };
      if (!slots[idS].ora && !slots[idS].codice) delete slots[idS];
      upd();
    });

    const sc = scadenzaPagamento(cur);
    $('#scadenza').innerHTML = sc ? `Scadenza pagamento: <b>${fmtData(sc)}</b>` : '';
  };

  let formDirty = false;
  const setDirty = v => { formDirty = v; window._formSporco = v; };
  form.addEventListener('input', e => { setDirty(true); if (!e.target.dataset.slotOra && !e.target.dataset.slotCod) upd(); });
  form.addEventListener('change', e => { setDirty(true); if (!e.target.dataset.slotOra && !e.target.dataset.slotCod) upd(); });
  $$('a[href^="#/tour/"], a[href^="#/preventivo/"], a[href^="#/fattura/"]', form).forEach(a => a.addEventListener('click', e => {
    if (!formDirty) return;
    e.preventDefault();
    if (confirm('Hai modifiche non salvate. Vuoi salvarle prima di proseguire?')) {
      if (salvaServizio(false) === false) return;
      location.hash = a.getAttribute('href');
    } else if (confirm('Proseguire senza salvare? Le modifiche andranno perse.')) {
      setDirty(false);
      location.hash = a.getAttribute('href');
    }
  }));
  $$('[data-sito]', form).forEach(cb => cb.addEventListener('change', () => {
    const v = cb.dataset.sito;
    tappe = cb.checked ? [...tappe, v] : tappe.filter(x => x !== v);
    upd();
  }));
  form.elements['data'].addEventListener('change', () => {
    const d = form.elements['data'].value;
    if (d && isFestivoItaliano(d)) form.elements['festivo'].checked = true;
    upd();
  });
  form.elements['stato'].addEventListener('change', () => {
    if (form.elements['stato'].value === 'pagata' && !form.elements['dataPagamento'].value) form.elements['dataPagamento'].value = oggiISO();
    if (form.elements['stato'].value === 'fatturata' && !form.elements['dataFattura'].value) form.elements['dataFattura'].value = oggiISO();
    upd();
  });
  collegaDettatura($('#micNote'), form.elements['note']);
  $('#btnVigiliaServ')?.addEventListener('click', () => apriModaleVigilia({ ...s, ...read() }));

  $('#btnEstrai').addEventListener('click', async () => {
    const txt = form.elements['testoOriginale'].value;
    try {
      toast('🪄 Gemini sta leggendo il messaggio…');
      const d = await estraiDatiDaMessaggio(txt);
      if (d.agenziaId && agenzia(d.agenziaId)) form.elements['agenziaId'].value = d.agenziaId;
      else if (d.agenziaNome && String(d.agenziaNome).trim().length >= 3) {
        const nomeAg = String(d.agenziaNome).trim().toLowerCase();
        const trovata = db.agenzie.find(a => a.nome.toLowerCase() === nomeAg)
          || db.agenzie.find(a => a.nome.length >= 3 && (a.nome.toLowerCase().includes(nomeAg) || nomeAg.includes(a.nome.toLowerCase())));
        if (trovata) form.elements['agenziaId'].value = trovata.id;
      }
      if (d.rifAgenzia) form.elements['rifAgenzia'].value = d.rifAgenzia;
      if (d.data && isRealDateISO(d.data)) {
        form.elements['data'].value = d.data;
        if (isFestivoItaliano(d.data)) form.elements['festivo'].checked = true;
      }
      const oraN = normOraISO(d.ora);
      if (oraN) form.elements['ora'].value = oraN;
      if (d.durata === 'intera' || d.durata === 'mezza') form.elements['durata'].value = d.durata;
      if (num(d.pax) > 0) form.elements['pax'].value = num(d.pax);
      if (d.lingua && LINGUE.includes(d.lingua)) form.elements['lingua'].value = d.lingua;
      if (d.puntoIncontro) form.elements['puntoIncontro'].value = d.puntoIncontro;
      if (d.titolo) form.elements['titolo'].value = d.titolo;
      if (d.contatto) form.elements['contatto'].value = d.contatto;
      if (d.telContatto) form.elements['telContatto'].value = d.telContatto;
      if (d.autista) form.elements['autista'].value = d.autista;
      if (d.telAutista) form.elements['telAutista'].value = d.telAutista;
      const limN = normOraISO(d.orarioLimite);
      if (limN) form.elements['orarioLimite'].value = limN;
      if (d.whispers && ['nessuno', 'agenzia', 'noleggio', 'propri'].includes(d.whispers)) form.elements['whispers'].value = d.whispers;
      if (d.esigenze) form.elements['esigenze'].value = d.esigenze;
      if (d.note && !form.elements['note'].value) form.elements['note'].value = d.note;
      if (Array.isArray(d.tappe) && d.tappe.length) {
        const valide = d.tappe.filter(id => sito(id));
        if (valide.length) {
          tappe = valide;
          $$('[data-sito]', form).forEach(cb => { cb.checked = tappe.includes(cb.dataset.sito); });
        }
      }
      upd();
      setDirty(true);
      toast('🪄 Campi compilati automaticamente! Controlla e salva.');
    } catch (e) {
      alert(e.message);
    }
  });

  $('#selPacchetto').addEventListener('change', e => {
    const pk = tuttiPacchetti().find(x => x.id === e.target.value);
    if (!pk) return;
    tappe = pk.tappe.filter(id => sito(id));
    delete s.tappePrePioggia;
    setDirty(true);
    $$('[data-sito]', form).forEach(cb => { cb.checked = tappe.includes(cb.dataset.sito); });
    if (!form.elements['titolo'].value.trim()) form.elements['titolo'].value = pk.titolo;
    form.elements['durata'].value = pk.durata;
    upd();
    toast(`📦 Caricato pacchetto "${pk.titolo}"`);
    e.target.value = '';
  });

  $('#btnSalvaPacchetto').addEventListener('click', () => {
    if (!tappe.length) { toast('Seleziona prima le tappe da salvare nel pacchetto'); return; }
    const tit = prompt('Nome del nuovo pacchetto itinerario:', form.elements['titolo'].value.trim() || 'Mio itinerario');
    if (!tit) return;
    db.pacchetti ??= [];
    db.pacchetti.push({ id: 'pk_' + uid(), titolo: tit.trim(), durata: form.elements['durata'].value, tappe: [...tappe] });
    save();
    $('#selPacchetto').innerHTML = `<option value="">— Scegli un pacchetto classico o personalizzato —</option>` +
      tuttiPacchetti().map(pk => `<option value="${esc(pk.id)}">${esc(pk.titolo)} (${pk.durata === 'intera' ? '8h' : '4h'} · ${pk.tappe.length} tappe)</option>`).join('');
    toast('💾 Pacchetto salvato e disponibile nel menu!');
  });

  const localizzaPuntoIncontro = async silenzioso => {
    const testo = form.elements['puntoIncontro'].value.trim();
    if (!testo) { if (!silenzioso) toast('Scrivi prima il luogo o l\'hotel nel Punto d\'incontro'); return false; }
    const gia = risolviPuntoIncontro({ ...s, puntoIncontro: testo });
    if (gia && gia.fonte !== 'gps' && silenzioso) return true;
    try {
      if (!silenzioso) toast('📍 Ricerca coordinate indirizzo…');
      const zonaHint = sito(tappe[0])?.zona || 'Palermo';
      const g = await geocodificaIndirizzo(testo, zonaHint);
      s.puntoCoords = { lat: g.lat, lng: g.lng, testo };
      upd();
      if (!silenzioso) toast('📍 Posizione trovata: ' + g.display.split(',').slice(0, 2).join(','));
      return true;
    } catch (e) {
      if (!silenzioso) alert(e.message);
      return false;
    }
  };

  $('#btnGeoIncontro').addEventListener('click', () => localizzaPuntoIncontro(false));

  $('#btnOttimizza').addEventListener('click', async () => {
    if (tappe.length < 2) { toast('Seleziona almeno 2 tappe da riordinare'); return; }
    const bozza = { ...s, ...read() };
    if (bozza.puntoIncontro?.trim() && !risolviPuntoIncontro(bozza) && navigator.onLine) {
      await localizzaPuntoIncontro(true);
    }
    const cur = { ...s, ...read() };
    const res = ottimizzaOrdineTappe(cur);
    tappe = res.ordine;
    upd();
    if (res.cambiato) {
      const risparmio = res.prima.totSpost - res.simulazione.totSpost;
      toast(`🧭 Tappe riordinate per vicinanza e orari${risparmio > 0 ? ` (−${risparmio}' di spostamenti)` : ''}`);
    } else {
      toast('✅ L\'ordine attuale è già il migliore per vicinanza e orari!');
    }
  });

  $('#btnMappaInterna').addEventListener('click', () => {
    const cur = { ...s, ...read() };
    apriMappaInternaModale(cur);
  });
  $('#btnTtsServ').addEventListener('click', () => {
    const cur = { ...s, ...read() };
    avviaRipassoVocale(cur.titolo || 'Ripasso itinerario', testoRipassoServizio(cur));
  });
  $('#btnMappaTragitto').addEventListener('click', () => {
    const cur = { ...s, ...read() };
    const u = urlGoogleMapsPercorso(cur);
    if (!u) { toast('Seleziona almeno una tappa per aprire la mappa'); return; }
    window.open(u, '_blank', 'noopener');
  });

  $('#btnPioggiaServ').addEventListener('click', () => {
    const draft = { ...s, ...read() };
    apriPianoPioggia(draft, {
      inTour: false,
      onApply: (nuove, ripristino) => {
        tappe = nuove;
        if (ripristino) delete s.tappePrePioggia;
        else if (draft.tappePrePioggia) s.tappePrePioggia = draft.tappePrePioggia;
        $$('[data-sito]', form).forEach(cb => { cb.checked = tappe.includes(cb.dataset.sito); });
        upd();
      }
    });
  });
  $('#btnAiServ').addEventListener('click', () => {
    Object.assign(s, read());
    apriAssistenteAI(s);
  });
  $('#btnNuovaAg').addEventListener('click', () => modaleAgenzia(null, nuovoId => {
    const selAg = form.elements['agenziaId'];
    selAg.innerHTML = [['', '— seleziona —'], ...db.agenzie.map(a => [a.id, a.nome])].map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    selAg.value = nuovoId;
    upd();
  }));
  $('#btnDup')?.addEventListener('click', () => {
    const base = { ...structuredClone(s), ...structuredClone(read()) };
    const copia = {
      ...base, id: uid(), stato: 'nuova', numPrev: '', dataPrev: '', numFattura: '', dataFattura: '', dataPagamento: '', tipoFattura: undefined, includiSpeseFattura: undefined,
      tour: undefined, tappePrePioggia: undefined, aggiornato: undefined, isPenale: false,
      slots: Object.fromEntries(Object.entries(base.slots || {}).map(([k, v]) => [k, { ora: v?.ora || '' }]).filter(([, v]) => v.ora)),
      appuntiAI: structuredClone(s.appuntiAI || []),
      creato: new Date().toISOString()
    };
    if (copia.puntoCoords && copia.puntoCoords.testo !== String(copia.puntoIncontro || '').trim()) delete copia.puntoCoords;
    db.servizi.push(copia); save(); toast('Servizio duplicato: modifica la data');
    location.hash = '#/servizio/' + copia.id;
  });
  $('#btnDel')?.addEventListener('click', () => {
    if (!confirm('Eliminare definitivamente questo servizio? (In alternativa puoi impostarlo come "Annullata")')) return;
    db.servizi = db.servizi.filter(x => x.id !== s.id); save(); toast('Servizio eliminato');
    location.hash = '#/richieste';
  });

  const salvaServizio = rerender => {
    const prevTappe = orig ? [...(orig.tappe || [])] : [];
    Object.assign(s, read(), { aggiornato: new Date().toISOString() });
    // Rimappa gli orari effettivi del tour (indicizzati per posizione) in base all'ID del sito
    if (s.tour?.tappe && prevTappe.length) {
      const perId = {};
      prevTappe.forEach((idOld, k) => { if (s.tour.tappe[k] && !perId[idOld]) perId[idOld] = s.tour.tappe[k]; });
      const nuovoMappa = {};
      (s.tappe || []).forEach((idNew, k) => { if (perId[idNew]) nuovoMappa[k] = perId[idNew]; });
      s.tour.tappe = nuovoMappa;
    }
    // Rimuove slot di siti non più nel percorso
    s.slots = Object.fromEntries(Object.entries(s.slots || {}).filter(([k, v]) => (s.tappe || []).includes(k) && (v?.ora || v?.codice)));
    if (s.puntoCoords && s.puntoCoords.testo && s.puntoCoords.testo !== String(s.puntoIncontro || '').trim()) delete s.puntoCoords;
    const idx = db.servizi.findIndex(x => x.id === s.id);
    if (idx < 0) { s.creato = s.creato || s.aggiornato; db.servizi.push(s); }
    else db.servizi[idx] = s;
    if (save() === false) return false;
    setDirty(false);
    toast('Salvato ✔');
    if (rerender) {
      if (nuovo) location.hash = '#/servizio/' + s.id; else render();
    }
    return true;
  };
  form.addEventListener('submit', e => {
    e.preventDefault();
    salvaServizio(true);
  });
  upd();
}

// ---------- Preventivo stampabile ----------
function vPreventivo(id) {
  const s = db.servizi.find(x => x.id === id);
  if (!s) { app.innerHTML = '<p class="panel">Servizio non trovato.</p>'; return; }
  if (!s.numPrev) { s.numPrev = `${new Date().getFullYear()}/${String(db.seq++).padStart(3, '0')}`; s.dataPrev = oggiISO(); save(); }
  const p = db.profilo, ag = agenzia(s.agenziaId), c = calcola(s);
  const profiloIncompleto = !p.nome;

  app.innerHTML = `
  <div class="row between no-print panel">
    <a class="btn" href="#/servizio/${s.id}">← Torna al servizio</a>
    <div class="row wrap">
      <button class="btn" id="btnCopia">📋 Copia testo per WhatsApp/email</button>
      ${s.stato === 'nuova' ? '<button class="btn" id="btnSegna">✔ Segna come preventivata</button>' : ''}
      <button class="btn primary" onclick="window.print()">🖨️ Stampa / Salva PDF</button>
    </div>
  </div>
  ${profiloIncompleto ? '<div class="panel warnbox no-print">Compila il tuo <a href="#/impostazioni">profilo</a> per avere intestazione, P.IVA e IBAN nel preventivo.</div>' : ''}
  <article class="doc">
    <header class="doc-h">
      <div>
        <h1>${esc(p.nome || 'Nome Guida')}</h1>
        <div>Guida turistica abilitata${p.tesserino ? ' · Tesserino n. ' + esc(p.tesserino) : ''}</div>
        <div>${[p.piva && 'P.IVA ' + esc(p.piva), p.cf && 'C.F. ' + esc(p.cf)].filter(Boolean).join(' · ')}</div>
        <div>${[esc(p.telefono), esc(p.email)].filter(Boolean).join(' · ')}</div>
      </div>
      <div class="right">
        <h2>${s.isPenale ? 'RIEPILOGO PENALE' : 'PREVENTIVO'}</h2>
        <div>N. <b>${esc(s.numPrev)}</b></div>
        <div>del ${fmtData(s.dataPrev)}</div>
      </div>
    </header>
    <section class="doc-to">
      <div class="muted">Spett.le</div>
      <b>${esc(ag?.nome || '—')}</b>
      ${ag?.referente ? `<div>c.a. ${esc(ag.referente)}</div>` : ''}
      ${s.rifAgenzia ? `<div>Vs. rif.: ${esc(s.rifAgenzia)}</div>` : ''}
    </section>
    <section>
      <h3>${esc(s.titolo || 'Servizio di visita guidata')}</h3>
      <table class="kv">
        <tr><td>Data</td><td>${fmtData(s.data)}</td></tr>
        <tr><td>Orario</td><td>${esc(s.ora)} – ${oraFine(s)} (${s.durata === 'intera' ? 'giornata intera' : 'mezza giornata'}${num(s.oreExtra) ? ` + ${s.oreExtra}h extra` : ''})</td></tr>
        <tr><td>Partecipanti</td><td>${s.pax || '—'}</td></tr>
        <tr><td>Lingua</td><td>${esc(s.lingua)}</td></tr>
        <tr><td>Punto d'incontro</td><td>${esc(s.puntoIncontro || 'da definire')}</td></tr>
      </table>
      ${s.tappe?.length ? `<h4>Itinerario</h4><ol class="itin">${s.tappe.map(id => sito(id)).filter(Boolean).map(t => `<li>${esc(t.nome)} <span class="muted">(${t.zona}, ~${t.durata}')</span></li>`).join('')}</ol>` : ''}
    </section>
    <section>
      <table class="tot doc-tot">
        <tr><td>Servizio guida – ${s.durata === 'intera' ? 'giornata intera' : 'mezza giornata'}</td><td>${eur(c.base)}</td></tr>
        ${c.extra ? `<tr><td>Ore aggiuntive (${s.oreExtra})</td><td>${eur(c.extra)}</td></tr>` : ''}
        ${c.lingua ? `<tr><td>Supplemento lingua ${esc(s.lingua)}</td><td>${eur(c.lingua)}</td></tr>` : ''}
        ${c.festivo ? `<tr><td>Maggiorazione festiva</td><td>${eur(c.festivo)}</td></tr>` : ''}
        ${s.isPenale ? `<tr><td>Applicazione penale cancellazione (${c.pctPenale}%)</td><td>${eur(c.guida - c.guidaPiena)}</td></tr>` : ''}
        ${c.whispers ? `<tr><td>Noleggio radioguide (whispers)</td><td>${eur(c.whispers)}</td></tr>` : ''}
        ${s.ingressiInclusi && !s.isPenale ? `<tr><td>Biglietti d'ingresso (${s.pax} pax)</td><td>${eur(c.ingressi)}</td></tr>` : ''}
        ${haPrezzoManuale(s) && num(s.prezzoManuale) !== c.calcolato ? `<tr><td>Adeguamento prezzo concordato</td><td>${eur(c.imponibile - c.calcolato)}</td></tr>` : ''}
        ${c.iva ? `<tr><td>IVA (${p.ivaPct || 22}%)</td><td>${eur(c.iva)}</td></tr>` : ''}
        ${c.bollo ? `<tr><td>Imposta di bollo virtuale</td><td>${eur(c.bollo)}</td></tr>` : ''}
        <tr class="big"><td>TOTALE</td><td>${eur(c.totale)}</td></tr>
        ${c.ritenuta ? `<tr><td>Ritenuta d'acconto (${p.ritenutaPct || 20}%)</td><td>−${eur(c.ritenuta)}</td></tr><tr class="big"><td>NETTO A PAGARE</td><td>${eur(c.netto)}</td></tr>` : ''}
      </table>
      <p class="small muted">${
        c.regime === 'forfettario'
          ? 'Operazione effettuata in franchigia da IVA / regime forfettario (art. 1, commi 54-89, L. 190/2014) – non soggetta a ritenuta d\'acconto.' + (c.imponibile > 77.47 ? ' Imposta di bollo da € 2,00 ove dovuta ai sensi del DPR 642/1972.' : '')
          : c.regime === 'ritenuta'
            ? 'Prestazione soggetta a ritenuta d\'acconto.' + (c.imponibile > 77.47 ? ' Imposta di bollo da € 2,00 ove dovuta.' : '')
            : 'Importi con IVA ordinaria come da riepilogo.'
      }</p>
    </section>
    <section class="small">
      <h4>Condizioni</h4>
      <p>${esc(p.condizioni).replace(/\n/g, '<br>')}</p>
      ${p.iban ? `<p>IBAN: <b>${esc(p.iban)}</b></p>` : ''}
    </section>
  </article>`;

  $('#btnCopia').addEventListener('click', async () => {
    const testo = [
      `Preventivo n. ${s.numPrev} – ${s.titolo || 'Visita guidata'}`,
      `📅 ${fmtData(s.data)}, ${s.ora}–${oraFine(s)}`,
      `👥 ${s.pax || '?'} pax · ${s.lingua}`,
      s.puntoIncontro ? `📍 Incontro: ${s.puntoIncontro}` : '',
      s.tappe?.length ? `🏛️ ${percorsoTesto(s)}` : '',
      `💶 Totale: ${eur(c.totale)}${s.ingressiInclusi ? ' (ingressi inclusi)' : ' (ingressi esclusi)'}`,
      '',
      p.nome ? `${p.nome}${p.telefono ? ' – ' + p.telefono : ''}` : ''
    ].filter((r, i, a) => r !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
    try { await navigator.clipboard.writeText(testo); toast('Testo copiato: incollalo su WhatsApp o nell\'email'); }
    catch { prompt('Copia il testo:', testo); }
  });
  $('#btnSegna')?.addEventListener('click', () => { s.stato = 'preventivata'; save(); toast('Segnato come preventivato'); render(); });
}

// ---------- Fattura di cortesia / Pro-forma stampabile ----------
function vFattura(id) {
  const s = db.servizi.find(x => x.id === id);
  if (!s) { app.innerHTML = '<p class="panel">Servizio non trovato.</p>'; return; }
  db.seqFatt ??= 1;
  const numBozza = () => s.numFattura || `${new Date().getFullYear()}/${String(db.seqFatt).padStart(3, '0')}`;
  const dataBozza = () => s.dataFattura || oggiISO();
  const assegnaProgressivo = () => {
    if (!s.numFattura) s.numFattura = `${new Date().getFullYear()}/${String(db.seqFatt++).padStart(3, '0')}`;
    if (!s.dataFattura) s.dataFattura = oggiISO();
  };
  const p = db.profilo, ag = agenzia(s.agenziaId), c = calcola(s);
  const speseTour = (s.tour?.spese || []).filter(x => num(x.importo) > 0);
  const totSpeseTour = speseTour.reduce((a, x) => a + num(x.importo), 0);
  const profiloIncompleto = !p.nome;
  const oggi = oggiISO();

  let tipoDoc = s.tipoFattura === 'proforma' ? 'proforma' : 'cortesia';
  let includiSpese = s.includiSpeseFattura === true && totSpeseTour > 0;

  const draw = () => {
    const numF = numBozza();
    const dataF = dataBozza();
    const scad = scadenzaPagamento({ ...s, dataFattura: dataF });
    const scaduta = Boolean(s.stato === 'fatturata' && scad && scad < oggi);
    const rimborso = includiSpese ? totSpeseTour : 0;
    const totDoc = c.totale + rimborso;
    const nettoDoc = c.netto + rimborso;
    const titoloDoc = tipoDoc === 'proforma' ? 'AVVISO DI PARCELLA / PRO-FORMA' : 'FATTURA DI CORTESIA';
    const causale = `${tipoDoc === 'proforma' ? 'Pro-forma' : 'Fattura'} n. ${numF} del ${fmtData(dataF)} - ${s.titolo || 'Servizio guida'}${s.rifAgenzia ? ' (rif. ' + s.rifAgenzia + ')' : ''}`;
    const descRiga = `Servizio di visita guidata del ${fmtData(s.data)} (${s.ora}–${oraFine(s)})${s.titolo ? ' – ' + s.titolo : ''}${s.pax ? `, ${s.pax} pax` : ''}${s.lingua ? `, lingua ${s.lingua}` : ''}${s.rifAgenzia ? ` [Rif. ${s.rifAgenzia}]` : ''}`;

    const testoEmail = () => [
      `Gentile ${ag?.referente || ag?.nome || 'Cliente'},`,
      '',
      `in allegato trasmettiamo ${tipoDoc === 'proforma' ? 'l\'avviso di parcella / pro-forma' : 'la copia di cortesia della fattura'} n. ${numF} del ${fmtData(dataF)} relativa al servizio del ${fmtData(s.data)}${s.rifAgenzia ? ' (Vs. rif. ' + s.rifAgenzia + ')' : ''}.`,
      tipoDoc === 'cortesia' ? 'La fattura elettronica ufficiale è stata / verrà trasmessa tramite Sistema di Interscambio (SDI).' : '',
      '',
      `Importo da corrispondere: ${eur(c.ritenuta ? nettoDoc : totDoc)}`,
      scad ? `Scadenza pagamento: ${fmtData(scad)}` : '',
      p.iban ? `IBAN: ${p.iban}` : '',
      `Causale: ${causale}`,
      '',
      'Cordiali saluti,',
      p.nome || '',
      p.telefono || ''
    ].filter((r, i, a) => r !== '' || (i > 0 && a[i - 1] !== '')).join('\n');

    const testoWa = () => [
      `🧾 ${tipoDoc === 'proforma' ? 'Pro-forma' : 'Fattura'} n. ${numF} del ${fmtData(dataF)}`,
      `📅 Servizio: ${fmtData(s.data)} – ${s.titolo || percorsoTesto(s) || 'Visita guidata'}${s.rifAgenzia ? ' (rif. ' + s.rifAgenzia + ')' : ''}`,
      `💶 Importo: ${eur(c.ritenuta ? nettoDoc : totDoc)}`,
      scad ? `⏳ Scadenza: ${fmtData(scad)}` : '',
      p.iban ? `🏦 IBAN: ${p.iban}` : '',
      `📝 Causale: ${causale}`,
      p.nome ? `\n${p.nome}` : ''
    ].filter(Boolean).join('\n');

    const testoSdi = () => [
      '=== DATI PER FATTURA ELETTRONICA (SDI) ===',
      `Numero: ${numF} | Data: ${dataF}`,
      `Cliente: ${ag?.nome || '—'}`,
      `P.IVA / SDI: ${ag?.piva || '—'}`,
      s.rifAgenzia ? `Rif. pratica / Ordine: ${s.rifAgenzia}` : '',
      '--- RIGA PRESTAZIONE ---',
      `Descrizione: ${descRiga}`,
      `Imponibile: ${c.imponibile.toFixed(2).replace('.', ',')} EUR`,
      c.regime === 'ordinario'
        ? `IVA ${c.ivaPct}%: ${c.iva.toFixed(2).replace('.', ',')} EUR`
        : (c.regime === 'forfettario' ? 'Natura IVA: N2.2 (Regime forfettario L. 190/2014)' : 'Natura IVA: N2.2 / Esente'),
      c.bollo ? `Bollo virtuale: 2,00 EUR (art. 6 DM 17/06/2014)` : '',
      c.ritenuta ? `Ritenuta d'acconto ${c.ritenutaPct}%: -${c.ritenuta.toFixed(2).replace('.', ',')} EUR` : '',
      ...(rimborso ? [
        '--- RIGA RIMBORSO SPESE (ART. 15) ---',
        `Descrizione: Rimborso spese anticipate documentate (${speseTour.map(x => x.desc).join(', ')})`,
        `Importo: ${rimborso.toFixed(2).replace('.', ',')} EUR | Natura IVA: N1 (escluso art. 15 DPR 633/72)`
      ] : []),
      '--- PAGAMENTO ---',
      `Totale documento: ${totDoc.toFixed(2).replace('.', ',')} EUR`,
      c.ritenuta ? `Netto a pagare: ${nettoDoc.toFixed(2).replace('.', ',')} EUR` : '',
      scad ? `Scadenza: ${scad}` : '',
      p.iban ? `IBAN: ${p.iban}` : ''
    ].filter(Boolean).join('\n');

    const testoSollecito = () => [
      `Gentile ${ag?.referente || ag?.nome || 'Cliente'},`,
      '',
      `con la presente segnaliamo cortesemente che risulta ancora in attesa di riscontro il pagamento della fattura n. ${numF} del ${fmtData(dataF)} (servizio del ${fmtData(s.data)}${s.rifAgenzia ? ', rif. ' + s.rifAgenzia : ''}), scaduta il ${fmtData(scad)}.`,
      '',
      `Importo dovuto: ${eur(c.ritenuta ? nettoDoc : totDoc)}`,
      p.iban ? `IBAN: ${p.iban}` : '',
      `Causale: ${causale}`,
      '',
      'Qualora il bonifico fosse già stato disposto, Vi preghiamo di non tenere conto della presente.',
      'Ringraziando per la collaborazione, porgiamo cordiali saluti.',
      p.nome || '',
      p.telefono || ''
    ].filter((r, i, a) => r !== '' || (i > 0 && a[i - 1] !== '')).join('\n');

    app.innerHTML = `
    <div class="panel no-print">
      <div class="row between">
        <a class="btn" href="#/servizio/${esc(s.id)}">← Torna al servizio</a>
        <div class="row wrap">
          <button type="button" class="btn primary" onclick="window.print()">🖨️ Stampa / Salva PDF</button>
          <button type="button" class="btn" id="btnFattSdi">📋 Copia dati per SDI</button>
          <a class="btn" id="btnFattMail" href="#">✉️ Apri Email pronta</a>
          ${ag?.telefono ? `<a class="btn" id="btnFattWa" target="_blank" rel="noopener" href="#">💬 Invia su WhatsApp</a>` : `<button type="button" class="btn" id="btnFattCopyWa">💬 Copia testo WhatsApp</button>`}
        </div>
      </div>
      <div class="row wrap" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);align-items:center">
        <label class="f" style="margin:0;min-width:190px"><span>Tipo documento</span>
          <select id="selTipoFatt">
            <option value="cortesia" ${tipoDoc === 'cortesia' ? 'selected' : ''}>Fattura di cortesia</option>
            <option value="proforma" ${tipoDoc === 'proforma' ? 'selected' : ''}>Avviso di parcella / Pro-forma</option>
          </select>
        </label>
        <label class="f" style="margin:0;min-width:130px"><span>N° fattura</span><input id="inpFattNum" value="${esc(numF)}"></label>
        <label class="f" style="margin:0;min-width:140px"><span>Data fattura</span><input id="inpFattData" type="date" value="${esc(dataF)}"></label>
        ${totSpeseTour > 0 ? `<label class="chk" style="margin:14px 0 0"><input type="checkbox" id="chkFattSpese" ${includiSpese ? 'checked' : ''}> Includi spese tour (${eur(totSpeseTour)}, art. 15)</label>` : ''}
        <span class="grow"></span>
        ${s.stato !== 'fatturata' && s.stato !== 'pagata' ? `<button type="button" class="btn" id="btnSegnaFatt">✔ Segna come Fatturata</button>` : ''}
        ${s.stato !== 'pagata' ? `<button type="button" class="btn primary" id="btnSegnaPag">💶 Segna come Pagata</button>` : `<span class="badge b-pagata">✔ Pagata${s.dataPagamento ? ' il ' + fmtData(s.dataPagamento) : ''}</span>`}
      </div>
    </div>

    ${scaduta ? `<div class="panel warnbox no-print row between">
      <span>⚠️ <b>Fattura scaduta il ${fmtData(scad)}</b> · Importo ${eur(c.ritenuta ? nettoDoc : totDoc)}</span>
      <div class="row wrap">
        ${ag?.email ? `<a class="btn primary small" id="btnSollMail" href="#">🔔 Sollecito via Email</a>` : ''}
        ${ag?.telefono ? `<a class="btn small" id="btnSollWa" target="_blank" rel="noopener" href="#">🔔 Sollecito WhatsApp</a>` : ''}
        <button type="button" class="btn small" id="btnSollCopy">📋 Copia sollecito</button>
      </div>
    </div>` : ''}

    ${profiloIncompleto ? '<div class="panel warnbox no-print">Compila il tuo <a href="#/impostazioni">profilo</a> per avere intestazione, P.IVA e IBAN nella fattura.</div>' : ''}

    <article class="doc">
      <header class="doc-h">
        <div>
          <h1>${esc(p.nome || 'Nome Guida')}</h1>
          <div>Guida turistica abilitata${p.tesserino ? ' · Tesserino n. ' + esc(p.tesserino) : ''}</div>
          <div>${[p.piva && 'P.IVA ' + esc(p.piva), p.cf && 'C.F. ' + esc(p.cf)].filter(Boolean).join(' · ')}</div>
          <div>${[esc(p.telefono), esc(p.email)].filter(Boolean).join(' · ')}</div>
        </div>
        <div class="right">
          <h2>${titoloDoc}</h2>
          <div>N. <b>${esc(numF)}</b></div>
          <div>del ${fmtData(dataF)}</div>
        </div>
      </header>
      <section class="doc-to">
        <div class="muted">Spett.le</div>
        <b>${esc(ag?.nome || '—')}</b>
        ${ag?.referente ? `<div>c.a. ${esc(ag.referente)}</div>` : ''}
        ${ag?.piva ? `<div>P.IVA / Cod. SDI: <b>${esc(ag.piva)}</b></div>` : ''}
        ${s.rifAgenzia ? `<div>Vs. rif.: ${esc(s.rifAgenzia)}</div>` : ''}
      </section>
      <section>
        <h3>Dettaglio prestazione</h3>
        <table class="kv">
          <tr><td>Servizio</td><td>${esc(s.titolo || 'Servizio di visita guidata')}</td></tr>
          <tr><td>Data e orario</td><td>${fmtData(s.data)} · ${esc(s.ora)}–${oraFine(s)} (${s.durata === 'intera' ? 'giornata intera' : 'mezza giornata'}${num(s.oreExtra) ? ` + ${s.oreExtra}h extra` : ''})</td></tr>
          <tr><td>Gruppo</td><td>${s.pax || '—'} pax · Lingua ${esc(s.lingua)}</td></tr>
          ${s.tappe?.length ? `<tr><td>Itinerario</td><td>${esc(percorsoTesto(s))}</td></tr>` : ''}
        </table>
      </section>
      <section>
        <table class="tot doc-tot">
          <tr><td>Servizio guida – ${s.durata === 'intera' ? 'giornata intera' : 'mezza giornata'}</td><td>${eur(c.base)}</td></tr>
          ${c.extra ? `<tr><td>Ore aggiuntive (${s.oreExtra})</td><td>${eur(c.extra)}</td></tr>` : ''}
          ${c.lingua ? `<tr><td>Supplemento lingua ${esc(s.lingua)}</td><td>${eur(c.lingua)}</td></tr>` : ''}
          ${c.festivo ? `<tr><td>Maggiorazione festiva</td><td>${eur(c.festivo)}</td></tr>` : ''}
          ${s.isPenale ? `<tr><td>Applicazione penale cancellazione (${c.pctPenale}%)</td><td>${eur(c.guida - c.guidaPiena)}</td></tr>` : ''}
          ${c.whispers ? `<tr><td>Noleggio radioguide (whispers)</td><td>${eur(c.whispers)}</td></tr>` : ''}
          ${s.ingressiInclusi && !s.isPenale ? `<tr><td>Biglietti d'ingresso (${s.pax} pax)</td><td>${eur(c.ingressi)}</td></tr>` : ''}
          ${haPrezzoManuale(s) && num(s.prezzoManuale) !== c.calcolato ? `<tr><td>Adeguamento prezzo concordato</td><td>${eur(c.imponibile - c.calcolato)}</td></tr>` : ''}
          ${c.iva ? `<tr><td>IVA (${c.ivaPct}%)</td><td>${eur(c.iva)}</td></tr>` : ''}
          ${c.bollo ? `<tr><td>Imposta di bollo virtuale</td><td>${eur(c.bollo)}</td></tr>` : ''}
          ${includiSpese ? speseTour.map(x => `<tr><td>Rimborso spese anticipate (art. 15 DPR 633/72): ${esc(x.desc)}</td><td>${eur(x.importo)}</td></tr>`).join('') : ''}
          <tr class="big"><td>TOTALE DOCUMENTO</td><td>${eur(totDoc)}</td></tr>
          ${c.ritenuta ? `<tr><td>Ritenuta d'acconto (${c.ritenutaPct}%)</td><td>−${eur(c.ritenuta)}</td></tr><tr class="big"><td>NETTO A PAGARE</td><td>${eur(nettoDoc)}</td></tr>` : ''}
        </table>
        <p class="small muted">${
          c.regime === 'forfettario'
            ? 'Operazione effettuata ai sensi dell\'art. 1, commi 54-89, L. 190/2014 (Regime forfettario) – franchigia da IVA e non soggetta a ritenuta d\'acconto.' + (c.imponibile > 77.47 ? ' Imposta di bollo da € 2,00 assolta in modo virtuale ai sensi del DM 17/06/2014.' : '')
            : c.regime === 'ritenuta'
              ? 'Prestazione soggetta a ritenuta d\'acconto.' + (c.imponibile > 77.47 ? ' Imposta di bollo da € 2,00 ove dovuta.' : '')
              : 'Importi con IVA ordinaria come da riepilogo.'
        }</p>
        <p class="small muted">${tipoDoc === 'proforma'
          ? 'Il presente documento non costituisce fattura fiscale ai sensi dell\'art. 21 DPR 633/72. La fattura elettronica verrà emessa al ricevimento del pagamento.'
          : 'Copia di cortesia priva di valenza fiscale ai sensi dell\'art. 21 DPR 633/72. L\'originale elettronico è trasmesso tramite Sistema di Interscambio (SDI).'
        }</p>
      </section>
      <section class="small" style="margin-top:14px;padding-top:10px;border-top:1px solid var(--line)">
        <h4>Modalità di pagamento</h4>
        ${scad ? `<div>Scadenza pagamento: <b>${fmtData(scad)}</b></div>` : ''}
        ${p.iban ? `<div>Bonifico bancario su IBAN: <b>${esc(p.iban)}</b>${p.nome ? ` (Intestato a ${esc(p.nome)})` : ''}</div>` : ''}
        <div>Causale consigliata: <b>${esc(causale)}</b></div>
      </section>
    </article>`;

    $('#selTipoFatt').onchange = e => { tipoDoc = e.target.value; s.tipoFattura = tipoDoc; save(); draw(); };
    $('#inpFattNum').onchange = e => { s.numFattura = e.target.value.trim(); save(); draw(); };
    $('#inpFattData').onchange = e => { s.dataFattura = e.target.value; save(); draw(); };
    $('#chkFattSpese')?.addEventListener('change', e => { includiSpese = e.target.checked; s.includiSpeseFattura = includiSpese; save(); draw(); });

    $('#btnFattSdi').onclick = async () => {
      const t = testoSdi();
      try { await navigator.clipboard.writeText(t); toast('📋 Dati SDI copiati negli appunti'); }
      catch { prompt('Copia i dati SDI:', t); }
    };
    $('#btnFattMail').onclick = e => {
      const subj = `${tipoDoc === 'proforma' ? 'Avviso di parcella' : 'Fattura di cortesia'} n. ${numF} – ${s.titolo || 'Servizio guida'} ${fmtData(s.data)}`;
      e.currentTarget.href = `mailto:${String(ag?.email || '').trim()}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(testoEmail())}`;
    };
    $('#btnFattWa')?.addEventListener('click', e => {
      e.currentTarget.href = waLink(ag.telefono, testoWa());
    });
    $('#btnFattCopyWa')?.addEventListener('click', async () => {
      const t = testoWa();
      try { await navigator.clipboard.writeText(t); toast('💬 Testo copiato per WhatsApp'); }
      catch { prompt('Copia il testo:', t); }
    });
    $('#btnSegnaFatt')?.addEventListener('click', () => {
      assegnaProgressivo();
      s.stato = 'fatturata';
      s.aggiornato = new Date().toISOString();
      if (save() === false) return;
      toast('Segnato come Fatturata ✔'); draw();
    });
    $('#btnSegnaPag')?.addEventListener('click', () => {
      assegnaProgressivo();
      s.stato = 'pagata';
      if (!s.dataPagamento) s.dataPagamento = oggiISO();
      s.aggiornato = new Date().toISOString();
      if (save() === false) return;
      toast('Segnato come Pagata 💶'); draw();
    });
    $('#btnSollMail')?.addEventListener('click', e => {
      const subj = `Sollecito cortese pagamento fattura n. ${numF} del ${fmtData(dataF)}`;
      e.currentTarget.href = `mailto:${String(ag.email || '').trim()}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(testoSollecito())}`;
    });
    $('#btnSollWa')?.addEventListener('click', e => {
      e.currentTarget.href = waLink(ag.telefono, testoSollecito());
    });
    $('#btnSollCopy')?.addEventListener('click', async () => {
      const t = testoSollecito();
      try { await navigator.clipboard.writeText(t); toast('🔔 Testo sollecito copiato'); }
      catch { prompt('Copia il sollecito:', t); }
    });
  };
  draw();
}

// ---------- Agenda mensile ----------
function vAgenda(p) {
  let [y, m] = String(p || oggiISO().slice(0, 7)).split('-').map(Number);
  if (!Number.isInteger(y) || y < 1900 || y > 2200 || !Number.isInteger(m) || m < 1 || m > 12) {
    [y, m] = oggiISO().slice(0, 7).split('-').map(Number);
  }
  const first = new Date(y, m - 1, 1);
  const start = (first.getDay() + 6) % 7; // lunedì = 0
  const giorni = new Date(y, m, 0).getDate();
  const prev = iso(new Date(y, m - 2, 1)).slice(0, 7), next = iso(new Date(y, m, 1)).slice(0, 7);
  const oggi = oggiISO();
  const mese = first.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const mesePrefix = `${y}-${String(m).padStart(2, '0')}`;
  const delMese = db.servizi.filter(s => s.data?.startsWith(mesePrefix) && attivo(s));
  const confermati = delMese.filter(s => s.stato !== 'nuova' && s.stato !== 'preventivata');
  const totMese = confermati.reduce((a, s) => a + calcola(s).totale, 0);

  let celle = '';
  for (let i = 0; i < start; i++) celle += '<div class="cell empty"></div>';
  for (let d = 1; d <= giorni; d++) {
    const ds = `${mesePrefix}-${String(d).padStart(2, '0')}`;
    const sv = db.servizi.filter(s => s.data === ds && attivo(s)).sort(ordinaPerData);
    celle += `<div class="cell ${ds === oggi ? 'today' : ''} ${sv.some(s => conflitti(s).length) ? 'conf' : ''}">
      <div class="dnum">${d}</div>
      ${sv.map(s => `<a class="ev b-${esc(s.stato)}" href="#/servizio/${esc(s.id)}" title="${esc(statoLabel(s.stato))}">${esc(s.ora)} ${esc(agenzia(s.agenziaId)?.nome || '')}</a>`).join('')}
    </div>`;
  }
  app.innerHTML = `
  <section class="panel">
    <div class="row between">
      <a class="btn" href="#/agenda/${prev}">‹</a>
      <h2 class="cap">${mese}</h2>
      <a class="btn" href="#/agenda/${next}">›</a>
    </div>
    <p class="muted center">${delMese.length} servizi nel mese · ${confermati.length} confermati/svolti · ${eur(totMese)}</p>
    <div class="cal">
      ${['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map(g => `<div class="dow">${g}</div>`).join('')}
      ${celle}
    </div>
    <div class="legend">${STATI.filter(s => s.k !== 'annullata').map(s => `<span class="ev b-${s.k}">${s.l}</span>`).join('')}</div>
  </section>`;
}

// ---------- Agenzie ----------
function vAgenzie() {
  const righe = db.agenzie.map(a => {
    const sv = db.servizi.filter(s => s.agenziaId === a.id && attivo(s));
    const svCont = db.servizi.filter(s => s.agenziaId === a.id && validoContabile(s));
    const fatt = svCont.filter(s => ['fatturata', 'pagata'].includes(s.stato)).reduce((t, s) => t + calcola(s).totale, 0);
    const daInc = svCont.filter(s => s.stato === 'fatturata').reduce((t, s) => t + calcola(s).totale, 0);
    const tar = Object.entries(a.tariffe || {}).filter(([, v]) => v !== '' && v != null);
    return `<div class="card">
      <div class="card-h"><strong>${esc(a.nome)}</strong><button class="btn small" data-edit="${esc(a.id)}">Modifica</button></div>
      <div class="muted">${[esc(a.referente), esc(a.telefono), esc(a.email)].filter(Boolean).join(' · ')}</div>
      <div>${sv.length} servizi · fatturato ${eur(fatt)} · <b>da incassare ${eur(daInc)}</b> · pagamento a ${numOr(a.giorniPagamento, numOr(db.profilo.giorniPagamento, 30))} gg</div>
      ${tar.length ? `<div class="small">Tariffe dedicate: ${tar.map(([k, v]) => `${esc(k)} ${k === 'festivoPct' ? esc(v) + '%' : eur(v)}`).join(', ')}</div>` : '<div class="small muted">Tariffe standard</div>'}
      ${a.note ? `<div class="small">${esc(a.note)}</div>` : ''}
      <div class="row"><a class="btn small" href="#/richieste/tutte" data-filtra="${esc(a.id)}">Vedi servizi</a></div>
    </div>`;
  }).join('');
  app.innerHTML = `
    <section class="panel">
      <div class="row between"><h2>Agenzie</h2><button class="btn primary" id="btnAddAg">+ Nuova agenzia</button></div>
      ${db.agenzie.length ? `<div class="cards">${righe}</div>` : '<p class="muted">Nessuna agenzia. Aggiungi quelle con cui lavori.</p>'}
    </section>`;
  $('#btnAddAg').addEventListener('click', () => modaleAgenzia(null, render));
  $$('[data-edit]').forEach(b => b.addEventListener('click', () => modaleAgenzia(b.dataset.edit, render)));
  $$('[data-filtra]').forEach(b => b.addEventListener('click', () => { filtroAgenziaPendente = b.dataset.filtra; }));
}

function modaleAgenzia(id, onSave) {
  const a = id ? structuredClone(agenzia(id)) : { id: uid(), nome: '', referente: '', telefono: '', email: '', piva: '', giorniPagamento: '', tariffe: {}, note: '' };
  const t = a.tariffe || {};
  const def = db.profilo.tariffe;
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <form id="fAgz" method="dialog">
      <h2>${id ? 'Modifica agenzia' : 'Nuova agenzia'}</h2>
      ${field('Nome agenzia *', inp('nome', a.nome, 'text', 'required autofocus'))}
      <div class="row wrap">
        ${field('Referente', inp('referente', a.referente), 'grow')}
        ${field('Telefono / WhatsApp', inp('telefono', a.telefono, 'tel'), 'grow')}
      </div>
      <div class="row wrap">
        ${field('Email', inp('email', a.email, 'email'), 'grow')}
        ${field('P.IVA / Cod. SDI', inp('piva', a.piva), 'grow')}
        ${field('Pagamento a (giorni)', inp('giorniPagamento', a.giorniPagamento, 'number', `min="0" placeholder="${db.profilo.giorniPagamento}"`))}
      </div>
      <fieldset><legend>Tariffe dedicate (vuoto = tariffa standard)</legend>
        <div class="row wrap">
          ${field('Mezza giornata €', inp('t_mezza', t.mezza, 'number', `step="0.01" placeholder="${def.mezza}"`))}
          ${field('Giornata intera €', inp('t_intera', t.intera, 'number', `step="0.01" placeholder="${def.intera}"`))}
          ${field('Ora extra €', inp('t_oraExtra', t.oraExtra, 'number', `step="0.01" placeholder="${def.oraExtra}"`))}
          ${field('Suppl. lingua €', inp('t_lingua', t.lingua, 'number', `step="0.01" placeholder="${def.lingua}"`))}
          ${field('Festivo %', inp('t_festivoPct', t.festivoPct, 'number', `step="1" placeholder="${def.festivoPct}"`))}
        </div>
      </fieldset>
      ${field('Note', ta('note', a.note, 2))}
      <div class="row actions">
        ${id ? '<button type="button" class="btn danger" id="btnDelAg">Elimina</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn" id="btnAnnulla">Annulla</button>
        <button type="submit" class="btn primary">Salva</button>
      </div>
    </form>`;
  dlg.showModal();
  $('#btnAnnulla').onclick = () => dlg.close();
  $('#btnDelAg')?.addEventListener('click', () => {
    const n = db.servizi.filter(s => s.agenziaId === id).length;
    if (n) { alert(`Non puoi eliminarla: ha ${n} servizi collegati.`); return; }
    if (!confirm('Eliminare questa agenzia?')) return;
    db.agenzie = db.agenzie.filter(x => x.id !== id); save(); dlg.close(); onSave?.();
  });
  $('#fAgz').addEventListener('submit', e => {
    e.preventDefault();
    const o = formData(e.target);
    const tariffe = {};
    for (const k of ['mezza', 'intera', 'oraExtra', 'lingua', 'festivoPct']) if (o['t_' + k] !== '') tariffe[k] = num(o['t_' + k]);
    const rec = { id: a.id, nome: o.nome.trim(), referente: o.referente, telefono: o.telefono, email: o.email, piva: o.piva, giorniPagamento: o.giorniPagamento === '' ? '' : num(o.giorniPagamento), tariffe, note: o.note };
    const i = db.agenzie.findIndex(x => x.id === a.id);
    if (i >= 0) db.agenzie[i] = rec; else db.agenzie.push(rec);
    db.agenzie.sort((x, y) => x.nome.localeCompare(y.nome));
    save(); dlg.close(); toast('Agenzia salvata');
    onSave?.(rec.id);
  });
}

// ---------- Siti ----------
function vSiti() {
  const zone = [...new Set(db.siti.map(x => x.zona))];
  db.pois ??= structuredClone(DEFAULT_POIS);
  app.innerHTML = `
  <section class="panel">
    <div class="row between"><h2>Siti e tappe</h2><button class="btn primary" id="btnAddSito">+ Nuovo sito</button></div>
    <p class="muted small">⚠️ Costi d'ingresso e giorni di chiusura sono da inserire/verificare: orari e tariffe cambiano spesso. La data dell'ultima modifica è mostrata accanto a ogni sito.</p>
    ${zone.map(z => `<h3>${esc(z)}</h3><div class="cards">${db.siti.filter(x => x.zona === z).map(t => {
      const u = safeUrl(t.url);
      const nTav = typeof tavoleDelSito === 'function' ? tavoleDelSito(t.id).length : 0;
      return `
      <div class="card">
        <div class="card-h">
          <strong>${t.coperto ? '🏛️' : '☀️'} ${esc(t.nome)}</strong>
          <div class="row">
            <button class="btn small" data-gal="${t.id}" title="Cartelletta tavole e immagini didattiche">🖼️${nTav ? ' ' + nTav : ''}</button>
            <button class="btn small" data-edit="${t.id}">Modifica</button>
          </div>
        </div>
        <div>${t.coperto ? 'Al coperto' : 'All\'aperto'} · ~${t.durata}' · ingresso ${num(t.costo) ? eur(t.costo) : '<span class="muted">n.d.</span>'} · ${(t.chiuso || []).length ? 'chiuso ' + t.chiuso.map(g => GIORNI[g]).join(', ') : '<span class="muted">nessun giorno fisso</span>'}</div>
        <div class="small">🕒 Feriali: <b>${esc(t.orariFeriali || 'sempre accessibile')}</b>${t.orariFestivi ? ` · Festivi: <b>${esc(t.orariFestivi)}</b>` : ''}</div>
        ${u ? `<div class="small">🌐 <a href="${esc(u)}" target="_blank" rel="noopener">${esc(dominioUrl(u))} – verifica orari e tariffe ↗</a></div>` : ''}
        ${t.note ? `<div class="small muted">${esc(t.note)}</div>` : ''}
        <div class="small muted">${t.verificato ? 'Verificato il ' + fmtData(t.verificato) : 'Mai verificato'}</div>
      </div>`;
    }).join('')}</div>`).join('')}
  </section>

  <section class="panel">
    <div class="row between">
      <h2>⭐ I miei punti di fiducia (POI fuori preventivo)</h2>
      <button class="btn primary" id="btnAddPoi">+ Nuovo POI</button>
    </div>
    <p class="muted small">Pasticcerie e bar fidati per la pausa, botteghe artigiane, punti ombra, fontanelle e belvedere: compaiono sulla tua mappa in Modalità Tour ma non entrano mai nei preventivi per le agenzie.</p>
    <div class="cards">
      ${db.pois.map(p => {
        const cat = POI_CATS[p.cat] || POI_CATS.altro;
        return `<div class="card">
          <div class="card-h">
            <strong>${cat.ico} ${esc(p.nome)}</strong>
            <button class="btn small" data-editpoi="${p.id}">Modifica</button>
          </div>
          <div class="small">${esc(p.zona)} · ${esc(cat.l)}</div>
          ${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ''}
          ${p.lat != null ? `<div class="small"><a href="${esc(urlMappaSmart(p.lat, p.lng, p.nome))}" target="_blank" rel="noopener">🗺️ Apri mappa ↗</a></div>` : ''}
        </div>`;
      }).join('')}
    </div>
  </section>`;
  $('#btnAddSito').addEventListener('click', () => modaleSito(null));
  $$('[data-edit]').forEach(b => b.addEventListener('click', () => modaleSito(b.dataset.edit)));
  $$('[data-gal]').forEach(b => b.addEventListener('click', () => apriCartelletta(b.dataset.gal)));
  $('#btnAddPoi').addEventListener('click', () => modalePoi(null, render));
  $$('[data-editpoi]').forEach(b => b.addEventListener('click', () => modalePoi(b.dataset.editpoi, render)));
}

function modaleSito(id) {
  const t = id ? structuredClone(sito(id)) : { id: uid(), zona: 'Palermo', nome: '', durata: 30, costo: 0, coperto: true, url: '', orariFeriali: '', orariFestivi: '', lat: '', lng: '', chiuso: [], note: '' };
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <form id="fSito">
      <h2>${id ? 'Modifica sito' : 'Nuovo sito'}</h2>
      ${field('Nome *', inp('nome', t.nome, 'text', 'required'))}
      <div class="row wrap">
        ${field('Zona', inp('zona', t.zona, 'text', 'list="zone"'))}
        <datalist id="zone">${[...new Set(db.siti.map(x => x.zona))].map(z => `<option value="${esc(z)}">`).join('')}</datalist>
        ${field('Durata visita (min)', inp('durata', t.durata, 'number', 'min="0"'))}
        ${field('Ingresso a persona €', inp('costo', t.costo, 'number', 'step="0.01" min="0"'))}
      </div>
      <div class="row wrap">
        ${field('Orario feriale Lun–Sab (es. 09:00-13:00, 15:30-18:30)', inp('orariFeriali', t.orariFeriali, 'text', 'placeholder="vuoto = sempre accessibile"'), 'grow')}
        ${field('Orario domenica e festivi', inp('orariFestivi', t.orariFestivi, 'text', 'placeholder="vuoto = come feriale, o \'chiuso\'"'), 'grow')}
      </div>
      ${field('Sito web ufficiale (per verificare orari, chiusure e biglietteria)', `<div class="row"><input name="url" id="inpSitoUrl" type="url" value="${esc(t.url || '')}" placeholder="https://..."><button type="button" class="btn small" id="btnApriUrlSito">🌐 Apri ↗</button></div>`)}
      <div class="row wrap">
        ${field('Latitudine GPS', inp('lat', t.lat ?? '', 'number', 'step="any" placeholder="38.1157"'))}
        ${field('Longitudine GPS', inp('lng', t.lng ?? '', 'number', 'step="any" placeholder="13.3614"'))}
        <button type="button" class="btn small" id="btnGeoSito" style="margin-bottom:10px">📍 Cerca coordinate dal nome</button>
      </div>
      ${chk('coperto', t.coperto !== false, '🏛️ Sito al coperto (idoneo come alternativa in caso di pioggia/maltempo)')}
      <fieldset><legend>Chiuso di solito il</legend>
        ${[1, 2, 3, 4, 5, 6, 0].map(g => `<label class="chk inline"><input type="checkbox" data-g="${g}" ${(t.chiuso || []).includes(g) ? 'checked' : ''}> ${GIORNI[g]}</label>`).join('')}
      </fieldset>
      ${field('Note operative (prenotazioni, accessibilità, bagni, parcheggio bus…)', ta('note', t.note, 3))}
      <div class="row actions">
        ${id ? '<button type="button" class="btn danger" id="btnDelSito">Elimina</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn" id="btnAnnulla">Annulla</button>
        <button type="submit" class="btn primary">Salva (segna come verificato oggi)</button>
      </div>
    </form>`;
  dlg.showModal();
  $('#btnAnnulla').onclick = () => dlg.close();
  $('#btnApriUrlSito').onclick = () => {
    const u = safeUrl($('#inpSitoUrl').value);
    if (!u) { toast('Inserisci prima un indirizzo web valido'); return; }
    window.open(u, '_blank', 'noopener');
  };
  $('#btnGeoSito').onclick = async () => {
    const f = $('#fSito');
    const nome = f.elements['nome'].value.trim();
    const zona = f.elements['zona'].value.trim() || 'Palermo';
    if (!nome) { toast('Scrivi prima il nome del sito'); return; }
    try {
      toast('📍 Ricerca coordinate…');
      const g = await geocodificaIndirizzo(nome, zona);
      f.elements['lat'].value = g.lat.toFixed(5);
      f.elements['lng'].value = g.lng.toFixed(5);
      toast('📍 Coordinate trovate');
    } catch (e) {
      alert(e.message);
    }
  };
  $('#btnDelSito')?.addEventListener('click', () => {
    if (db.servizi.some(s => (s.tappe || []).includes(id)) && !confirm('Il sito è usato in alcuni servizi. Eliminarlo comunque? Verrà rimosso anche dai loro itinerari.')) return;
    const st = sito(id);
    (st?.tavole || []).forEach(tv => { if (tv.mediaId && typeof idbEliminaMedia === 'function') idbEliminaMedia(tv.mediaId); });
    db.siti = db.siti.filter(x => x.id !== id);
    db.servizi.forEach(s => {
      if (!(s.tappe || []).includes(id)) return;
      const vecchie = [...s.tappe];
      s.tappe = vecchie.filter(x => x !== id);
      if (s.tour?.tappe) {
        const nuovoMappa = {};
        let k2 = 0;
        vecchie.forEach((x, k) => { if (x === id) return; if (s.tour.tappe[k]) nuovoMappa[k2] = s.tour.tappe[k]; k2++; });
        s.tour.tappe = nuovoMappa;
      }
      if (s.slots) delete s.slots[id];
      if (Array.isArray(s.tappePrePioggia)) s.tappePrePioggia = s.tappePrePioggia.filter(x => x !== id);
    });
    (db.pacchetti || []).forEach(pk => { pk.tappe = (pk.tappe || []).filter(x => x !== id); });
    save(); dlg.close(); render();
  });
  $('#fSito').addEventListener('submit', e => {
    e.preventDefault();
    const o = formData(e.target);
    const rec = {
      ...t,
      nome: o.nome.trim(),
      zona: o.zona.trim() || 'Altro',
      durata: num(o.durata),
      costo: num(o.costo),
      coperto: !!o.coperto,
      url: safeUrl(o.url),
      orariFeriali: o.orariFeriali.trim(),
      orariFestivi: o.orariFestivi.trim(),
      lat: o.lat === '' ? undefined : num(o.lat),
      lng: o.lng === '' ? undefined : num(o.lng),
      note: o.note,
      chiuso: $$('[data-g]', e.target).filter(c => c.checked).map(c => Number(c.dataset.g)),
      verificato: oggiISO()
    };
    const i = db.siti.findIndex(x => x.id === t.id);
    if (i >= 0) db.siti[i] = rec; else db.siti.push(rec);
    save(); dlg.close(); toast('Sito salvato'); render();
  });
}

// ---------- Profilo e dati ----------
function vImpostazioni() {
  const p = db.profilo, t = p.tariffe;
  const baseModelli = secrets.geminiModelsCache?.length ? secrets.geminiModelsCache : DEFAULT_GEMINI_MODELS;
  const curMod = secrets.geminiModel || 'gemini-2.5-flash';
  const gemOpts = baseModelli.some(m => m.id === curMod)
    ? baseModelli.map(m => [m.id, m.label])
    : [[curMod, curMod], ...baseModelli.map(m => [m.id, m.label])];
  app.innerHTML = `
  <form id="fProf" class="panel">
    <h2>Il mio profilo (intestazione preventivi)</h2>
    <div class="row wrap">
      ${field('Nome e cognome', inp('nome', p.nome), 'grow')}
      ${field('N° tesserino guida', inp('tesserino', p.tesserino))}
    </div>
    <div class="row wrap">
      ${field('P.IVA', inp('piva', p.piva))}
      ${field('Codice fiscale', inp('cf', p.cf))}
      ${field('Telefono', inp('telefono', p.telefono, 'tel'))}
      ${field('Email', inp('email', p.email, 'email'), 'grow')}
    </div>
    ${field('IBAN', inp('iban', p.iban))}
    <h3>Regime fiscale e bollo</h3>
    <div class="row wrap">
      ${field('Regime fiscale', sel('regimeFiscale', p.regimeFiscale || 'forfettario', [
        ['forfettario', 'Forfettario / Esente IVA (nessuna IVA né ritenuta)'],
        ['ritenuta', 'Con ritenuta d\'acconto (es. 20%)'],
        ['ordinario', 'Ordinario con IVA']
      ]), 'grow')}
      ${field('IVA % (se ordinario)', inp('ivaPct', p.ivaPct ?? 22, 'number', 'step="1"'))}
      ${field('Ritenuta % (se applicata)', inp('ritenutaPct', p.ritenutaPct ?? 20, 'number', 'step="1"'))}
    </div>
    ${chk('bolloCliente', p.bolloCliente, '🧾 Addebita automaticamente la marca da bollo da 2,00 € per importi esenti IVA superiori a 77,47 €')}
    <h3>Tariffe standard</h3>
    <div class="row wrap">
      ${field('Mezza giornata €', inp('t_mezza', t.mezza, 'number', 'step="0.01"'))}
      ${field('Giornata intera €', inp('t_intera', t.intera, 'number', 'step="0.01"'))}
      ${field('Ora extra €', inp('t_oraExtra', t.oraExtra, 'number', 'step="0.01"'))}
      ${field('Suppl. lingua €', inp('t_lingua', t.lingua, 'number', 'step="0.01"'))}
      ${field('Festivo %', inp('t_festivoPct', t.festivoPct, 'number'))}
      ${field('Pagamento a (giorni)', inp('giorniPagamento', p.giorniPagamento, 'number'))}
      ${field('Minuti di spostamento tra tappe', inp('spostamento', p.spostamento, 'number', 'min="0"'))}
    </div>
    ${field('Condizioni riportate nel preventivo', ta('condizioni', p.condizioni, 4))}
    <button class="btn primary" type="submit">💾 Salva profilo</button>
  </form>

  <form id="fCloud" class="panel">
    <h2>☁️ Salvataggio Cloud e sincronizzazione PC ↔ Telefono (JSONBin.io)</h2>
    <p class="muted small">Permette di salvare automaticamente i dati online e ritrovarli sincronizzati sia sul computer sia sullo smartphone quando l'app è pubblicata su GitHub Pages. Se sei senza rete nei vicoli o nelle chiese, l'app continua a funzionare offline e invia le modifiche appena torna il segnale.</p>
    <ol class="small muted">
      <li>Registrati gratis su <a href="https://jsonbin.io/app/app/api-keys" target="_blank" rel="noopener"><b>jsonbin.io → API Keys</b></a> e copia la tua <b>X-Master-Key</b>.</li>
      <li>Incollala qui sotto e premi <b>"✨ Crea nuovo archivio (Bin)"</b>: verrà generato il tuo <b>Bin ID</b> personale.</li>
      <li>Sul secondo dispositivo (es. smartphone) incolla la stessa Master Key e lo stesso Bin ID, poi premi <b>"⬇️ Scarica da Cloud"</b>.</li>
    </ol>
    <div class="row wrap">
      ${field('JSONBin Master Key', `<div class="row"><input name="jsonbinKey" id="inpJbKey" type="password" value="${esc(secrets.jsonbinKey)}" placeholder="$2a$10$..." autocomplete="off"><button type="button" class="btn small" id="toggleJbKey" title="Mostra/Nascondi">👁️</button></div>`, 'grow')}
      ${field('Bin ID (archivio dati)', `<input name="jsonbinBinId" id="inpJbBin" value="${esc(secrets.jsonbinBinId)}" placeholder="es. 6745a1b2e41b4d34e45...">`, 'grow')}
    </div>
    ${chk('autoSync', secrets.autoSync, 'Sincronizza automaticamente ad ogni modifica')}
    <div class="row wrap actions">
      <button class="btn primary" type="submit">💾 Salva impostazioni Cloud</button>
      <button class="btn" type="button" id="btnJbCrea">✨ Crea nuovo archivio (Bin)</button>
      <button class="btn" type="button" id="btnJbPush" ${cloudAttivo() ? '' : 'disabled'}>⬆️ Invia ora al Cloud</button>
      <button class="btn" type="button" id="btnJbPull" ${cloudAttivo() ? '' : 'disabled'}>⬇️ Scarica da Cloud</button>
    </div>
    <p class="small muted">${secrets.lastSyncAt ? 'Ultima sincronizzazione: ' + new Date(secrets.lastSyncAt).toLocaleString('it-IT') : 'Nessuna sincronizzazione effettuata su questo dispositivo.'}</p>
  </form>

  <form id="fGemini" class="panel">
    <h2>✨ Assistente AI per l'itinerario e il gruppo (Google Gemini)</h2>
    <p class="muted small">Usa l'intelligenza artificiale di Google Gemini per preparare aneddoti storici, collegamenti con la cultura del gruppo, glossari in lingua, consigli per giornate di pioggia o rispondere al volo alle curiosità dei turisti.</p>
    <p class="small">🔑 <b>Come ottenere la chiave gratuita:</b> apri <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener"><b>Google AI Studio – Crea API Key (aistudio.google.com/apikey)</b></a> col tuo account Google, clicca su <b>"Create API key"</b> e incolla il codice qui sotto.</p>
    <div class="row wrap">
      ${field('Google Gemini API Key', `<div class="row"><input name="geminiKey" id="inpGemKey" type="password" value="${esc(secrets.geminiKey)}" placeholder="AIzaSy..." autocomplete="off"><button type="button" class="btn small" id="toggleGemKey" title="Mostra/Nascondi">👁️</button></div>`, 'grow')}
      ${field('Modello Gemini (si aggiorna anche in automatico se disabilitato)', `<div class="row">${sel('geminiModel', curMod, gemOpts)}<button type="button" class="btn small" id="btnGemModels" title="Scarica l'elenco aggiornato dei modelli attivi direttamente da Google">🔄 Aggiorna modelli</button></div>`, 'grow')}
    </div>
    <div class="row wrap actions">
      <button class="btn primary" type="submit">💾 Salva chiave Gemini</button>
      <button class="btn" type="button" id="btnGemTest">🧪 Testa connessione Gemini</button>
    </div>
    <p class="small muted">🔒 Sicurezza per GitHub: le tue chiavi JSONBin e Gemini vengono salvate esclusivamente nella memoria privata di questo browser (<code>localStorage</code>) e non vengono mai inserite nel codice pubblico o nei file di backup.</p>
  </form>

  <section class="panel">
    <h2>📖 Manuale d'uso e Guida alla pubblicazione su GitHub</h2>
    <p class="muted small">Consulta o scarica il manuale completo in PDF con le istruzioni passo-passo per pubblicare gratis GuidaPA su GitHub Pages, collegare JSONBin.io e Gemini AI, usare la Modalità Tour e il Piano Pioggia.</p>
    <div class="row wrap">
      <a class="btn primary" href="Manuale_Uso_GuidaPA.pdf" target="_blank" rel="noopener">📕 Apri / Scarica Manuale d'uso (PDF)</a>
      <a class="btn" href="manuale.html" target="_blank" rel="noopener">🖨️ Versione web stampabile</a>
    </div>
  </section>

  <section class="panel">
    <h2>Backup locale e aggiornamento app</h2>
    <p class="muted small">Oltre a JSONBin.io, è buona abitudine scaricare periodicamente una copia di sicurezza sul computer o su Google Drive.</p>
    <div class="row wrap">
      <button class="btn" id="btnExport">⬇️ Scarica backup (JSON)</button>
      <label class="btn">⬆️ Ripristina backup<input type="file" id="fileImport" accept=".json,application/json" hidden></label>
      <button class="btn" id="btnCsv">📊 Esporta servizi (Excel/CSV)</button>
      <button class="btn" type="button" id="btnForceUpdate">🔄 Aggiorna versione app</button>
      <button class="btn danger" id="btnReset">Cancella tutti i dati</button>
    </div>
    <p class="muted small">Versione app: <b>v24</b> · ${db.servizi.length} servizi · ${db.agenzie.length} agenzie · ${db.siti.length} siti</p>
  </section>`;

  $('#fProf').addEventListener('submit', e => {
    e.preventDefault();
    const o = formData(e.target);
    db.profilo = {
      ...p, nome: o.nome, tesserino: o.tesserino, piva: o.piva, cf: o.cf, telefono: o.telefono, email: o.email, iban: o.iban,
      regimeFiscale: o.regimeFiscale || 'forfettario', bolloCliente: !!o.bolloCliente,
      ivaPct: numOr(o.ivaPct, 22), ritenutaPct: numOr(o.ritenutaPct, 20),
      condizioni: o.condizioni, giorniPagamento: numOr(o.giorniPagamento, 30), spostamento: numOr(o.spostamento, 10),
      tariffe: { mezza: num(o.t_mezza), intera: num(o.t_intera), oraExtra: num(o.t_oraExtra), lingua: num(o.t_lingua), festivoPct: num(o.t_festivoPct) }
    };
    save(); toast('Profilo salvato');
  });

  const bindTogglePwd = (btnId, inpId) => {
    $(btnId).onclick = () => { const i = $(inpId); i.type = i.type === 'password' ? 'text' : 'password'; };
  };
  bindTogglePwd('#toggleJbKey', '#inpJbKey');
  bindTogglePwd('#toggleGemKey', '#inpGemKey');

  $('#fCloud').addEventListener('submit', e => {
    e.preventDefault();
    const o = formData(e.target);
    secrets.jsonbinKey = o.jsonbinKey.trim();
    secrets.jsonbinBinId = o.jsonbinBinId.trim();
    secrets.autoSync = !!o.autoSync;
    saveSecrets();
    toast('Impostazioni Cloud salvate');
    render();
  });
  $('#btnJbCrea').addEventListener('click', () => {
    secrets.jsonbinKey = $('#inpJbKey').value.trim();
    secrets.autoSync = $('#fCloud').elements.autoSync.checked;
    saveSecrets();
    jsonbinCreaBin();
  });
  $('#btnJbPush').addEventListener('click', () => {
    secrets.jsonbinKey = $('#inpJbKey').value.trim();
    secrets.jsonbinBinId = $('#inpJbBin').value.trim();
    saveSecrets();
    jsonbinPush();
  });
  $('#btnJbPull').addEventListener('click', () => {
    secrets.jsonbinKey = $('#inpJbKey').value.trim();
    secrets.jsonbinBinId = $('#inpJbBin').value.trim();
    saveSecrets();
    jsonbinPull();
  });

  $('#fGemini').addEventListener('submit', e => {
    e.preventDefault();
    const o = formData(e.target);
    secrets.geminiKey = o.geminiKey.trim();
    secrets.geminiModel = o.geminiModel.trim() || 'gemini-2.5-flash';
    saveSecrets();
    toast('Chiave Gemini salvata');
  });
  $('#btnGemModels').addEventListener('click', async () => {
    secrets.geminiKey = $('#inpGemKey').value.trim();
    saveSecrets();
    if (!geminiAttivo()) { alert('Inserisci prima la API Key di Google Gemini.'); return; }
    toast('Recupero modelli attivi da Google…');
    try {
      const lista = await caricaModelliGemini(secrets.geminiKey);
      if (!lista.some(m => m.id === secrets.geminiModel)) {
        secrets.geminiModel = scegliMigliorModelloGemini(lista) || lista[0].id;
        saveSecrets();
      }
      toast(`✅ Caricati ${lista.length} modelli attivi da Google`);
      render();
    } catch (err) {
      alert('Impossibile recuperare l\'elenco modelli:\n' + err.message);
    }
  });
  $('#btnGemTest').addEventListener('click', async () => {
    secrets.geminiKey = $('#inpGemKey').value.trim();
    secrets.geminiModel = $('#fGemini').elements.geminiModel.value.trim() || 'gemini-2.5-flash';
    saveSecrets();
    if (!geminiAttivo()) { alert('Inserisci prima la API Key di Google Gemini.'); return; }
    toast('Test connessione Gemini in corso…');
    try {
      const r = await chiamaGemini('Rispondi in una sola riga con un saluto cordiale in siciliano e italiano per una guida turistica di Palermo e Cefalù.');
      render();
      alert(`✅ Connessione riuscita (modello: ${secrets.geminiModel})!\n\n` + r);
    } catch (err) {
      alert('❌ Connessione non riuscita:\n' + err.message);
    }
  });
  $('#btnExport').addEventListener('click', async () => {
    const out = structuredClone(db);
    if (typeof idbEsportaTuttiMedia === 'function') {
      try {
        const media = await idbEsportaTuttiMedia();
        if (Object.keys(media).length) out._media = media;
      } catch {}
    }
    scarica(`guidapa-backup-${oggiISO()}.json`, JSON.stringify(out, null, 2), 'application/json');
  });
  $('#btnCsv').addEventListener('click', () => {
    const cols = ['Data', 'Ora', 'Fine', 'Agenzia', 'Rif', 'Stato', 'Pax', 'Lingua', 'Incontro', 'Itinerario', 'Totale', 'N. fattura', 'Data fattura', 'Scadenza', 'Incassato il'];
    const rows = [...db.servizi].sort(ordinaPerData).map(s => [s.data, s.ora, oraFine(s), agenzia(s.agenziaId)?.nome || '', s.rifAgenzia, statoLabel(s.stato), s.pax, s.lingua, s.puntoIncontro, s.titolo || percorsoTesto(s), calcola(s).totale.toFixed(2).replace('.', ','), s.numFattura, s.dataFattura, scadenzaPagamento(s), s.dataPagamento]);
    const csv = [cols, ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    scarica(`guidapa-servizi-${oggiISO()}.csv`, '\ufeff' + csv, 'text/csv');
  });
  $('#fileImport').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let d;
    try {
      d = JSON.parse(await f.text());
      if (!d || typeof d !== 'object' || !Array.isArray(d.servizi) || !Array.isArray(d.agenzie)) throw new Error('formato');
    } catch { alert('File non valido.'); return; }
    if (!confirm(`Ripristinare il backup? (${d.servizi.length} servizi, ${d.agenzie.length} agenzie) I dati attuali verranno sostituiti.`)) return;
    const media = d._media && typeof d._media === 'object' ? d._media : null;
    delete d._media;
    if (media && typeof idbImportaTuttiMedia === 'function') {
      const nonSalvati = await idbImportaTuttiMedia(media);
      // Se IndexedDB non è disponibile (es. apertura locale), riporta le immagini inline nella cartelletta
      if (nonSalvati.length) {
        (d.siti || []).forEach(st => (st.tavole || []).forEach(tv => {
          if (tv.mediaId && nonSalvati.includes(tv.mediaId) && media[tv.mediaId]) { tv.src = media[tv.mediaId]; delete tv.mediaId; }
        }));
      }
    }
    if (typeof fermaGeofenceTour === 'function') fermaGeofenceTour(true);
    db = migrate(d); save(); toast('Backup ripristinato'); render();
  });
  $('#btnForceUpdate').addEventListener('click', async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch {}
    toast('🔄 Ricaricamento ultima versione…');
    setTimeout(() => location.reload(), 250);
  });
  $('#btnReset').addEventListener('click', () => {
    if (!confirm('Cancellare TUTTI i dati su questo dispositivo? Scarica prima un backup!')) return;
    if (prompt('Scrivi CANCELLA per confermare') !== 'CANCELLA') return;
    if (typeof syncTimer !== 'undefined') clearTimeout(syncTimer);
    if (typeof fermaGeofenceTour === 'function') fermaGeofenceTour(true);
    if (typeof tourTimer !== 'undefined') clearInterval(tourTimer);
    const svuotaCloud = cloudAttivo() && confirm('Vuoi svuotare anche l\'archivio Cloud JSONBin?\n\nOK = cancella anche sul Cloud\nAnnulla = cancella SOLO su questo dispositivo (il Cloud resta intatto)');
    db = structuredClone(DEFAULT_DB);
    if (svuotaCloud) {
      save();
    } else {
      save({ skipCloud: true });
      if (cloudAttivo()) { secrets.autoSync = false; secrets.dirty = false; saveSecrets(); }
    }
    toast(svuotaCloud ? 'Dati cancellati (anche dal Cloud)' : 'Dati locali cancellati · sincronizzazione automatica sospesa');
    render();
  });
}

function scarica(nome, contenuto, tipo) {
  const url = URL.createObjectURL(new Blob([contenuto], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- Avvio ----------
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') e.target.close(); });
function mostraBannerAggiornamento(reg) {
  if (document.getElementById('updateBanner')) return;
  const bar = document.createElement('div');
  bar.id = 'updateBanner';
  bar.className = 'panel hint no-print';
  bar.style.cssText = 'max-width:1240px;margin:10px auto 0;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#fff8ec;border-left:5px solid var(--terra)';
  bar.innerHTML = `
    <span>🆕 <b>È disponibile una nuova versione di GuidaPA.</b></span>
    <div class="row">
      <button type="button" class="btn primary small" id="btnApplyUpdate">🔄 Aggiorna ora</button>
      <button type="button" class="btn small" id="btnDismissUpdate">Dopo</button>
    </div>`;
  const mainEl = document.getElementById('app');
  if (mainEl && mainEl.parentNode) mainEl.parentNode.insertBefore(bar, mainEl);
  else document.body.prepend(bar);

  document.getElementById('btnDismissUpdate').onclick = () => bar.remove();
  document.getElementById('btnApplyUpdate').onclick = () => {
    const btn = document.getElementById('btnApplyUpdate');
    btn.disabled = true;
    btn.textContent = '⏳ Aggiornamento…';
    if (reg?.waiting) {
      reg.waiting.postMessage('SKIP_WAITING');
    } else {
      location.reload();
    }
  };
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  let swReloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloading) return;
    swReloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    if (reg.waiting) mostraBannerAggiornamento(reg);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          mostraBannerAggiornamento(reg);
        }
      });
    });
    reg.update().catch(() => {});
  }).catch(() => {});
}
document.addEventListener('DOMContentLoaded', () => {
  $('#cloudBtn')?.addEventListener('click', async () => {
    if (!cloudAttivo()) { location.hash = '#/impostazioni'; toast('Configura qui JSONBin.io per il salvataggio Cloud'); return; }
    if (secrets.dirty) await jsonbinPush();
    else { const ok = await jsonbinPull({ auto: true }); if (ok) toast('☁️ Cloud verificato e aggiornato'); }
  });
  aggiornaBadgeCloud();
  render();
  if (!location.hash.startsWith('#/ospiti/') && cloudAttivo() && navigator.onLine) jsonbinPull({ auto: true });
});
