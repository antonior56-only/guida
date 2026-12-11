/* GuidaPA – Calcolo distanze dal punto d'incontro, verifica fasce orarie di apertura/chiusura
   e ottimizzazione intelligente dell'ordine delle tappe. */

const fmtOrario = m => {
  const mm = ((Math.round(m) % 1440) + 1440) % 1440;
  return String(Math.floor(mm / 60)).padStart(2, '0') + ':' + String(mm % 60).padStart(2, '0');
};

// ---------- Distanza geografica e tempi di spostamento ----------
function distanzaKm(a, b) {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s1 = Math.sin(dLat / 2), s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function stimaSpostamento(a, b) {
  const base = numOr(db.profilo?.spostamento, 10);
  const km = distanzaKm(a, b);
  if (km == null) return { min: base, mezzo: '🚶', km: null };
  if (km < 0.13) return { min: 3, mezzo: '🚶', km };
  if (km <= 2.3) {
    // Passo di gruppo turistico nel centro storico (~3.8 km/h con fattore tortuosità vicoli 1.35)
    return { min: Math.max(5, Math.round((km * 1.35 / 3.8) * 60)), mezzo: '🚶', km };
  }
  if (km <= 15) {
    // Trasferimento urbano/suburbano in bus/van (es. Palermo ↔ Monreale o Mondello) + salita/discesa gruppo
    return { min: Math.round(12 + (km * 1.3 / 32) * 60), mezzo: '🚌', km };
  }
  // Trasferimento extraurbano (es. Palermo ↔ Cefalù o Aeroporto)
  return { min: Math.round(15 + (km * 1.2 / 70) * 60), mezzo: '🚌', km };
}

// ---------- Risoluzione coordinate del Punto d'incontro ----------
function risolviPuntoIncontro(s) {
  const testo = String(s?.puntoIncontro || '').trim();
  if (s?.puntoCoords?.lat != null && s?.puntoCoords?.lng != null && (!s.puntoCoords.testo || s.puntoCoords.testo === testo)) {
    return { lat: Number(s.puntoCoords.lat), lng: Number(s.puntoCoords.lng), nome: testo || 'Punto d\'incontro', fonte: 'gps' };
  }
  if (!testo) return null;
  const low = testo.toLowerCase();

  // 1. Ricerca nei luoghi di incontro predefiniti
  const esatto = LUOGHI_INCONTRO.find(l => l.nome.toLowerCase() === low);
  if (esatto) return { ...esatto, fonte: 'predefinito' };

  const generico = /^(palermo|monreale|cefal[uù]|hotel|grand hotel|via|piazza|corso|stazione|porto|parcheggio|bus|centro|sicilia)$/i.test(low);
  if (low.length >= 4 && !generico) {
    const parziale = LUOGHI_INCONTRO.find(l => {
      const base = l.nome.toLowerCase().split('(')[0].trim();
      return low.includes(base) || (low.length >= 6 && l.nome.toLowerCase().includes(low));
    });
    if (parziale) return { ...parziale, fonte: 'predefinito' };
  }

  // 2. Parole chiave frequenti (aeroporto e Albero Falcone PRIMA di \bporto\b per evitare falsi positivi come "aeroPORTO")
  const alias = [
    [/\balbero\s+falcone\b|\bnotarbartolo\b/, 'Albero Falcone (Via Notarbartolo 23)'],
    [/\baeroporto\b|falcone[\s-]*borsellino|punta raisi|\bpmo\b/, 'Aeroporto Falcone-Borsellino'],
    [/\bporto\b|\bmarittima\b|crocier|\bmolo\b/, 'Porto di Palermo – Stazione Marittima'],
    [/\bpoliteama\b|ruggero settimo/, 'Piazza Politeama (Teatro Politeama)'],
    [/\bindipendenza\b/, 'Piazza Indipendenza (Palazzo dei Normanni)'],
    [/\bporta nuova\b/, 'Porta Nuova'],
    [/stazione centrale/, 'Stazione Centrale di Palermo'],
    [/des palmes/, 'Grand Hotel et Des Palmes'],
    [/villa igiea/, 'Grand Hotel Villa Igiea'],
    [/foro italico|piazza marina/, 'Piazza Marina / Foro Italico (parcheggio bus)'],
    [/piazza san domenico|\bsan domenico\b/, 'Piazza San Domenico (Via Roma)'],
    [/stazione.*cefal|cefal.*stazione/, 'Cefalù – Stazione Ferroviaria'],
    [/lungomare.*cefal|\bgiardina\b/, 'Cefalù – Lungomare Giardina (parcheggio bus)'],
    [/piazza garibaldi/, 'Cefalù – Piazza Garibaldi']
  ];
  for (const [re, target] of alias) {
    if (re.test(low)) {
      const m = LUOGHI_INCONTRO.find(l => l.nome === target);
      if (m) return { ...m, fonte: 'predefinito' };
    }
  }

  // 3. Ricerca tra i monumenti stessi (solo per input specifici >= 5 caratteri)
  if (low.length >= 5 && !generico) {
    const sitoMatch = db.siti.find(x => {
      if (x.lat == null) return false;
      const nomeL = x.nome.toLowerCase();
      const baseL = nomeL.split(/[–(]/)[0].trim();
      return nomeL === low || (baseL.length >= 5 && low.includes(baseL)) || (low.length >= 7 && nomeL.includes(low));
    });
    if (sitoMatch) return { lat: sitoMatch.lat, lng: sitoMatch.lng, nome: sitoMatch.nome, fonte: 'sito' };
  }

  return null;
}

const GEO_CACHE_KEY = 'guidapa_geo_v1';
async function geocodificaIndirizzo(testo, zonaDefault = 'Palermo') {
  const q = String(testo || '').trim();
  if (!q) throw new Error('Scrivi prima il luogo o l\'hotel nel campo Punto d\'incontro');
  const haCitta = /palermo|cefal|monreale|mondello|sicilia/i.test(q);
  const query = haCitta ? q : `${q}, ${zonaDefault}, Sicilia`;
  const key = query.toLowerCase();
  try {
    const cache = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}');
    if (cache[key]?.lat != null) return cache[key];
  } catch {}
  if (!navigator.onLine) throw new Error('Sei offline: scegli uno dei punti d\'incontro predefiniti oppure riprova con connessione attiva');
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=it&q=${encodeURIComponent(query)}`;
  let res;
  try {
    res = await fetchConTimeout(url, { headers: { 'Accept-Language': 'it' } }, 6000);
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Ricerca indirizzo troppo lenta (timeout): riprova o scegli un punto d\'incontro dall\'elenco.' : 'Errore di rete durante la ricerca indirizzo.');
  }
  if (!res.ok) throw new Error(`Servizio mappe temporaneamente occupato (${res.status}): riprova tra qualche secondo.`);
  const arr = await res.json().catch(() => []);
  if (!Array.isArray(arr) || !arr.length) throw new Error(`Indirizzo non trovato per "${q}". Prova a specificare anche la città (es. "${q}, Palermo").`);
  const out = { lat: Number(arr[0].lat), lng: Number(arr[0].lon), display: arr[0].display_name };
  try {
    const cache = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}');
    cache[key] = out;
    const ks = Object.keys(cache);
    if (ks.length > 40) delete cache[ks[0]];
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
  } catch {}
  return out;
}

// ---------- Analisi fasce orarie di apertura e chiusura ----------
function parseFasceOrarie(str) {
  const out = [];
  const re = /(\d{1,2})[:.](\d{2})\s*[-–/]\s*(\d{1,2})[:.](\d{2})/g;
  let m;
  while ((m = re.exec(String(str || '')))) {
    const h1 = Number(m[1]), m1 = Number(m[2]), h2 = Number(m[3]), m2 = Number(m[4]);
    if (h1 > 23 || m1 > 59 || h2 > 24 || m2 > 59 || (h2 === 24 && m2 > 0)) continue;
    const a = h1 * 60 + m1;
    let b = h2 * 60 + m2;
    if (h2 === 0 && m2 === 0) b = 1440;
    else if (b <= a) b += 1440; // fascia serale oltre la mezzanotte (es. 20:00-01:00)
    out.push([a, b]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

function fasceOrarieSito(st, dataISO, flagFestivo) {
  if (!st) return { statoGiorno: 'sempre', fasce: [[0, 1440]], testo: '' };
  if (dataISO) {
    const g = new Date(dataISO + 'T00:00').getDay();
    if ((st.chiuso || []).includes(g)) {
      return { statoGiorno: 'chiuso_giorno', fasce: [], testo: `Chiuso di ${GIORNI[g]}` };
    }
  }
  const isFest = Boolean(flagFestivo || isFestivoItaliano(dataISO));
  const rawFest = String(st.orariFestivi ?? '').trim();
  const rawFer = String(st.orariFeriali ?? '').trim();
  const raw = isFest && rawFest !== '' ? rawFest : rawFer;
  if (!raw) return { statoGiorno: 'sempre', fasce: [[0, 1440]], testo: 'Sempre accessibile' };
  if (/^chius/i.test(raw)) return { statoGiorno: 'chiuso_festivo', fasce: [], testo: isFest ? 'Chiuso nei festivi' : 'Chiuso' };
  const fasce = parseFasceOrarie(raw);
  if (!fasce.length) return { statoGiorno: 'sempre', fasce: [[0, 1440]], testo: raw };
  return { statoGiorno: 'fasce', fasce, testo: raw, isFest };
}

// ---------- Simulazione scaletta oraria del percorso ----------
function simulaScaletta(s, tappeIds) {
  const ids = tappeIds || s.tappe || [];
  const startCoord = risolviPuntoIncontro(s);
  let clock = minuti(s.ora || '09:00');
  let prevCoord = startCoord;
  let totSpost = 0;
  let totAttesa = 0;
  let violazioni = 0;
  let penalitaOrario = 0;
  let cambiZona = 0;
  let prevZona = null;

  const steps = ids.map((id, idx) => {
    const st = sito(id) || { id, nome: id, durata: 30, zona: '' };
    const dur = numOr(st.durata, 30);
    let sp = { min: 0, mezzo: '🚶', km: 0 };
    if (idx === 0) {
      if (prevCoord) {
        const d0 = distanzaKm(prevCoord, st);
        sp = d0 != null && d0 < 0.15 ? { min: 0, mezzo: '🚶', km: d0 } : stimaSpostamento(prevCoord, st);
      }
    } else {
      sp = stimaSpostamento(prevCoord, st);
    }
    totSpost += sp.min;
    if (prevZona && st.zona && st.zona !== prevZona) cambiZona++;
    if (st.zona) prevZona = st.zona;

    const arrivo = clock + sp.min;
    const info = fasceOrarieSito(st, s.data, s.festivo);
    const slot = s.slots?.[id] || null;
    let inizio = arrivo;
    let fine = inizio + dur;
    let esito = 'ok';
    let notaOrario = '';

    if (slot?.ora) {
      let slotMin = minuti(slot.ora);
      if (slotMin < minuti(s.ora || '09:00') - 60) slotMin += 1440;
      if (arrivo <= slotMin && (slotMin - arrivo) <= 45) {
        totAttesa += slotMin - arrivo;
        inizio = slotMin;
        fine = inizio + dur;
        esito = slotMin - arrivo > 15 ? 'attesa' : 'ok';
        notaOrario = `🎟️ Slot prenotato ${slot.ora}${slot.codice ? ' · Cod: ' + slot.codice : ''}`;
      } else if (arrivo < slotMin) {
        totAttesa += slotMin - arrivo;
        inizio = slotMin;
        fine = inizio + dur;
        esito = 'attesa';
        notaOrario = `⏳ Slot alle ${slot.ora} (anticipo ${slotMin - arrivo}')`;
      } else if (arrivo <= slotMin + 5) {
        const rit = arrivo - slotMin;
        inizio = arrivo;
        fine = inizio + dur;
        esito = 'attesa';
        penalitaOrario += rit * 40;
        notaOrario = `⚠️ Slot ${slot.ora}: arrivo al limite (${fmtOrario(arrivo)}, in ritardo di ${rit}')${slot.codice ? ' · Cod: ' + slot.codice : ''}`;
      } else {
        esito = 'fuori_orario';
        violazioni++;
        penalitaOrario += 120000 + (arrivo - slotMin) * 60;
        notaOrario = `⏰ Arrivo ${fmtOrario(arrivo)} oltre lo slot prenotato delle ${slot.ora}!`;
      }
    } else if (!info.fasce.length) {
      esito = 'chiuso';
      violazioni++;
      penalitaOrario += 100000;
      notaOrario = `🚫 ${info.testo}`;
    } else if (info.statoGiorno === 'fasce') {
      // Verifica se rientra in una fascia aperta
      const fasciaOk = info.fasce.find(([a, b]) => arrivo >= a && arrivo + dur <= b);
      if (fasciaOk) {
        const margine = fasciaOk[1] - (arrivo + dur);
        if (margine <= 15) notaOrario = `⚠️ Chiude alle ${fmtOrario(fasciaOk[1])} (margine ${margine}')`;
        else notaOrario = `✅ Aperto (${info.testo})`;
      } else {
        // Verifica se arriva poco prima dell'apertura (es. fine pausa pranzo entro 40 min)
        const prossima = info.fasce.find(([a, b]) => arrivo < a && (a - arrivo) <= 40 && (a + dur) <= b);
        if (prossima) {
          const att = prossima[0] - arrivo;
          totAttesa += att;
          inizio = prossima[0];
          fine = inizio + dur;
          esito = 'attesa';
          notaOrario = `⏳ Apre alle ${fmtOrario(prossima[0])} (attesa ${att}')`;
        } else {
          esito = 'fuori_orario';
          violazioni++;
          // Calcola di quanti minuti sfora per graduare il meno peggio se nessuna combinazione è perfetta
          const sforo = Math.min(...info.fasce.map(([a, b]) => (arrivo < a ? a - arrivo : Math.max(0, (arrivo + dur) - b))));
          penalitaOrario += 100000 + sforo * 50;
          notaOrario = `⏰ Fuori orario! Apertura: ${info.testo}`;
        }
      }
    }

    clock = fine;
    if (st.lat != null && st.lng != null) prevCoord = st;
    return { idx, id, st, spost: sp, arrivo, inizio, fine, esito, notaOrario, orariTesto: info.testo, slot };
  });

  const score = penalitaOrario + cambiZona * 90 + totSpost * 10 + totAttesa * 8;
  return { steps, startCoord, totSpost, totAttesa, fineTotale: clock, violazioni, score };
}

// ---------- Ottimizzazione ordine tappe (Branch-and-Bound esatto fino a 8 tappe) ----------
function ottimizzaOrdineTappe(s) {
  const tappe = [...(s.tappe || [])];
  if (tappe.length <= 1) return { ordine: tappe, simulazione: simulaScaletta(s, tappe), cambiato: false };

  const attualeSim = simulaScaletta(s, tappe);
  let bestOrdine = tappe;
  let bestScore = attualeSim.score;

  if (tappe.length <= 8) {
    // Ricerca esatta con potatura per garantire il percorso migliore per vicinanza + orari di apertura
    const n = tappe.length;
    const usati = new Array(n).fill(false);
    const corrente = [];

    const esplora = () => {
      if (corrente.length === n) {
        const sim = simulaScaletta(s, corrente);
        if (sim.score < bestScore - 0.5) {
          bestScore = sim.score;
          bestOrdine = [...corrente];
        }
        return;
      }
      // Valuta il parziale per potare subito rami già peggiori del miglior risultato trovato
      if (corrente.length >= 2) {
        const parz = simulaScaletta(s, corrente);
        if (parz.score >= bestScore) return;
      }
      for (let i = 0; i < n; i++) {
        if (usati[i]) continue;
        usati[i] = true;
        corrente.push(tappe[i]);
        esplora();
        corrente.pop();
        usati[i] = false;
      }
    };
    esplora();
  } else {
    // Per itinerari molto lunghi (>8 tappe): euristica greedy vicinanza + urgenza chiusura
    const restanti = [...tappe];
    const ord = [];
    while (restanti.length) {
      let bestIdx = 0, minCost = Infinity;
      for (let i = 0; i < restanti.length; i++) {
        const cand = [...ord, restanti[i]];
        const sim = simulaScaletta(s, cand);
        const st = sito(restanti[i]);
        const info = fasceOrarieSito(st, s.data, s.festivo);
        const primaChiusura = info.fasce.length ? info.fasce[0][1] : 1440;
        const urgenza = primaChiusura < 1440 ? (primaChiusura - sim.fineTotale) * 0.15 : 0;
        const c = sim.score + urgenza;
        if (c < minCost) { minCost = c; bestIdx = i; }
      }
      ord.push(restanti.splice(bestIdx, 1)[0]);
    }
    const simOrd = simulaScaletta(s, ord);
    if (simOrd.score < bestScore) bestOrdine = ord;
  }

  const cambiato = bestOrdine.some((id, i) => id !== tappe[i]);
  return { ordine: bestOrdine, simulazione: simulaScaletta(s, bestOrdine), prima: attualeSim, cambiato };
}

function urlGoogleMapsPercorso(s) {
  const tappe = (s.tappe || []).map(sito).filter(Boolean);
  if (!tappe.length) return '';
  const start = risolviPuntoIncontro(s);
  const ptObj = p => (p.lat != null && p.lng != null
    ? { str: `${p.lat},${p.lng}`, lat: p.lat, lng: p.lng }
    : { str: encodeURIComponent(`${p.nome}, ${p.zona || 'Sicilia'}`) });
  const grezzi = [
    ...(start ? [ptObj(start)] : (s.puntoIncontro ? [{ str: encodeURIComponent(s.puntoIncontro) }] : [])),
    ...tappe.map(ptObj)
  ];
  // Evita tappe consecutive identiche (es. punto d'incontro "Piazza Duomo" coincidente col 1° monumento "Duomo")
  const punti = grezzi.filter((p, i, a) => {
    if (i === 0) return true;
    const prev = a[i - 1];
    if (p.str === prev.str) return false;
    if (p.lat != null && prev.lat != null && (distanzaKm(prev, p) ?? 1) < 0.02) return false;
    return true;
  }).map(p => p.str);

  if (punti.length === 1) return `https://www.google.com/maps/search/?api=1&query=${punti[0]}`;
  const origin = punti[0];
  const destination = punti[punti.length - 1];
  const waypoints = punti.slice(1, -1).join('|');
  const zoneUniche = new Set(tappe.map(t => t.zona));
  const mode = zoneUniche.size > 1 ? 'driving' : 'walking';
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${waypoints ? '&waypoints=' + waypoints : ''}&travelmode=${mode}`;
}

// ---------- Calendario festività e Date Critiche Siciliane ----------
function calcolaPasquaISO(anno) {
  const a = anno % 19, b = Math.floor(anno / 100), c = anno % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31);
  const giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return `${anno}-${String(mese).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`;
}

const FESTIVI_FISSI = {
  '01-01': 'Capodanno',
  '01-06': 'Epifania',
  '04-25': 'Festa della Liberazione',
  '05-01': 'Festa dei Lavoratori',
  '06-02': 'Festa della Repubblica',
  '07-15': 'Santa Rosalia (Patrona di Palermo)',
  '08-15': 'Ferragosto',
  '11-01': 'Ognissanti',
  '12-08': 'Immacolata Concezione',
  '12-25': 'Natale',
  '12-26': 'Santo Stefano'
};

function isFestivoItaliano(dataISO) {
  if (!dataISO) return false;
  const d = new Date(dataISO + 'T00:00');
  if (d.getDay() === 0) return true;
  const mmdd = dataISO.slice(5);
  if (FESTIVI_FISSI[mmdd]) return true;
  const y = d.getFullYear();
  const pasqua = calcolaPasquaISO(y);
  const pasquetta = addDays(pasqua, 1);
  return dataISO === pasqua || dataISO === pasquetta;
}

function avvisiDataCritica(dataISO, tappeIds = []) {
  if (!dataISO) return [];
  const av = [];
  const d = new Date(dataISO + 'T00:00');
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate(), dow = d.getDay();
  const mmdd = dataISO.slice(5);
  const zone = new Set(tappeIds.map(id => sito(id)?.zona).filter(Boolean));

  // 1. Prima domenica del mese (musei regionali gratuiti)
  if (dow === 0 && day <= 7) {
    av.push('🎟️ <b>Prima domenica del mese</b>: ingresso gratuito nei siti della Regione Siciliana (Salinas, Abatellis, Mirto, Zisa, S. Giovanni degli Eremiti, Chiostro di Monreale) — prevedere possibili code e prenotazioni online sospese.');
  }
  // 2. Festino di Santa Rosalia (14-15 luglio) e 4 settembre
  if (mmdd === '07-14' || mmdd === '07-15') {
    av.push('🎉 <b>Festino di Santa Rosalia (14–15 luglio)</b>: Corso Vittorio Emanuele, Cattedrale, Quattro Canti e Foro Italico interessati da chiusure stradali, allestimenti, celebrazioni solenni e deviazioni bus.');
  }
  if (mmdd === '09-04') {
    av.push('🙏 <b>4 settembre – Santa Rosalia</b>: celebrazioni liturgiche e pellegrinaggio a Monte Pellegrino; verificare viabilità bus.');
  }
  // 3. Festa del SS. Salvatore a Cefalù (2-6 agosto)
  if (m === 8 && day >= 2 && day <= 6 && (!zone.size || zone.has('Cefalù'))) {
    av.push('🎉 <b>2–6 agosto – Festa del SS. Salvatore a Cefalù</b>: centro storico, Duomo e molo molto affollati (<i>\'Ntinna a mari</i> il 6 agosto), verificare parcheggi bus e orari funzioni.');
  }
  // 4. Settimana Santa e Pasqua
  const pasqua = calcolaPasquaISO(y);
  if (dataISO >= addDays(pasqua, -3) && dataISO <= addDays(pasqua, 1)) {
    av.push('✝️ <b>Settimana Santa / Pasqua</b>: processioni storiche (Venerdì Santo) e funzioni prolungate nelle chiese; verificare le fasce di visita turistica.');
  }
  // 5. Maratona di Palermo (terza domenica di novembre)
  if (m === 11 && dow === 0 && day >= 15 && day <= 21 && (!zone.size || zone.has('Palermo'))) {
    av.push('🏃 <b>Terza domenica di novembre (Maratona di Palermo)</b>: al mattino via Libertà, Politeama, Massimo, centro storico e Foro Italico chiusi al transito dei bus turistici!');
  }
  // 5b. Anniversari civili (23 maggio Capaci / 19 luglio Via D'Amelio) e Festa di Gibilmanna (1ª dom settembre)
  if ((mmdd === '05-23' || mmdd === '07-19') && (!zone.size || zone.has('Palermo'))) {
    av.push(`⚖️ <b>${mmdd === '05-23' ? '23 maggio – Giornata della Legalità (Anniversario Capaci)' : '19 luglio – Anniversario Via D\'Amelio'}</b>: cortei, delegazioni scolastiche e possibili chiusure/presidi in zona Albero Falcone, Via D\'Amelio, Kalsa e Corso V. Emanuele.`);
  }
  if (m === 9 && dow === 0 && day <= 7 && (!zone.size || zone.has('Cefalù'))) {
    av.push('🙏 <b>Prima domenica di settembre – Festa della Madonna di Gibilmanna</b>: intenso afflusso di pellegrini e regolamentazione traffico bus lungo la salita per Gibilmanna.');
  }
  // 6. Altre festività nazionali infrasettimanali
  if (dow !== 0 && FESTIVI_FISSI[mmdd] && mmdd !== '07-15') {
    av.push(`🇮🇹 <b>${FESTIVI_FISSI[mmdd]}</b>: giornata festiva — verificare riduzioni d'orario dei musei.`);
  }
  return av;
}

// ---------- Modalità Crociera ("Tutti a bordo") e Soglie Radioguide ----------
function calcolaRientroCrociera(s, puntoAttualeCoord = null) {
  const raw = String(s?.tuttiABordo || '').trim();
  if (!raw) return null;
  const porto = LUOGHI_INCONTRO.find(l => /porto di palermo/i.test(l.nome))
    || { lat: 38.1275, lng: 13.3635, nome: 'Porto di Palermo – Stazione Marittima' };
  const tappeValide = (s.tappe || []).map(sito).filter(Boolean);
  const origine = puntoAttualeCoord || (tappeValide.length ? tappeValide[tappeValide.length - 1] : risolviPuntoIncontro(s));
  const spost = origine ? stimaSpostamento(origine, porto) : { min: 20, mezzo: '🚌', km: null };
  const margineVarchi = Math.max(0, numOr(s.margineBordo, 20));
  let bordoMin = minuti(raw);
  if (bordoMin < minuti(s.ora || '09:00')) bordoMin += 1440;
  const arrivoPortoMax = bordoMin - margineVarchi;
  const partenzaMax = arrivoPortoMax - spost.min;
  return {
    tuttiABordo: raw,
    bordoMin,
    margineVarchi,
    spost,
    arrivoPortoMax,
    partenzaMax,
    origineNome: origine?.nome || 'ultima tappa'
  };
}

function avvisoObbligoWhispers(s) {
  if (!s || s.isPenale) return '';
  const pax = num(s.pax);
  if (pax < 10 || (s.whispers && s.whispers !== 'nessuno')) return '';
  const soglia10 = new Set(['monreale', 'normanni', 'cattedrale', 'duomocefalu']);
  const soglia15 = new Set(['martorana', 'gesu', 'santacaterina', 'sanlorenzo', 'santacita', 'cappuccini', 'abatellis', 'salinas']);
  const colpiti = (s.tappe || []).filter(id => (pax >= 10 && soglia10.has(id)) || (pax >= 15 && soglia15.has(id)));
  if (!colpiti.length) return '';
  const nomi = colpiti.map(id => sito(id)?.nome || id).join(', ');
  return `🎧 <b>Radioguide richieste (${pax} pax)</b>: auricolari obbligatori o richiesti per gruppi in <b>${esc(nomi)}</b> (attualmente impostate su "Non previste").`;
}
