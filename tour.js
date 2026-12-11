/* GuidaPA – Modalità Tour sul campo
   Schermata da usare durante la visita: tempi live, conta partecipanti, punto di ritrovo con QR,
   messaggi rapidi all'autista, spese, diario ed emergenze. Funziona offline (i link WhatsApp/mappe
   richiedono rete solo quando vengono aperti). */

let tourTimer = null;
let tourMapMountTimer = null;
let wakeLock = null;

// ---------- Utilità ----------
function telWa(t) {
  let d = String(t || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length <= 10 && d.startsWith('3')) d = '39' + d; // cellulare italiano senza prefisso
  return d;
}
const waLink = (tel, testo) => `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(testo)}`;
const telLink = t => `tel:${String(t || '').replace(/[^\d+]/g, '')}`;
const hhmm = v => { const d = new Date(v); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const minDa = (v, dataBaseISO) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return 0;
  if (dataBaseISO && typeof isRealDateISO === 'function' && isRealDateISO(dataBaseISO)) {
    const base = new Date(dataBaseISO + 'T00:00');
    const diff = Math.round((d - base) / 60000);
    if (Number.isFinite(diff) && diff >= -720 && diff <= 2880) return diff;
  }
  return d.getHours() * 60 + d.getMinutes();
};
const fmtMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const oraMin = dataBaseISO => minDa(new Date(), dataBaseISO);
const segno = m => (m > 0 ? '+' : m < 0 ? '−' : '±') + Math.abs(Math.round(m)) + "'";
const spostamento = () => numOr(db.profilo.spostamento, 10);

function qrSvg(text) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  for (const lvl of ['M', 'L']) {
    try {
      const q = qrcode(0, lvl);
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    } catch {}
  }
  return '<div class="warn small">QR troppo denso per questo contenuto: usa "Condividi testo" o accorcia le note.</div>';
}

function mapsUrl(r, zona) {
  if (r.coords) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.coords)}`;
  const luogo = r.luogo || '';
  const citta = /palermo|cefal|monreale|mondello/i.test(luogo) ? '' : ', ' + (zona || 'Palermo');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(luogo + citta)}`;
}

async function richiediWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } }
  catch { /* non supportato (es. file://): nessun problema */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && location.hash.startsWith('#/tour/')) richiediWakeLock(); });

// ---------- Modello ----------
function ensureTour(s) {
  s.tour ??= {};
  const T = s.tour;
  T.tappe ??= {};
  T.conta ??= 0;
  T.check ??= {};
  T.spese ??= [];
  T.log ??= [];
  T.raccolta ??= { luogo: '', ora: '', coords: '' };
  T.whispersOut ??= 0;
  T.whispersIn ??= 0;
  return T;
}

// Orari pianificati delle tappe (minuti dalla mezzanotte), con tempi reali di spostamento
function piano(s) {
  if (typeof simulaScaletta === 'function') {
    const sim = simulaScaletta(s, s.tappe);
    return sim.steps.map((x, i) => ({
      i, id: x.id, t: x.st, inizio: x.inizio, fine: x.fine, spost: x.spost, notaOrario: x.notaOrario,
      spostDopo: sim.steps[i + 1] ? sim.steps[i + 1].spost.min : 0
    }));
  }
  const sp = spostamento();
  let c = minuti(s.ora);
  return (s.tappe || []).map((id, i, a) => {
    const t = sito(id) || { nome: id, durata: 30, zona: '' };
    const p = { i, id, t, inizio: c, fine: c + num(t.durata), spostDopo: i < a.length - 1 ? sp : 0 };
    c = p.fine + sp;
    return p;
  });
}

// Previsione dell'orario di fine in base a quanto già svolto
function fineprevista(s) {
  const P = piano(s), T = s.tour, now = oraMin(s.data);
  if (!P.length) return intervallo(s)[1];
  const avviato = !!T.avviatoIl;
  let cursor = null;
  for (const p of P) {
    const r = T.tappe[p.i] || {};
    const dur = num(p.t.durata);
    const sp = p.spostDopo ?? spostamento();
    if (r.fine) cursor = minDa(r.fine, s.data) + sp;
    else if (r.inizio) cursor = Math.max(now, minDa(r.inizio, s.data) + dur) + sp;
    else {
      const slotOra = s.slots?.[p.id]?.ora;
      let slotMin = slotOra ? minuti(slotOra) : 0;
      if (slotOra && slotMin < minuti(s.ora || '09:00') - 60) slotMin += 1440;
      const start = Math.max(cursor ?? p.inizio, avviato ? now : 0, slotMin);
      cursor = start + dur + sp;
    }
  }
  return cursor;
}

function tappaCorrente(s) {
  const P = piano(s), T = s.tour;
  return P.find(p => T.tappe[p.i]?.inizio && !T.tappe[p.i]?.fine) || P.find(p => !T.tappe[p.i]?.inizio) || null;
}

function limiteMin(s) {
  const cr = typeof calcolaRientroCrociera === 'function' ? calcolaRientroCrociera(s) : null;
  if (cr) return cr.partenzaMax;
  if (!s.orarioLimite) return intervallo(s)[1];
  let l = minuti(s.orarioLimite);
  if (l < minuti(s.ora || '09:00')) l += 1440;
  return l;
}

function bannerHTML(s) {
  const T = s.tour;
  const fine = fineprevista(s);
  const curTappa = tappaCorrente(s)?.t || null;
  const cr = typeof calcolaRientroCrociera === 'function' ? calcolaRientroCrociera(s, curTappa) : null;
  const lim = cr ? cr.partenzaMax : limiteMin(s);
  const margine = lim - fine;
  const minAllaPartenza = cr ? Math.round(cr.partenzaMax - oraMin(s.data)) : null;
  let cls = margine < 0 ? 'bad' : margine < 15 ? 'mid' : 'good';
  if (cr && T.avviatoIl && !T.chiusoIl) {
    if (minAllaPartenza <= 30) cls = 'bad';
    else if (minAllaPartenza <= 45 && cls === 'good') cls = 'mid';
  }
  const stato = T.chiusoIl ? `🏁 Tour concluso alle ${hhmm(T.chiusoIl)}` : T.avviatoIl ? `In corso dalle ${hhmm(T.avviatoIl)}` : `Inizio previsto ${s.ora}`;
  const lblLim = cr ? 'partenza max Porto' : (s.orarioLimite ? 'limite rientro' : 'fine servizio');
  const rigaCrociera = cr && !T.chiusoIl
    ? `<div class="small" style="margin-top:3px">🚢 Tutti a bordo <b>${esc(cr.tuttiABordo)}</b> · Partenza max per Stazione Marittima <b>${fmtMin(cr.partenzaMax)}</b> (${cr.spost.mezzo} ~${cr.spost.min}' + ${cr.margineVarchi}' varchi)${T.avviatoIl ? ` · <b>${minAllaPartenza <= 0 ? '🚨 AVVIARSI SUBITO AL PORTO!' : minAllaPartenza <= 30 ? `⚠️ PARTENZA TRA ${minAllaPartenza}'` : minAllaPartenza <= 45 ? `⏳ partenza tra ${minAllaPartenza}'` : `tra ${minAllaPartenza}'`}</b>` : ''}</div>`
    : '';
  return `<div class="tb ${T.chiusoIl ? 'good' : cls}">
    <div>${stato}</div>
    ${T.chiusoIl ? '' : `<div><b>Fine prevista ${fmtMin(fine)}</b> · ${lblLim} ${fmtMin(lim)} <b>(${margine >= 0 ? 'margine ' + Math.round(margine) + "'" : 'RITARDO ' + Math.round(-margine) + "'"})</b></div>`}
    ${rigaCrociera}
  </div>`;
}

// ---------- Scelta del tour ----------
function vTourScelta() {
  const oggi = oggiISO();
  const att = db.servizi.filter(s => attivo(s) && !['pagata', 'fatturata'].includes(s.stato)).sort(ordinaPerData);
  const diOggi = att.filter(s => s.data === oggi);
  const prossimi = att.filter(s => s.data > oggi).slice(0, 6);
  const btn = s => `<a class="bigbtn" href="#/tour/${esc(s.id)}"><b>${s.data === oggi ? '' : fmtData(s.data) + ' · '}${esc(s.ora)} · ${esc(s.titolo || percorsoTesto(s) || 'Tour')}</b><span>${esc(agenzia(s.agenziaId)?.nome || '')} · ${s.pax || '?'} pax · ${esc(s.lingua)} · ${statoLabel(s.stato)}${s.tour?.chiusoIl ? ' · concluso' : s.tour?.avviatoIl ? ' · IN CORSO' : ''}</span></a>`;
  app.innerHTML = `
    <section class="panel"><h2>🚶 Tour di oggi</h2>${diOggi.length ? diOggi.map(btn).join('') : '<p class="muted">Nessun servizio oggi.</p>'}</section>
    <section class="panel"><h2>Prossimi</h2>${prossimi.length ? prossimi.map(btn).join('') : '<p class="muted">Nessun servizio in programma.</p>'}</section>`;
}

// ---------- Schermata tour ----------
function vTour(id) {
  clearInterval(tourTimer);
  clearTimeout(tourMapMountTimer);
  if (!id) return vTourScelta();
  const s = db.servizi.find(x => x.id === id);
  if (!s) { app.innerHTML = '<p class="panel">Servizio non trovato.</p>'; return; }
  const T = ensureTour(s);
  const P = piano(s);
  const ag = agenzia(s.agenziaId);
  const cur = tappaCorrente(s);
  const nomi = (s.nomi || '').split('\n').map(x => x.trim()).filter(Boolean);
  const nomeKey = (n, k) => `${k}__${n}`;
  const nomeChecked = (n, k) => Boolean(T.check[nomeKey(n, k)] ?? T.check[n]);
  const presenti = nomi.filter((n, k) => nomeChecked(n, k)).length;
  const pax = num(s.pax);
  const zona = cur?.t.zona || P[0]?.t.zona || 'Palermo';
  const R = T.raccolta;
  const totSpese = T.spese.reduce((a, x) => a + num(x.importo), 0);

  const rigaTappa = p => {
    const r = T.tappe[p.i] || {};
    const inCorso = r.inizio && !r.fine;
    const rit = r.inizio ? minDa(r.inizio, s.data) - p.inizio : null;
    const u = safeUrl(p.t.url);
    const slot = s.slots?.[p.id] || null;
    const nTav = typeof tavoleDelSito === 'function' ? tavoleDelSito(p.id).length : 0;
    return `<li class="tp ${inCorso ? 'now' : ''} ${r.fine ? 'done' : ''}">
      <div class="tp-h">
        <div><b>${p.t.coperto ? '🏛️' : '☀️'} ${p.i + 1}. ${esc(p.t.nome)}</b> <span class="small muted" data-dist-idx="${p.i}"></span> ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="small" title="Sito ufficiale (${esc(dominioUrl(u))})">🌐</a>` : ''}
          ${slot?.ora || slot?.codice ? `<div class="slot-badge">🎟️ ${slot.ora ? 'SLOT ' + esc(slot.ora) : 'Prenotazione'}${slot.codice ? ' · Cod: <b>' + esc(slot.codice) + '</b>' : ''}</div>` : ''}
          <div class="small muted">Previsto ${fmtMin(p.inizio)}–${fmtMin(p.fine)} (${p.t.durata}')</div>
          ${r.inizio ? `<div class="small">Effettivo ${hhmm(r.inizio)}${r.fine ? '–' + hhmm(r.fine) : ''} <span class="rit ${rit > 10 ? 'bad' : rit > 0 ? 'mid' : 'good'}">${segno(rit)}</span>${r.conta != null ? ` · contati ${r.conta}` : ''}</div>` : ''}
          ${inCorso ? `<div class="small"><b id="elapsed" data-inizio="${r.inizio}" data-durata="${p.t.durata}"></b></div>` : ''}
        </div>
        <div class="tp-b">
          ${!r.inizio ? `<button class="btn small" data-tmove="${p.i}:-1" ${p.i === 0 || T.tappe[p.i - 1]?.inizio ? 'disabled' : ''} title="Sposta su">↑</button><button class="btn small" data-tmove="${p.i}:1" ${p.i === P.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>` : ''}
          <button class="btn small" data-gal="${esc(p.id)}" title="Cartelletta tavole e immagini didattiche">🖼️${nTav ? nTav : ''}</button>
          <button class="btn small" data-ai="${esc(p.id)}" title="Approfondisci questa tappa con Gemini AI">✨</button>
          ${!r.inizio ? `<button class="btn ${cur?.i === p.i ? 'primary' : ''}" data-start="${p.i}">▶ Inizia</button>` : ''}
          ${inCorso ? `<button class="btn primary" data-end="${p.i}">■ Fine</button>` : ''}
          ${r.inizio ? `<button class="btn small" data-undo="${p.i}" title="Annulla orari registrati">↺</button>` : ''}
        </div>
      </div>
      ${(inCorso || (!r.inizio && cur?.i === p.i)) && p.t.note ? `<div class="tip">💡 ${esc(p.t.note)}</div>` : ''}
    </li>`;
  };

  app.innerHTML = `
  <div class="tour tour-live">
    <div class="tour-top">
      <a class="btn small" href="#/servizio/${s.id}">← Scheda</a>
      <div class="grow center tour-tit"><b>${esc(s.titolo || percorsoTesto(s) || 'Tour')}</b><div class="small muted">${esc(ag?.nome || '')} · ${esc(s.lingua)} · ${fmtData(s.data)}</div></div>
      <div class="clock" id="tClock"></div>
    </div>
    ${s.data !== oggiISO() ? `<div class="warn">📆 Questo servizio è previsto per ${fmtData(s.data)}, non oggi.</div>` : ''}
    <div id="tBanner">${bannerHTML(s)}</div>
    <div id="geofenceBanner"></div>
    ${s.esigenze ? `<div class="warn">♿ ${esc(s.esigenze)}</div>` : ''}
    ${typeof avvisoObbligoWhispers === 'function' && avvisoObbligoWhispers(s) ? `<div class="warn">${avvisoObbligoWhispers(s)}</div>` : ''}
    ${typeof avvisiDataCritica === 'function' ? avvisiDataCritica(s.data, s.tappe).map(m => `<div class="warn">${m}</div>`).join('') : ''}

    <div class="tour-grid">
      <div class="tour-main">
        <section class="panel mord-3">
          <div class="row between" style="align-items:center">
            <h3 style="margin:0;cursor:pointer" id="hdrMappaTour">${T.mappaAperta ? '▼' : '▶'} 🗺️ Mappa live del tour</h3>
            <button type="button" class="btn small ${typeof gpsWatchId !== 'undefined' && gpsWatchId != null ? 'primary' : ''}" id="btnGeofence" title="Avvisa automaticamente quando arrivi a una tappa o ti allontani">📡 ${typeof gpsWatchId !== 'undefined' && gpsWatchId != null ? 'GPS attivo' : 'GPS tappe'}</button>
          </div>
          <div id="tourMapBox" style="${T.mappaAperta ? 'margin-top:10px' : 'display:none'}"></div>
        </section>

        <section class="panel mord-4">
          <div class="row between">
            <div class="row wrap" style="gap:8px;align-items:center">
              <button type="button" class="btn primary small" id="btnPercorsoGmaps" title="Apri l'intero itinerario con tutte le tappe su Google Maps">🗺️ Percorso (Google Maps ↗)</button>
              ${s.tappePrePioggia ? '<span class="badge b-nuova">🌧️ variante al coperto</span>' : ''}
            </div>
            <button class="btn small rain-btn" id="btnTourPioggia">🌧️ Cattivo tempo: al coperto</button>
          </div>
          ${P.length ? `<ol class="tps" style="margin-top:10px">${P.map(rigaTappa).join('')}</ol>` : '<p class="muted">Nessuna tappa: aggiungile nella scheda del servizio.</p>'}
        </section>

        <section class="panel mord-5">
          <div class="row between">
            <h3>✨ Approfondimenti e curiosità per il gruppo</h3>
            <div class="row wrap">
              <button type="button" class="btn small" id="btnTourTts" title="Ascolta in cuffia le note delle tappe e gli appunti salvati">🔊 Ascolta in cuffia</button>
              <button class="btn primary small" id="btnTourAi">✨ Chiedi a Gemini</button>
            </div>
          </div>
          <p class="small muted">Aneddoti storici, collegamenti col paese del gruppo, gastronomia locale o risposte rapide alle domande dei turisti.</p>
          ${s.appuntiAI?.length ? `<details open>
            <summary>📌 Appunti salvati (${s.appuntiAI.length} – consultabili anche offline)</summary>
            <div class="ai-saved">${s.appuntiAI.map((a, idxAi) => `<div class="ai-card">
              <div class="row between"><b>${esc(a.titolo)}</b><button type="button" class="btn small" data-ttsai="${idxAi}" title="Ascolta questo appunto">🔊</button></div>
              <div class="small">${formattaMarkdown(a.testo)}</div>
            </div>`).join('')}</div>
          </details>` : ''}
        </section>
      </div>

      <div class="tour-side">
        <section class="panel mord-1">
          <h3>👥 Conta partecipanti</h3>
          <div class="counter ${T.conta === pax && pax ? 'full' : ''}">
            <button class="cbtn" data-conta="-1">−</button>
            <div class="cval"><b>${T.conta}</b><span>/ ${pax || '?'}</span></div>
            <button class="cbtn plus" data-conta="1">+</button>
          </div>
          <div class="row center-row">
            <button class="btn small" id="contaZero">Azzera</button>
            ${pax ? `<button class="btn small" id="contaTutti">Tutti presenti (${pax})</button>` : ''}
          </div>
          ${nomi.length ? `<details ${presenti && presenti < nomi.length ? 'open' : ''}>
            <summary>Lista nomi · presenti ${presenti}/${nomi.length}</summary>
            <div class="nomi">${nomi.map((n, k) => `<label class="chk nome ${nomeChecked(n, k) ? 'on' : ''}"><input type="checkbox" data-nome="${k}" ${nomeChecked(n, k) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div>
            <button class="btn small" id="checkZero">Azzera spunte</button>
          </details>` : '<p class="small muted">Puoi inserire la lista dei nomi nella scheda del servizio.</p>'}
        </section>

        <section class="panel mord-2">
          <details ${(s.whispers && s.whispers !== 'nessuno') || T.whispersOut > 0 ? 'open' : ''}>
            <summary>🎧 Radioguide / Whispers ${T.whispersOut ? `· consegnati ${T.whispersOut}, rientrati ${T.whispersIn}` : ''}</summary>
            ${s.whispersNote ? `<p class="small muted">${esc(s.whispersNote)}</p>` : ''}
            <div class="whisp-grid">
              <div class="whisp-box">
                <span class="small muted">Consegnati ai turisti</span>
                <div class="row center-row">
                  <button type="button" class="btn small" data-wout="-1">−</button>
                  <b class="whisp-num">${T.whispersOut}</b>
                  <button type="button" class="btn small" data-wout="1">+</button>
                  <button type="button" class="btn small" id="wOutTutti">= ${T.conta || pax || 0}</button>
                </div>
              </div>
              <div class="whisp-box">
                <span class="small muted">Riconsegnati a fine tour</span>
                <div class="row center-row">
                  <button type="button" class="btn small" data-win="-1">−</button>
                  <b class="whisp-num">${T.whispersIn}</b>
                  <button type="button" class="btn small" data-win="1">+</button>
                  <button type="button" class="btn small" id="wInTutti">Tutti (${T.whispersOut})</button>
                </div>
              </div>
            </div>
            ${T.whispersOut > 0 ? (T.whispersIn >= T.whispersOut
              ? `<div class="ok">✅ Tutti i ${T.whispersOut} ricevitori sono stati riconsegnati.</div>`
              : `<div class="warn">⚠️ Mancano ancora <b>${T.whispersOut - T.whispersIn}</b> ricevitori da ritirare!</div>`) : ''}
          </details>
        </section>

        <section class="panel mord-6">
          <h3>📍 Punto di ritrovo e QR per i turisti</h3>
          <div class="row wrap">
            ${field('Luogo', `<input id="rLuogo" value="${esc(R.luogo)}" placeholder="es. Fontana di Piazza Pretoria">`, 'grow')}
            ${field('Ora', `<input id="rOra" type="time" value="${esc(R.ora)}">`)}
          </div>
          <div class="row wrap">
            <button class="btn small" data-plus="15">+15'</button>
            <button class="btn small" data-plus="20">+20'</button>
            <button class="btn small" data-plus="30">+30'</button>
            <button class="btn small" data-plus="45">+45'</button>
            <button class="btn small" id="rGeo">📍 Sono qui (GPS)</button>
            ${R.coords ? `<span class="small muted">GPS: ${esc(R.coords)} <a href="#" id="rGeoX">rimuovi</a></span>` : ''}
          </div>
          <div class="row wrap actions">
            <button class="btn primary" id="qrSchedaOspiti">📱 QR Scheda Ospiti (Programma + Ritrovo)</button>
            <button class="btn" id="qrRitrovo" ${R.luogo || R.coords ? '' : 'disabled'}>🔳 QR solo mappa</button>
            <button class="btn" id="shareRitrovo" ${R.luogo || R.coords ? '' : 'disabled'}>📤 Condividi testo</button>
            ${db.profilo.telefono ? '<button class="btn" id="qrGuida">🔳 QR WhatsApp</button>' : ''}
          </div>
        </section>

        <section class="panel mord-7">
          <div class="row between">
            <h3>🚌 Autista e logistica ${s.autista ? '· ' + esc(s.autista) : ''}</h3>
            <button type="button" class="btn small primary" id="btnLogisticaTour">🚻 Bagni & 🚌 Stalli Bus</button>
          </div>
          ${s.telAutista ? `<div class="grid-btn">
            <a class="btn" target="_blank" href="${waLink(s.telAutista, `Ciao, gruppo ${ag?.nome || ''} pronto tra 10 minuti${R.luogo ? ' a ' + R.luogo : ''}.`)}">✅ Pronti tra 10'</a>
            <a class="btn" target="_blank" href="${waLink(s.telAutista, `Ciao, siamo in ritardo di circa 15 minuti. Ti aggiorno a breve.`)}">⏱️ Ritardo 15'</a>
            <a class="btn" target="_blank" href="${waLink(s.telAutista, `Ritrovo${R.ora ? ' alle ' + R.ora : ''}${R.luogo ? ': ' + R.luogo : ''} ${R.luogo || R.coords ? mapsUrl(R, zona) : ''}`.trim())}">📍 Invia ritrovo</a>
            <a class="btn" href="${telLink(s.telAutista)}">📞 Chiama</a>
          </div>` : '<p class="small muted">Aggiungi il telefono dell\'autista nella scheda del servizio per i messaggi rapidi.</p>'}
        </section>

        <section class="panel mord-8">
          <h3>💶 Spese anticipate ${totSpese ? '· ' + eur(totSpese) : ''}</h3>
          <form id="fSpesa" class="row wrap">
            <input name="desc" id="inpSpesaDesc" placeholder="es. Biglietti Cappella Palatina" class="grow" required>
            <button type="button" class="btn small" id="micSpesa" title="Detta spesa">🎤</button>
            <input name="importo" type="number" step="0.01" min="0" placeholder="€" style="max-width:100px" required>
            <label class="btn small" title="Fotografa o allega scontrino/biglietto (salvato in IndexedDB)">📷<input type="file" id="inpSpesaFoto" accept="image/*" capture="environment" hidden></label>
            <button class="btn">Aggiungi</button>
          </form>
          <div id="spesaFotoLbl" class="small muted"></div>
          ${T.spese.length ? `<table class="tot">${T.spese.map((x, k) => `<tr>
            <td>${hhmm(x.t)} · ${esc(x.desc)}</td>
            <td style="white-space:nowrap">
              ${x.mediaId || x.src
                ? `<button type="button" class="btn small" data-vediscontrino="${k}" title="Visualizza foto scontrino">🧾 Foto</button>`
                : `<label class="btn small" title="Allega foto scontrino">📷<input type="file" data-addscontrino="${k}" accept="image/*" capture="environment" hidden></label>`}
              <b>${eur(x.importo)}</b> <a href="#" data-delspesa="${k}">✕</a>
            </td>
          </tr>`).join('')}</table>` : ''}
        </section>

        <section class="panel mord-9">
          <h3>📝 Diario e imprevisti</h3>
          <form id="fLog" class="row wrap">
            <input name="testo" id="inpLogTesto" placeholder="es. Cattedrale chiusa per funzione, invertite le tappe" class="grow" required>
            <button type="button" class="btn small" id="micLog" title="Detta nota vocale">🎤</button>
            <button class="btn">Annota</button>
          </form>
          ${T.log.length ? `<ul class="log">${T.log.map((x, k) => `<li><b>${hhmm(x.t)}</b> ${esc(x.testo)} <a href="#" data-dellog="${k}">✕</a></li>`).join('')}</ul>` : ''}
        </section>

        <section class="panel mord-10">
          <h3>🆘 Emergenze e contatti</h3>
          <div class="grid-btn">
            <a class="btn danger" href="tel:112">🚑 Emergenza 112</a>
            ${ag?.telefono ? `<a class="btn" href="${telLink(ag.telefono)}">🏢 ${esc(ag.nome)}</a>` : ''}
            ${s.telContatto ? `<a class="btn" href="${telLink(s.telContatto)}">👤 ${esc(s.contatto || 'Capogruppo')}</a>` : ''}
            ${s.telAutista ? `<a class="btn" href="${telLink(s.telAutista)}">🚌 Autista</a>` : ''}
            <a class="btn" target="_blank" href="https://www.google.com/maps/search/farmacia/">💊 Farmacie vicine</a>
            <a class="btn" target="_blank" href="https://www.google.com/maps/search/pronto+soccorso/">🏥 Pronto soccorso</a>
          </div>
        </section>
      </div>
    </div>

    <div class="row actions">
      ${T.chiusoIl
        ? `<button class="btn primary grow" id="btnReport">📄 Report per l'agenzia</button><button class="btn" id="btnRiapri">Riapri tour</button>`
        : `<button class="btn primary grow big" id="btnChiudi">🏁 Chiudi tour e crea report</button>`}
    </div>
  </div>`;

  // --- azioni ---
  const act = (fn, opts = {}) => {
    const bozze = {
      spesaDesc: opts.clearSpesa ? '' : ($('#inpSpesaDesc')?.value || ''),
      spesaImp: opts.clearSpesa ? '' : ($('#fSpesa input[name="importo"]')?.value || ''),
      logTesto: opts.clearLog ? '' : ($('#inpLogTesto')?.value || '')
    };
    fn();
    T.agg = new Date().toISOString();
    save();
    const y = scrollY;
    vTour(id);
    if (bozze.spesaDesc && $('#inpSpesaDesc')) $('#inpSpesaDesc').value = bozze.spesaDesc;
    if (bozze.spesaImp && $('#fSpesa input[name="importo"]')) $('#fSpesa input[name="importo"]').value = bozze.spesaImp;
    if (bozze.logTesto && $('#inpLogTesto')) $('#inpLogTesto').value = bozze.logTesto;
    scrollTo(0, y);
  };
  const now = () => new Date().toISOString();

  $$('[data-conta]').forEach(b => b.onclick = () => act(() => { T.conta = Math.max(0, T.conta + Number(b.dataset.conta)); if (navigator.vibrate) navigator.vibrate(15); }));
  $('#contaZero').onclick = () => act(() => { T.conta = 0; });
  $('#contaTutti') && ($('#contaTutti').onclick = () => act(() => { T.conta = pax; }));
  $$('[data-nome]').forEach(cb => cb.onchange = () => act(() => {
    const k = Number(cb.dataset.nome);
    const n = nomi[k];
    T.check[nomeKey(n, k)] = cb.checked;
    delete T.check[n];
    T.conta = nomi.filter((x, idx) => Boolean(T.check[nomeKey(x, idx)] ?? T.check[x])).length;
  }));
  $('#checkZero') && ($('#checkZero').onclick = () => act(() => { T.check = {}; T.conta = 0; }));

  $$('[data-wout]').forEach(b => b.onclick = () => act(() => { T.whispersOut = Math.max(0, T.whispersOut + Number(b.dataset.wout)); }));
  $$('[data-win]').forEach(b => b.onclick = () => act(() => { T.whispersIn = Math.max(0, T.whispersIn + Number(b.dataset.win)); }));
  $('#wOutTutti').onclick = () => act(() => { T.whispersOut = T.conta || pax || 0; });
  $('#wInTutti').onclick = () => act(() => { T.whispersIn = T.whispersOut; });
  $('#btnLogisticaTour').onclick = () => apriModaleLogistica(zona, s.telAutista);
  if (typeof collegaDettatura === 'function') {
    collegaDettatura($('#micSpesa'), $('#inpSpesaDesc'));
    collegaDettatura($('#micLog'), $('#inpLogTesto'));
  }

  $$('[data-start]').forEach(b => b.onclick = () => act(() => {
    const i = Number(b.dataset.start);
    // chiude automaticamente un'eventuale tappa ancora aperta
    Object.entries(T.tappe).forEach(([k, r]) => { if (r.inizio && !r.fine) { r.fine = now(); r.conta = T.conta; } });
    T.tappe[i] = { inizio: now() };
    if (!T.avviatoIl) T.avviatoIl = T.tappe[i].inizio;
    if (['nuova', 'preventivata'].includes(s.stato)) s.stato = 'confermata';
  }));
  $$('[data-end]').forEach(b => b.onclick = () => act(() => {
    const i = Number(b.dataset.end);
    T.tappe[i].fine = now();
    T.tappe[i].conta = T.conta;
  }));
  $$('[data-undo]').forEach(b => b.onclick = () => { if (confirm('Annullare gli orari registrati per questa tappa?')) act(() => { delete T.tappe[Number(b.dataset.undo)]; if (!Object.keys(T.tappe).length) delete T.avviatoIl; }); });
  $$('[data-gal]').forEach(b => b.onclick = () => apriCartelletta(b.dataset.gal));
  $$('[data-ai]').forEach(b => b.onclick = () => apriAssistenteAI(s.id, b.dataset.ai));
  $('#btnTourTts').onclick = () => avviaRipassoVocale(s.titolo || 'Appunti del tour', testoRipassoServizio(s));
  $$('[data-ttsai]').forEach(b => b.onclick = () => {
    const a = s.appuntiAI[Number(b.dataset.ttsai)];
    if (a) avviaRipassoVocale(a.titolo, a.testo);
  });
  $('#qrSchedaOspiti').onclick = () => mostraQrSchedaOspiti(s);
  if (T.mappaAperta) tourMapMountTimer = setTimeout(() => { if (location.hash.startsWith('#/tour/' + id)) montaMappaTour('tourMapBox', s); }, 30);
  $('#hdrMappaTour').onclick = () => {
    T.mappaAperta = !T.mappaAperta;
    save();
    const box = $('#tourMapBox');
    $('#hdrMappaTour').textContent = `${T.mappaAperta ? '▼' : '▶'} 🗺️ Mappa live del tour`;
    if (T.mappaAperta) {
      box.style.display = 'block';
      box.style.marginTop = '10px';
      montaMappaTour('tourMapBox', s);
    } else {
      box.style.display = 'none';
    }
  };
  $('#btnGeofence').onclick = () => toggleGeofenceTour(s, () => vTour(id));
  if (typeof ultimaPosGps !== 'undefined' && ultimaPosGps) valutaGeofencePosizione(s, ultimaPosGps.lat, ultimaPosGps.lng);
  $$('[data-tmove]').forEach(b => b.onclick = () => act(() => {
    const [idx, dir] = b.dataset.tmove.split(':').map(Number);
    const j = idx + dir;
    if (j < 0 || j >= s.tappe.length) return;
    const perId = {};
    s.tappe.forEach((oldId, k) => { if (T.tappe[k]) perId[oldId] = T.tappe[k]; });
    [s.tappe[idx], s.tappe[j]] = [s.tappe[j], s.tappe[idx]];
    const nuovoMappa = {};
    s.tappe.forEach((nid, k) => { if (perId[nid]) nuovoMappa[k] = perId[nid]; });
    T.tappe = nuovoMappa;
  }));
  $('#btnPercorsoGmaps').onclick = () => {
    const u = typeof urlGoogleMapsPercorso === 'function' ? urlGoogleMapsPercorso(s) : '';
    if (!u) { toast('Aggiungi almeno una tappa nella scheda del servizio'); return; }
    window.open(u, '_blank', 'noopener');
  };
  $('#btnTourAi').onclick = () => apriAssistenteAI(s.id, cur?.id || '');
  $('#btnTourPioggia').onclick = () => apriPianoPioggia(s, {
    inTour: true,
    onApply: (nuove, ripristino) => act(() => {
      const perId = {};
      (s.tappe || []).forEach((oldId, idx) => { if (T.tappe[idx]) perId[oldId] = T.tappe[idx]; });
      const vecchie = percorsoTesto(s);
      s.tappe = nuove;
      const nuovoMappa = {};
      nuove.forEach((nid, idx) => { if (perId[nid]) nuovoMappa[idx] = perId[nid]; });
      T.tappe = nuovoMappa;
      T.log.push({
        t: now(),
        testo: ripristino
          ? `☀️ Ripristinato itinerario originale: ${percorsoTesto(s)}`
          : `🌧️ Attivata variante al coperto per maltempo: ${percorsoTesto(s)} (prima: ${vecchie})`
      });
    })
  });

  const saveR = () => { R.luogo = $('#rLuogo').value.trim(); R.ora = $('#rOra').value; save(); };
  $('#rLuogo').onchange = () => act(saveR);
  $('#rOra').onchange = () => act(saveR);
  $$('[data-plus]').forEach(b => b.onclick = () => act(() => { saveR(); R.ora = fmtMin(oraMin() + Number(b.dataset.plus)); }));
  $('#rGeo').onclick = () => {
    if (!navigator.geolocation) return toast('GPS non disponibile');
    toast('Rilevo la posizione…');
    navigator.geolocation.getCurrentPosition(
      pos => act(() => { saveR(); R.coords = pos.coords.latitude.toFixed(6) + ',' + pos.coords.longitude.toFixed(6); if (!R.luogo) R.luogo = 'Punto di ritrovo'; }),
      () => toast('Posizione non disponibile (permessi o connessione)'),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };
  $('#rGeoX') && ($('#rGeoX').onclick = e => { e.preventDefault(); act(() => { R.coords = ''; }); });

  const msgRitrovo = () => [
    `📍 ${R.ora ? 'Meeting point at ' + R.ora + ' / Ritrovo alle ' + R.ora : 'Meeting point / Ritrovo'}`,
    R.luogo, mapsUrl(R, zona),
    db.profilo.nome || db.profilo.telefono ? `${db.profilo.nome}${db.profilo.telefono ? ' – ' + db.profilo.telefono : ''}` : ''
  ].filter(Boolean).join('\n');
  $('#qrRitrovo').onclick = () => mostraQR('Ritrovo' + (R.ora ? ' alle ' + R.ora : ''), R.luogo, mapsUrl(R, zona), 'Inquadra con la fotocamera per aprire la mappa');
  $('#shareRitrovo').onclick = async () => {
    const t = msgRitrovo();
    if (navigator.share) { try { await navigator.share({ text: t }); return; } catch { /* annullato */ } }
    try { await navigator.clipboard.writeText(t); toast('Messaggio copiato: incollalo nel gruppo WhatsApp'); } catch { prompt('Copia il messaggio:', t); }
  };
  $('#qrGuida') && ($('#qrGuida').onclick = () => mostraQR('Contatta la guida', db.profilo.nome, `https://wa.me/${telWa(db.profilo.telefono)}`, 'Inquadra per scrivermi su WhatsApp'));

  $('#inpSpesaFoto')?.addEventListener('change', e => {
    const f = e.target.files?.[0];
    $('#spesaFotoLbl').textContent = f ? `📷 Scontrino selezionato: ${f.name}` : '';
  });
  $('#fSpesa').onsubmit = async e => {
    e.preventDefault();
    const o = formData(e.target);
    const file = $('#inpSpesaFoto')?.files?.[0];
    let fotoMeta = {};
    if (file) {
      try { fotoMeta = await salvaFotoScontrinoFile(file); }
      catch (err) { alert(err.message); return; }
    }
    act(() => T.spese.push({ t: now(), desc: o.desc, importo: num(o.importo), ...fotoMeta }), { clearSpesa: true });
  };
  $$('[data-addscontrino]').forEach(inpF => inpF.onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const k = Number(inpF.dataset.addscontrino);
    try {
      const fotoMeta = await salvaFotoScontrinoFile(file);
      act(() => { if (T.spese[k]) Object.assign(T.spese[k], fotoMeta); });
      toast('🧾 Foto scontrino allegata!');
    } catch (err) {
      alert(err.message);
    }
  });
  $$('[data-vediscontrino]').forEach(b => b.onclick = () => {
    const sp = T.spese[Number(b.dataset.vediscontrino)];
    if (sp) apriFotoScontrino(sp);
  });
  $$('[data-delspesa]').forEach(a => a.onclick = e => {
    e.preventDefault();
    act(() => {
      const rim = T.spese.splice(Number(a.dataset.delspesa), 1)[0];
      if (rim?.mediaId && typeof idbEliminaMedia === 'function') idbEliminaMedia(rim.mediaId);
    });
  });
  $('#fLog').onsubmit = e => { e.preventDefault(); const o = formData(e.target); act(() => T.log.push({ t: now(), testo: o.testo }), { clearLog: true }); };
  $$('[data-dellog]').forEach(a => a.onclick = e => { e.preventDefault(); act(() => T.log.splice(Number(a.dataset.dellog), 1)); });

  $('#btnChiudi') && ($('#btnChiudi').onclick = () => {
    if (T.whispersOut > 0 && T.whispersIn < T.whispersOut) {
      if (!confirm(`⚠️ Attenzione: mancano ancora ${T.whispersOut - T.whispersIn} radioguide (whispers) da ritirare!\n\nVuoi chiudere comunque il tour?`)) return;
    } else if (!confirm('Chiudere il tour? Il servizio verrà segnato come "Svolta".')) return;
    if (typeof fermaGeofenceTour === 'function') fermaGeofenceTour(true);
    try { wakeLock?.release(); wakeLock = null; } catch {}
    act(() => {
      Object.values(T.tappe).forEach(r => { if (r.inizio && !r.fine) { r.fine = now(); r.conta = T.conta; } });
      T.chiusoIl = now();
      if (['nuova', 'preventivata', 'confermata'].includes(s.stato)) s.stato = 'svolta';
    });
    mostraReport(s);
  });
  $('#btnReport') && ($('#btnReport').onclick = () => mostraReport(s));
  $('#btnRiapri') && ($('#btnRiapri').onclick = () => act(() => { delete T.chiusoIl; }));

  // --- aggiornamento periodico ---
  const tick = () => {
    if (!location.hash.startsWith('#/tour/' + id)) { clearInterval(tourTimer); return; }
    $('#tClock').textContent = hhmm(new Date());
    $('#tBanner').innerHTML = bannerHTML(s);
    const el = $('#elapsed');
    if (el) {
      const trasc = Math.max(0, Math.round((Date.now() - new Date(el.dataset.inizio)) / 60000));
      const resto = num(el.dataset.durata) - trasc;
      el.textContent = `In corso da ${trasc}' · ${resto >= 0 ? 'restano ~' + resto + "'" : 'oltre il previsto di ' + -resto + "'"}`;
      el.className = resto < 0 ? 'bad-t' : '';
    }
  };
  tick();
  tourTimer = setInterval(tick, 15000);
  richiediWakeLock();
}

// ---------- QR e report ----------
function mostraQR(titolo, sottotitolo, url, istruzioni) {
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <div class="qrbox">
      <h2>${esc(titolo)}</h2>
      ${sottotitolo ? `<p class="big-t">${esc(sottotitolo)}</p>` : ''}
      <div class="qr">${qrSvg(url)}</div>
      <p class="muted">${esc(istruzioni)}</p>
      <p class="small muted wrap-any">${esc(url)}</p>
      <button class="btn primary" id="qrClose">Chiudi</button>
    </div>`;
  dlg.showModal();
  $('#qrClose').onclick = () => dlg.close();
}

function reportTesto(s) {
  const T = s.tour, ag = agenzia(s.agenziaId), P = piano(s);
  const tappe = P.map(p => {
    const r = T.tappe[p.i] || {};
    return `${p.i + 1}. ${p.t.nome}: ${r.inizio ? hhmm(r.inizio) + (r.fine ? '–' + hhmm(r.fine) : '') : 'non effettuata'}`;
  });
  const conte = Object.values(T.tappe).map(r => r.conta).filter(c => c != null);
  const tot = T.spese.reduce((a, x) => a + num(x.importo), 0);
  return [
    `REPORT SERVIZIO – ${s.titolo || percorsoTesto(s) || 'Visita guidata'}`,
    `Agenzia: ${ag?.nome || '—'}${s.rifAgenzia ? ' (rif. ' + s.rifAgenzia + ')' : ''}`,
    `Data: ${fmtData(s.data)}`,
    `Lingua: ${s.lingua} · Partecipanti previsti: ${s.pax || '—'}${conte.length ? ' · contati: ' + Math.max(...conte) : ''}`,
    `Orario effettivo: ${T.avviatoIl ? hhmm(T.avviatoIl) : '—'} – ${T.chiusoIl ? hhmm(T.chiusoIl) : '—'} (previsto ${s.ora}–${oraFine(s)})`,
    ...(T.whispersOut ? [`Radioguide (whispers): consegnate ${T.whispersOut}, riconsegnate ${T.whispersIn}${T.whispersIn < T.whispersOut ? ` (MANCANTI: ${T.whispersOut - T.whispersIn})` : ' (tutte rientrate)'}`] : []),
    '',
    'Tappe:',
    ...tappe,
    ...(T.spese.length ? ['', `Spese anticipate (totale ${eur(tot)}):`, ...T.spese.map(x => `- ${x.desc}: ${eur(x.importo)}${x.mediaId || x.src ? ' [scontrino allegato]' : ''}`)] : []),
    ...(T.log.length ? ['', 'Note:', ...T.log.map(x => `- ${hhmm(x.t)} ${x.testo}`)] : []),
    '',
    db.profilo.nome || ''
  ].join('\n').trim();
}

async function salvaFotoScontrinoFile(file) {
  if (typeof ridimensionaImmagineFile !== 'function') throw new Error('Modulo immagini non disponibile');
  const dataUrl = await ridimensionaImmagineFile(file, 900);
  const mediaId = 'rec_' + uid();
  try {
    await idbSalvaMedia(mediaId, dataUrl);
    return { mediaId };
  } catch {
    return { src: dataUrl };
  }
}

async function risolviSrcScontrino(sp) {
  if (!sp) return '';
  if (sp.src) return sp.src;
  if (sp.mediaId && typeof idbLeggiMedia === 'function') return await idbLeggiMedia(sp.mediaId);
  return '';
}

async function apriFotoScontrino(sp) {
  const dlg = $('#modal');
  const dataUrl = await risolviSrcScontrino(sp);
  let zoom = 1;
  const draw = () => {
    $('#modalBody').innerHTML = `
      <div class="row between modal-head no-print">
        <h2>🧾 Scontrino – ${esc(sp.desc)} (${eur(sp.importo)})</h2>
        <button type="button" class="btn small" id="recClose">✕</button>
      </div>
      ${dataUrl
        ? `<div class="gal-stage"><img id="recImg" src="${esc(dataUrl)}" alt="${esc(sp.desc)}" style="transform:scale(${zoom})"></div>
           <div class="row between no-print" style="margin-top:8px">
             <div class="row">
               <button type="button" class="btn small ${zoom === 1 ? 'primary' : ''}" data-rzoom="1">1×</button>
               <button type="button" class="btn small ${zoom === 2 ? 'primary' : ''}" data-rzoom="2">2×</button>
             </div>
             <div class="row">
               <a class="btn small" href="${esc(dataUrl)}" download="scontrino_${esc(sp.desc.replace(/[^a-z0-9]+/gi, '_'))}.jpg">⬇️ Scarica foto</a>
               <button type="button" class="btn small" id="recPrint">🖨️ Stampa</button>
             </div>
           </div>`
        : '<div class="warn">Immagine scontrino presente solo sul dispositivo originale: importa un backup completo per visualizzarla qui.</div>'}`;
    $('#recClose', dlg).onclick = () => dlg.close();
    $$('[data-rzoom]', dlg).forEach(b => b.onclick = () => { zoom = Number(b.dataset.rzoom); draw(); });
    $('#recPrint', dlg)?.addEventListener('click', () => window.print());
  };
  dlg.showModal();
  draw();
}

function mostraReport(s) {
  const testo = reportTesto(s);
  const ag = agenzia(s.agenziaId);
  const conFoto = (s.tour?.spese || []).filter(x => x.mediaId || x.src);
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <h2 class="no-print">📄 Report per l'agenzia</h2>
    <textarea id="repTxt" rows="16">${esc(testo)}</textarea>
    <div id="repScontriniBox"></div>
    <div class="row wrap actions no-print">
      <button class="btn primary" id="repCopy">📋 Copia</button>
      ${ag?.telefono ? `<a class="btn" target="_blank" id="repWa" href="#">WhatsApp agenzia</a>` : ''}
      ${ag?.email ? `<a class="btn" id="repMail" href="#">✉️ Email agenzia</a>` : ''}
      ${conFoto.length ? `<button type="button" class="btn" id="repPrint">🖨️ Stampa report + scontrini (${conFoto.length})</button>` : ''}
      <span class="grow"></span>
      <button class="btn" id="repClose">Chiudi</button>
    </div>`;
  dlg.showModal();
  if (conFoto.length) {
    Promise.all(conFoto.map(async x => ({ x, src: await risolviSrcScontrino(x) }))).then(items => {
      const validi = items.filter(it => it.src);
      const box = $('#repScontriniBox', dlg);
      if (!box || !validi.length) return;
      box.innerHTML = `<div style="margin-top:12px">
        <h3>🧾 Giustificativi spese anticipate (${validi.length})</h3>
        <div class="cards">${validi.map(it => `<div class="card">
          <div><b>${esc(it.x.desc)}</b> · <b>${eur(it.x.importo)}</b> <small class="muted">(${hhmm(it.x.t)})</small></div>
          <img src="${esc(it.src)}" alt="${esc(it.x.desc)}" style="max-width:100%;max-height:240px;object-fit:contain;border-radius:8px;margin-top:6px">
        </div>`).join('')}</div>
      </div>`;
    });
  }
  const txt = () => $('#repTxt').value;
  $('#repCopy').onclick = async () => { try { await navigator.clipboard.writeText(txt()); toast('Report copiato'); } catch { $('#repTxt').select(); } };
  $('#repWa') && ($('#repWa').onclick = e => { e.currentTarget.href = waLink(ag.telefono, txt()); });
  $('#repMail') && ($('#repMail').onclick = e => { e.currentTarget.href = `mailto:${ag.email}?subject=${encodeURIComponent('Report servizio ' + fmtData(s.data) + (s.rifAgenzia ? ' – rif. ' + s.rifAgenzia : ''))}&body=${encodeURIComponent(txt())}`; });
  $('#repPrint')?.addEventListener('click', () => window.print());
  $('#repClose').onclick = () => dlg.close();
}
