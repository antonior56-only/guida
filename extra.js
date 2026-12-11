/* GuidaPA – Strumenti avanzati da guida esperta:
   1. Estrazione automatica campi da email/WhatsApp con Gemini
   2. Messaggi pronti "Vigilia del tour" (multilingua per capogruppo + autista + agenzia)
   3. Mappa rapida Bagni per gruppi & Stalli Bus / ZTL (con invio WhatsApp all'autista)
   4. Dettatura vocale al microfono (Web Speech API)
   5. Scheda Statistiche annuali (stagionalità, agenzie, tempi medi di pagamento, lingue, siti) */

// ---------- 1. Compilazione automatica richiesta da messaggio (Gemini) ----------
async function estraiDatiDaMessaggio(testo) {
  const raw = String(testo || '').trim();
  if (!raw) throw new Error('Incolla prima il messaggio WhatsApp o l\'email ricevuta dall\'agenzia nel riquadro "Testo originale".');
  if (!geminiAttivo()) {
    throw new Error('Per estrarre i dati in automatico configura prima la tua API Key gratuita di Google Gemini in ⚙️ Profilo e dati.');
  }
  const elencoSiti = db.siti.map(x => `${x.id}: ${x.nome} (${x.zona})`).join('\n');
  const elencoAg = db.agenzie.map(a => `${a.id}: ${a.nome}`).join('\n');
  const prompt = `Analizza il seguente messaggio ricevuto da un'agenzia turistica (oggi è ${oggiISO()}) ed estrai i dati del servizio in un UNICO oggetto JSON valido, senza testo aggiuntivo né blocchi markdown.

Siti disponibili (usa solo questi id nell'array tappe):
${elencoSiti}

Agenzie registrate (se riconosci una di queste indica il suo id in agenziaId, altrimenti lascia "" e metti il nome in agenziaNome):
${elencoAg || '(nessuna)'}

Schema JSON richiesto (usa "" o [] se un dato non è presente nel testo):
{
  "agenziaId": "",
  "agenziaNome": "",
  "rifAgenzia": "",
  "data": "YYYY-MM-DD",
  "ora": "HH:MM",
  "durata": "mezza oppure intera",
  "pax": 0,
  "lingua": "Italiano|Inglese|Francese|Tedesco|Spagnolo|Portoghese|Altro",
  "puntoIncontro": "",
  "titolo": "",
  "tappe": ["id_sito"],
  "contatto": "",
  "telContatto": "",
  "autista": "",
  "telAutista": "",
  "orarioLimite": "HH:MM",
  "whispers": "nessuno|agenzia|noleggio|propri",
  "esigenze": "",
  "note": ""
}

Messaggio da analizzare:
"""
${raw}
"""`;

  const risp = await chiamaGemini(prompt, { jsonMode: true });
  const pulita = String(risp || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const match = pulita.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Impossibile leggere i dati strutturati dalla risposta AI.');
  let obj;
  try {
    obj = JSON.parse(match[0]);
  } catch {
    throw new Error('Risposta AI non in formato JSON valido: riprova l\'estrazione.');
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Risposta AI non valida.');
  }
  if (obj[' pax'] !== undefined && obj.pax === undefined) obj.pax = obj[' pax'];
  return obj;
}

// ---------- 2. Messaggi di riconferma "Vigilia del tour" ----------
function messaggioVigiliaCapogruppo(s) {
  const p = db.profilo;
  const firma = [p.nome || 'La vostra guida', p.telefono].filter(Boolean).join(' · ');
  const luogo = s.puntoIncontro || 'il punto concordato';
  const dataIt = fmtData(s.data);
  const ora = s.ora || '09:00';
  const templates = {
    Inglese: `Hello${s.contatto ? ' ' + s.contatto : ''}! I am ${p.nome || 'your licensed tour guide'} for tomorrow's tour (${s.data}, ${ora}). I confirm our meeting at ${ora} at: ${luogo}. Looking forward to meeting you and the group! Best regards, ${firma}`,
    Francese: `Bonjour${s.contatto ? ' ' + s.contatto : ''} ! Je suis ${p.nome || 'votre guide conférencier'} pour la visite de demain (${s.data} à ${ora}). Je vous confirme notre rendez-vous à ${ora} à : ${luogo}. Au plaisir de vous rencontrer ! Cordialement, ${firma}`,
    Tedesco: `Guten Tag${s.contatto ? ' ' + s.contatto : ''}! Ich bin ${p.nome || 'Ihre Reiseleitung'} für die morgige Führung (${s.data}, ${ora} Uhr). Ich bestätige unseren Treffpunkt um ${ora} Uhr in: ${luogo}. Ich freue mich auf Sie und die Gruppe! Mit freundlichen Grüßen, ${firma}`,
    Spagnolo: `¡Hola${s.contatto ? ' ' + s.contatto : ''}! Soy ${p.nome || 'su guía oficial'} para la visita de mañana (${s.data}, ${ora}). Confirmo nuestro encuentro a las ${ora} en: ${luogo}. ¡Hasta mañana! Un saludo, ${firma}`,
    Portoghese: `Olá${s.contatto ? ' ' + s.contatto : ''}! Sou ${p.nome || 'o seu guia de turismo'} para o passeio de amanhã (${s.data}, ${ora}). Confirmo o nosso encontro às ${ora} em: ${luogo}. Até amanhã! Cumprimentos, ${firma}`,
    Italiano: `Buonasera${s.contatto ? ' ' + s.contatto : ''}! Sono ${p.nome || 'la guida turistica'} per la visita di domani (${dataIt}). Confermo il nostro incontro alle ore ${ora} presso: ${luogo}. A domani! ${firma}`
  };
  return templates[s.lingua] || templates.Italiano;
}

function messaggioVigiliaAutista(s) {
  const p = db.profilo;
  const ag = agenzia(s.agenziaId);
  const tappe = percorsoTesto(s);
  return [
    `Buonasera${s.autista ? ' (' + s.autista + ')' : ''}, sono ${p.nome || 'la guida'} per il servizio di domani ${fmtData(s.data)}${ag ? ' con ' + ag.nome : ''}.`,
    `📍 Incontro ore ${s.ora || '09:00'} presso: ${s.puntoIncontro || 'da definire'} (${s.pax || '?'} pax).`,
    tappe ? `🗺️ Giro previsto: ${tappe}.` : '',
    `A domani! ${p.telefono || ''}`
  ].filter(Boolean).join('\n');
}

function messaggioVigiliaAgenzia(s) {
  const ag = agenzia(s.agenziaId);
  return `Buonasera${ag?.referente ? ' ' + ag.referente : ''}, riconfermo regolarmente il servizio di domani ${fmtData(s.data)} ore ${s.ora}${s.rifAgenzia ? ' (rif. ' + s.rifAgenzia + ')' : ''}, ${s.pax || '?'} pax in ${s.lingua}, incontro: ${s.puntoIncontro || 'concordato'}. Grazie e buon lavoro!`;
}

function apriModaleVigilia(servizioId) {
  const s = typeof servizioId === 'object' ? servizioId : db.servizi.find(x => x.id === servizioId);
  if (!s) return;
  const ag = agenzia(s.agenziaId);
  const msgTl = messaggioVigiliaCapogruppo(s);
  const msgBus = messaggioVigiliaAutista(s);
  const msgAg = messaggioVigiliaAgenzia(s);

  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <div class="row between modal-head">
      <h2>📲 Messaggi riconferma vigilia</h2>
      <button type="button" class="btn small" id="vigClose">✕</button>
    </div>
    <p class="small muted">${fmtData(s.data)} · ore ${esc(s.ora)} · ${esc(ag?.nome || '—')} · ${s.pax || '?'} pax (${esc(s.lingua)})</p>

    <fieldset>
      <legend>👤 Capogruppo / Tour Leader (${esc(s.lingua)}) ${s.contatto ? '· ' + esc(s.contatto) : ''}</legend>
      <textarea id="vigTlTxt" rows="4">${esc(msgTl)}</textarea>
      <div class="row wrap" style="margin-top:6px">
        ${s.telContatto ? `<a class="btn primary small" target="_blank" id="vigTlWa" href="#">📤 Invia su WhatsApp (${esc(s.telContatto)})</a>` : '<span class="small muted">Nessun telefono capogruppo inserito</span>'}
        <button type="button" class="btn small" data-copy="vigTlTxt">📋 Copia testo</button>
      </div>
    </fieldset>

    <fieldset>
      <legend>🚌 Autista ${s.autista ? '· ' + esc(s.autista) : ''}</legend>
      <textarea id="vigBusTxt" rows="4">${esc(msgBus)}</textarea>
      <div class="row wrap" style="margin-top:6px">
        ${s.telAutista ? `<a class="btn primary small" target="_blank" id="vigBusWa" href="#">📤 Invia su WhatsApp (${esc(s.telAutista)})</a>` : '<span class="small muted">Nessun telefono autista inserito</span>'}
        <button type="button" class="btn small" data-copy="vigBusTxt">📋 Copia testo</button>
      </div>
    </fieldset>

    <fieldset>
      <legend>🏢 Agenzia ${ag ? '· ' + esc(ag.nome) : ''}</legend>
      <textarea id="vigAgTxt" rows="3">${esc(msgAg)}</textarea>
      <div class="row wrap" style="margin-top:6px">
        ${ag?.telefono ? `<a class="btn small" target="_blank" id="vigAgWa" href="#">📤 WhatsApp agenzia</a>` : ''}
        <button type="button" class="btn small" data-copy="vigAgTxt">📋 Copia testo</button>
      </div>
    </fieldset>`;

  dlg.showModal();
  $('#vigClose', dlg).onclick = () => dlg.close();
  $$('[data-copy]', dlg).forEach(b => b.onclick = async () => {
    const txt = document.getElementById(b.dataset.copy).value;
    try { await navigator.clipboard.writeText(txt); toast('Messaggio copiato'); } catch {}
  });
  const bindWa = (idBtn, tel, idTa) => {
    const el = document.getElementById(idBtn);
    if (el) el.onclick = e => { e.currentTarget.href = waLink(tel, document.getElementById(idTa).value); };
  };
  bindWa('vigTlWa', s.telContatto, 'vigTlTxt');
  bindWa('vigBusWa', s.telAutista, 'vigBusTxt');
  bindWa('vigAgWa', ag?.telefono, 'vigAgTxt');
}

// ---------- 3. Mappa rapida Bagni per gruppi & Stalli Bus / ZTL ----------
function apriModaleLogistica(zonaIniziale = 'Palermo', telAutista = '') {
  const zoneDisp = Object.keys(LOGISTICA_ZONE);
  let zAttiva = zoneDisp.includes(zonaIniziale) ? zonaIniziale : 'Palermo';
  const dlg = $('#modal');

  const draw = () => {
    const dati = LOGISTICA_ZONE[zAttiva] || { bus: [], bagni: [] };
    const mapHref = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
    $('#modalBody').innerHTML = `
      <div class="row between modal-head">
        <h2>🚻 Bagni gruppi & 🚌 Stalli Bus / ZTL</h2>
        <button type="button" class="btn small" id="logClose">✕</button>
      </div>
      <div class="chips" style="margin-bottom:12px">
        ${zoneDisp.map(z => `<button type="button" class="chip ${z === zAttiva ? 'on' : ''}" data-zlog="${esc(z)}">${esc(z)}</button>`).join('')}
      </div>

      <h3>🚌 Stalli salita/discesa, parcheggi Bus e ZTL (${esc(zAttiva)})</h3>
      <div class="rain-list">
        ${dati.bus.map(b => `<div class="rain-row">
          <div><b>${esc(b.nome)}</b></div>
          <div class="small muted">${esc(b.note)}</div>
          <div class="row wrap" style="margin-top:6px">
            <a class="btn small" target="_blank" rel="noopener" href="${mapHref(b)}">🗺️ Apri mappa</a>
            ${telAutista ? `<a class="btn small primary" target="_blank" href="${waLink(telAutista, `📍 Punto bus (${b.nome}): ${mapHref(b)}`)}">📤 Invia posizione all'autista</a>` : ''}
          </div>
        </div>`).join('')}
      </div>

      <h3>🚻 Toilette e punti sosta per gruppi (${esc(zAttiva)})</h3>
      <div class="rain-list">
        ${dati.bagni.map(b => `<div class="rain-row">
          <div><b>${esc(b.nome)}</b></div>
          <div class="small muted">${esc(b.note)}</div>
          <div class="row wrap" style="margin-top:6px">
            <a class="btn small" target="_blank" rel="noopener" href="${mapHref(b)}">🗺️ Apri mappa</a>
          </div>
        </div>`).join('')}
      </div>

      <div class="row between" style="margin-top:12px">
        <h3>⭐ I miei punti di fiducia (${esc(zAttiva)})</h3>
        <button type="button" class="btn small" id="logAddPoi">+ Nuovo POI</button>
      </div>
      <div class="rain-list">
        ${(db.pois || []).filter(p => p.zona === zAttiva).map(p => {
          const cat = POI_CATS[p.cat] || POI_CATS.altro;
          return `<div class="rain-row">
            <div><b>${cat.ico} ${esc(p.nome)}</b> <span class="small muted">(${esc(cat.l)})</span></div>
            ${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ''}
            ${p.lat != null ? `<div class="row wrap" style="margin-top:6px"><a class="btn small" target="_blank" rel="noopener" href="${esc(urlMappaSmart(p.lat, p.lng, p.nome))}">🗺️ Apri mappa</a></div>` : ''}
          </div>`;
        }).join('') || '<p class="small muted">Nessun punto di fiducia salvato in questa zona.</p>'}
      </div>`;

    $('#logClose', dlg).onclick = () => dlg.close();
    $('#logAddPoi', dlg).onclick = () => modalePoi(null, () => apriModaleLogistica(zAttiva, telAutista));
    $$('[data-zlog]', dlg).forEach(b => b.onclick = () => { zAttiva = b.dataset.zlog; draw(); });
  };

  dlg.showModal();
  draw();
}

// ---------- 4. Dettatura vocale al microfono (Web Speech API) ----------
const speechSupportato = () => Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
let activeSpeechRec = null;

function fermaDettaturaAttiva() {
  if (!activeSpeechRec) return;
  try { activeSpeechRec.stop(); } catch {}
  activeSpeechRec = null;
}

function collegaDettatura(btnEl, inputEl, lang = 'it-IT') {
  if (!btnEl || !inputEl) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    btnEl.style.display = 'none';
    return;
  }
  let rec = null;
  let attivo = false;

  btnEl.onclick = () => {
    if (attivo && rec) { rec.stop(); return; }
    fermaDettaturaAttiva();
    rec = new SR();
    activeSpeechRec = rec;
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    attivo = true;
    const origTxt = btnEl.textContent;
    btnEl.textContent = '🔴 Ascolto…';
    btnEl.classList.add('mic-on');

    rec.onresult = e => {
      const trascritto = e.results?.[0]?.[0]?.transcript?.trim() || '';
      if (trascritto) {
        const sep = inputEl.value && !inputEl.value.endsWith(' ') && !inputEl.value.endsWith('\n') ? ' ' : '';
        inputEl.value = (inputEl.value || '') + sep + trascritto;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    rec.onerror = () => toast('Microfono non disponibile o permesso negato');
    rec.onend = () => {
      attivo = false;
      if (activeSpeechRec === rec) activeSpeechRec = null;
      btnEl.textContent = origTxt;
      btnEl.classList.remove('mic-on');
    };
    try { rec.start(); } catch { attivo = false; if (activeSpeechRec === rec) activeSpeechRec = null; btnEl.textContent = origTxt; }
  };
}

// ---------- 5. Scheda Statistiche annuali ----------
function vStatistiche(annoParam) {
  const anniSet = new Set([String(new Date().getFullYear())]);
  db.servizi.forEach(s => { if (s.data?.length >= 4) anniSet.add(s.data.slice(0, 4)); });
  const anni = [...anniSet].sort().reverse();
  const anno = annoParam || anni[0];

  const filtraAnno = s => anno === 'tutti' || s.data?.startsWith(anno);
  // Conta nei ricavi i servizi confermati/svolti/fatturati/pagati + eventuali annullati con penale > 0
  const maturati = db.servizi.filter(s => filtraAnno(s) && validoContabile(s));
  const incassati = maturati.filter(s => s.stato === 'pagata');
  const daInc = maturati.filter(s => s.stato === 'fatturata');
  const oggi = oggiISO();
  const scaduti = daInc.filter(s => scadenzaPagamento(s) && scadenzaPagamento(s) < oggi);

  const totMaturato = maturati.reduce((a, s) => a + calcola(s).totale, 0);
  const totIncassato = incassati.reduce((a, s) => a + calcola(s).totale, 0);
  const totDaInc = daInc.reduce((a, s) => a + calcola(s).totale, 0);
  const totPax = maturati.filter(s => !s.isPenale).reduce((a, s) => a + num(s.pax), 0);
  const mediaServizio = maturati.length ? totMaturato / maturati.length : 0;

  // Stagionalità mensile (1..12)
  const MESI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
  const perMese = Array.from({ length: 12 }, (_, i) => ({ m: MESI[i], n: 0, tot: 0 }));
  maturati.forEach(s => {
    const idx = Number(s.data?.slice(5, 7)) - 1;
    if (idx >= 0 && idx < 12) { perMese[idx].n++; perMese[idx].tot += calcola(s).totale; }
  });
  const maxMese = Math.max(1, ...perMese.map(x => x.tot));

  // Classifica agenzie + puntualità incassi
  const perAg = db.agenzie.map(ag => {
    const sv = maturati.filter(s => s.agenziaId === ag.id);
    const tot = sv.reduce((a, s) => a + calcola(s).totale, 0);
    const inc = sv.filter(s => s.stato === 'fatturata').reduce((a, s) => a + calcola(s).totale, 0);
    const giorniInc = sv
      .filter(s => s.stato === 'pagata' && s.dataFattura && s.dataPagamento)
      .map(s => (new Date(s.dataPagamento) - new Date(s.dataFattura)) / 86400000)
      .filter(d => Number.isFinite(d));
    const ggMedi = giorniInc.length
      ? Math.round(giorniInc.reduce((a, d) => a + d, 0) / giorniInc.length)
      : null;
    const pattuiti = numOr(ag.giorniPagamento, numOr(db.profilo.giorniPagamento, 30));
    return { ag, n: sv.length, tot, inc, ggMedi, pattuiti };
  }).filter(x => x.n > 0).sort((a, b) => b.tot - a.tot);

  // Lingue e siti più richiesti
  const lingueMap = {};
  const sitiMap = {};
  maturati.forEach(s => {
    const l = s.lingua || 'Altro';
    lingueMap[l] = (lingueMap[l] || 0) + 1;
    if (!s.isPenale) (s.tappe || []).forEach(id => { sitiMap[id] = (sitiMap[id] || 0) + 1; });
  });
  const topLingue = Object.entries(lingueMap).sort((a, b) => b[1] - a[1]);
  const topSiti = Object.entries(sitiMap).sort((a, b) => b[1] - a[1]).slice(0, 10);

  app.innerHTML = `
    <section class="panel">
      <div class="row between">
        <h2>📊 Statistiche e rendimento</h2>
        <div class="chips" style="margin:0">
          ${[...anni, 'tutti'].map(a => `<a class="chip ${a === anno ? 'on' : ''}" href="#/statistiche/${a}">${a === 'tutti' ? 'Tutti gli anni' : a}</a>`).join('')}
        </div>
      </div>
    </section>

    <div class="stats">
      <div class="stat"><b>${maturati.length}</b><span>servizi confermati/svolti</span></div>
      <div class="stat"><b>${eur(totMaturato)}</b><span>volume totale (${anno === 'tutti' ? 'storico' : anno})</span></div>
      <div class="stat"><b>${eur(totIncassato)}</b><span>già incassato</span></div>
      <div class="stat ${scaduti.length ? 'alert' : ''}"><b>${eur(totDaInc)}</b><span>da incassare${scaduti.length ? ` · ${scaduti.length} scad.` : ''}</span></div>
      <div class="stat"><b>${eur(mediaServizio)}</b><span>media per servizio</span></div>
      <div class="stat"><b>${totPax}</b><span>turisti guidati</span></div>
    </div>

    <section class="panel">
      <h3>📅 Andamento mensile (${anno === 'tutti' ? 'cumulato' : anno})</h3>
      <div class="bars">
        ${perMese.map(x => `<div class="bar-row">
          <span class="bar-lbl">${x.m}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((x.tot / maxMese) * 100)}%"></div></div>
          <span class="bar-val"><b>${eur(x.tot)}</b> <small class="muted">(${x.n})</small></span>
        </div>`).join('')}
      </div>
    </section>

    <section class="panel">
      <h3>🏢 Agenzie: fatturato e puntualità nei pagamenti</h3>
      ${perAg.length ? `<div class="table-wrap"><table class="tot tot-multi">
        <tr><td><b>Agenzia</b></td><td><b>Servizi</b></td><td><b>Da incassare</b></td><td><b>Tempi incasso</b></td><td><b>Totale</b></td></tr>
        ${perAg.map(x => {
          const ritardo = x.ggMedi != null && x.ggMedi > x.pattuiti + 5;
          return `<tr>
            <td><b>${esc(x.ag.nome)}</b></td>
            <td>${x.n}</td>
            <td>${x.inc ? eur(x.inc) : '—'}</td>
            <td>${x.ggMedi != null ? `<span class="${ritardo ? 'bad-t' : ''}">${x.ggMedi} gg medi</span> <small class="muted">(pattuiti ${x.pattuiti})</small>` : `<small class="muted">pattuiti ${x.pattuiti} gg</small>`}</td>
            <td><b>${eur(x.tot)}</b></td>
          </tr>`;
        }).join('')}
      </table></div>` : '<p class="muted">Nessun servizio confermato nel periodo selezionato.</p>'}
    </section>

    <div class="grid2">
      <section class="panel">
        <h3>🗣️ Lingue più richieste</h3>
        ${topLingue.length ? `<table class="tot">${topLingue.map(([l, n]) => `<tr><td>${esc(l)}</td><td><b>${n}</b> servizi (${Math.round(n * 100 / maturati.length)}%)</td></tr>`).join('')}</table>` : '<p class="muted">Nessun dato</p>'}
      </section>
      <section class="panel">
        <h3>🏛️ Top 10 siti più visitati</h3>
        ${topSiti.length ? `<table class="tot">${topSiti.map(([id, n], i) => `<tr><td>${i + 1}. ${esc(sito(id)?.nome || id)}</td><td><b>${n}</b></td></tr>`).join('')}</table>` : '<p class="muted">Nessun dato</p>'}
      </section>
    </div>`;
}
