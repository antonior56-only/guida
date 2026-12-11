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
  "tuttiABordo": "HH:MM",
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

// ---------- 2. Messaggi di riconferma "Vigilia del tour" + Promemoria Dress Code / Controlli ----------
function rilevaFlagsPratici(s) {
  const ids = s?.tappe || [];
  const sitiObj = ids.map(sito).filter(Boolean);
  const sacroRe = /cattedrale|duomo|chiesa|cappella|oratorio|monastero|santuario|catacombe|chiostro/i;
  const dress = sitiObj.some(t => sacroRe.test(t.nome)) || ids.some(id => ['normanni', 'cattedrale', 'monreale', 'duomocefalu', 'martorana', 'gesu', 'santacaterina'].includes(id));
  const security = ids.includes('normanni');
  const docs = num(s?.paxGratuiti) > 0 || num(s?.paxRidotti) > 0 || /scuol|school|student|liceo|istituto|under\s*18|ridott/i.test([s?.esigenze, s?.note, s?.titolo].filter(Boolean).join(' '));
  return { dress, security, docs };
}

function testiPromemoriaLingua(flags, lingua = 'Italiano') {
  if (!flags || (!flags.dress && !flags.security && !flags.docs)) return [];
  const dict = {
    Italiano: {
      dress: '👗 Luoghi sacri: è richiesto un abbigliamento consono (spalle e ginocchia coperte; evitare canottiere e pantaloncini corti).',
      security: '🛃 Palazzo dei Normanni: previsti controlli con metal detector (non portare coltellini, forbici, bottiglie di vetro o zaini ingombranti).',
      docs: '🪪 Biglietti ridotti/gratuiti: portare documento d\'identità (e per le scuole elenco nominativo su carta intestata dell\'istituto).'
    },
    Inglese: {
      dress: '👗 Sacred sites dress code: shoulders and knees must be covered inside cathedrals and churches (please bring a scarf/shawl if needed).',
      security: '🛃 Royal Palace (Palazzo dei Normanni): airport-style metal detector check at entrance (no pocket knives, scissors, glass bottles or large backpacks).',
      docs: '🪪 Reduced/free tickets: please bring valid ID cards (for school groups, official student list on school letterhead).'
    },
    Francese: {
      dress: '👗 Tenue lieux sacrés : épaules et genoux couverts obligatoires dans les cathédrales et églises (prévoir un foulard/châle si besoin).',
      security: '🛃 Palais des Normands : contrôle par portique de sécurité à l\'entrée (pas de canifs, ciseaux, bouteilles en verre ni gros sacs à dos).',
      docs: '🪪 Billets réduits/gratuits : merci d\'apporter une pièce d\'identité (et liste officielle de l\'établissement pour les groupes scolaires).'
    },
    Tedesco: {
      dress: '👗 Kleiderordnung Kirchen/Dom: Schultern und Knie müssen bedeckt sein (bitte ggf. ein Tuch mitbringen).',
      security: '🛃 Normannenpalast: Sicherheitskontrolle mit Metalldetektor am Eingang (keine Taschenmesser, Scheren, Glasflaschen oder große Rucksäcke).',
      docs: '🪪 Ermäßigte/freie Tickets: bitte gültigen Ausweis mitbringen (bei Schulklassen offizielle Teilnehmerliste der Schule).'
    },
    Spagnolo: {
      dress: '👗 Código de vestimenta en templos: hombros y rodillas cubiertos en catedrales e iglesias (traer chal o pañuelo si es necesario).',
      security: '🛃 Palacio de los Normandos: control de seguridad con arco detector de metales (sin navajas, tijeras, botellas de vidrio ni mochilas grandes).',
      docs: '🪪 Entradas reducidas/gratuitas: traer documento de identidad válido (grupos escolares: lista oficial sellada por el centro).'
    },
    Portoghese: {
      dress: '👗 Código de vestimenta em igrejas/catedrais: ombros e joelhos cobertos (traga um lenço/xale se necessário).',
      security: '🛃 Palácio dos Normandos: controlo de segurança com detetor de metais (sem canivetes, tesouras, garrafas de vidro ou mochilas grandes).',
      docs: '🪪 Bilhetes reduzidos/gratuitos: trazer documento de identificação válido (grupos escolares: lista oficial da escola).'
    }
  };
  const T = dict[lingua] || dict.Inglese;
  const out = [];
  if (flags.dress) out.push(T.dress);
  if (flags.security) out.push(T.security);
  if (flags.docs) out.push(T.docs);
  return out;
}

function messaggioVigiliaCapogruppo(s, includiPromemoria = true) {
  const p = db.profilo;
  const firma = [p.nome || 'La vostra guida', p.telefono].filter(Boolean).join(' · ');
  const luogo = s.puntoIncontro || 'il punto concordato';
  const dataIt = fmtData(s.data);
  const ora = s.ora || '09:00';
  const templates = {
    Inglese: `Hello${s.contatto ? ' ' + s.contatto : ''}! I am ${p.nome || 'your licensed tour guide'} for tomorrow's tour (${s.data}, ${ora}). I confirm our meeting at ${ora} at: ${luogo}.`,
    Francese: `Bonjour${s.contatto ? ' ' + s.contatto : ''} ! Je suis ${p.nome || 'votre guide conférencier'} pour la visite de demain (${s.data} à ${ora}). Je vous confirme notre rendez-vous à ${ora} à : ${luogo}.`,
    Tedesco: `Guten Tag${s.contatto ? ' ' + s.contatto : ''}! Ich bin ${p.nome || 'Ihre Reiseleitung'} für die morgige Führung (${s.data}, ${ora} Uhr). Ich bestätige unseren Treffpunkt um ${ora} Uhr in: ${luogo}.`,
    Spagnolo: `¡Hola${s.contatto ? ' ' + s.contatto : ''}! Soy ${p.nome || 'su guía oficial'} para la visita de mañana (${s.data}, ${ora}). Confirmo nuestro encuentro a las ${ora} en: ${luogo}.`,
    Portoghese: `Olá${s.contatto ? ' ' + s.contatto : ''}! Sou ${p.nome || 'o seu guia de turismo'} para o passeio de amanhã (${s.data}, ${ora}). Confirmo o nosso encontro às ${ora} em: ${luogo}.`,
    Italiano: `Buonasera${s.contatto ? ' ' + s.contatto : ''}! Sono ${p.nome || 'la guida turistica'} per la visita di domani (${dataIt}). Confermo il nostro incontro alle ore ${ora} presso: ${luogo}.`
  };
  const chiusure = {
    Inglese: `Looking forward to meeting you and the group! Best regards, ${firma}`,
    Francese: `Au plaisir de vous rencontrer ! Cordialement, ${firma}`,
    Tedesco: `Ich freue mich auf Sie und die Gruppe! Mit freundlichen Grüßen, ${firma}`,
    Spagnolo: `¡Hasta mañana! Un saludo, ${firma}`,
    Portoghese: `Até amanhã! Cumprimentos, ${firma}`,
    Italiano: `A domani! ${firma}`
  };
  const base = templates[s.lingua] || templates.Italiano;
  const saluto = chiusure[s.lingua] || chiusure.Italiano;
  const tips = includiPromemoria ? testiPromemoriaLingua(rilevaFlagsPratici(s), s.lingua || 'Italiano') : [];
  return tips.length ? `${base}\n\n${tips.join('\n')}\n\n${saluto}` : `${base} ${saluto}`;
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
  const flags = rilevaFlagsPratici(s);
  const haTips = Boolean(flags.dress || flags.security || flags.docs);
  const msgTl = messaggioVigiliaCapogruppo(s, true);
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
      ${haTips ? `<label class="chk small" style="margin-bottom:6px"><input type="checkbox" id="vigIncTips" checked> Includi promemoria pratici (dress code chiese / metal detector / documenti)</label>` : ''}
      <textarea id="vigTlTxt" rows="${haTips ? 6 : 4}">${esc(msgTl)}</textarea>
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
  $('#vigIncTips', dlg)?.addEventListener('change', e => {
    $('#vigTlTxt', dlg).value = messaggioVigiliaCapogruppo(s, e.target.checked);
  });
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

// ---------- 6. Esportazione Calendario (.ics – Google / Apple / Outlook) ----------
function icsEscape(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function icsDataOraLocale(dataISO, minTot) {
  const giorniExtra = Math.floor(minTot / 1440);
  const dEff = giorniExtra ? addDays(dataISO, giorniExtra) : dataISO;
  const m = ((Math.round(minTot) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${dEff.replace(/-/g, '')}T${hh}${mm}00`;
}

function costruisciVeventIcs(s) {
  if (!s?.data || !isRealDateISO(s.data)) return '';
  const ag = agenzia(s.agenziaId);
  const [ini, fin] = intervallo(s);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const tit = [
    s.titolo || percorsoTesto(s) || 'Visita guidata',
    ag?.nome ? `(${ag.nome})` : '',
    s.pax ? `${s.pax} pax` : ''
  ].filter(Boolean).join(' ');
  const slotsTxt = Object.entries(s.slots || {})
    .filter(([, v]) => v?.ora || v?.codice)
    .map(([id, v]) => `Slot ${sito(id)?.nome || id}: ${[v.ora, v.codice].filter(Boolean).join(' · ')}`)
    .join('\n');
  const desc = [
    ag?.nome ? `Agenzia: ${ag.nome}${s.rifAgenzia ? ' (rif. ' + s.rifAgenzia + ')' : ''}` : '',
    `Partecipanti: ${s.pax || '—'} · Lingua: ${s.lingua || 'Italiano'}`,
    s.puntoIncontro ? `Punto d'incontro: ${s.puntoIncontro}` : '',
    percorsoTesto(s) ? `Itinerario: ${percorsoTesto(s)}` : '',
    slotsTxt,
    s.tuttiABordo ? `🚢 Tutti a bordo nave: ${s.tuttiABordo}` : '',
    s.orarioLimite ? `Orario limite rientro: ${s.orarioLimite}` : '',
    s.contatto || s.telContatto ? `Capogruppo: ${[s.contatto, s.telContatto].filter(Boolean).join(' · ')}` : '',
    s.autista || s.telAutista ? `Autista: ${[s.autista, s.telAutista].filter(Boolean).join(' · ')}` : '',
    s.whispers && s.whispers !== 'nessuno' ? `Radioguide: ${s.whispers}${s.whispersNote ? ' (' + s.whispersNote + ')' : ''}` : '',
    s.esigenze ? `Esigenze: ${s.esigenze}` : '',
    s.note ? `Note: ${s.note}` : ''
  ].filter(Boolean).join('\n');

  return [
    'BEGIN:VEVENT',
    `UID:guidapa-${s.id}@guidapa.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${icsDataOraLocale(s.data, ini)}`,
    `DTEND:${icsDataOraLocale(s.data, fin)}`,
    `SUMMARY:${icsEscape(tit)}`,
    s.puntoIncontro ? `LOCATION:${icsEscape(s.puntoIncontro)}` : '',
    `DESCRIPTION:${icsEscape(desc)}`,
    `STATUS:${s.stato === 'confermata' || s.stato === 'svolta' ? 'CONFIRMED' : 'TENTATIVE'}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT12H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('Domani: ' + tit)}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT60M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('Tra 1 ora: ' + tit)}`,
    'END:VALARM',
    'END:VEVENT'
  ].filter(Boolean).join('\r\n');
}

function generaContenutoIcs(listaServizi) {
  const eventi = listaServizi.map(costruisciVeventIcs).filter(Boolean);
  if (!eventi.length) return '';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GuidaPA//Gestione Servizi Guida//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...eventi,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

function esportaIcsServizio(s) {
  if (!s?.data || !isRealDateISO(s.data)) { toast('Imposta prima una data valida per il servizio'); return; }
  const ics = generaContenutoIcs([s]);
  const slug = String(s.titolo || agenzia(s.agenziaId)?.nome || 'tour').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'tour';
  scarica(`guidapa_${s.data}_${slug}.ics`, ics, 'text/calendar;charset=utf-8');
  toast('📅 File calendario (.ics) scaricato: aprilo per salvarlo su Google/Apple Calendar');
}

function esportaIcsMese(mesePrefix) {
  const sv = db.servizi.filter(s => s.data?.startsWith(mesePrefix) && occupaAgenda(s)).sort(ordinaPerData);
  if (!sv.length) { toast('Nessun servizio attivo in questo mese da esportare'); return; }
  const ics = generaContenutoIcs(sv);
  scarica(`guidapa_agenda_${mesePrefix}.ics`, ics, 'text/calendar;charset=utf-8');
  toast(`📅 Esportati ${sv.length} servizi di ${mesePrefix} in formato .ics`);
}

// ---------- 7. Sollecito pagamento gentile (1 clic) ----------
function costruisciTestoSollecito(s) {
  const ag = agenzia(s.agenziaId);
  const p = db.profilo || {};
  const c = calcola(s);
  const sc = scadenzaPagamento(s);
  const oggi = oggiISO();
  const ggRitardo = sc && isRealDateISO(sc) ? Math.round((new Date(oggi + 'T00:00') - new Date(sc + 'T00:00')) / 86400000) : 0;
  const totDovuto = (c.ritenuta ? c.netto : c.totale) + c.speseAnticipate;
  const saluto = ag?.referente ? `Gentile ${ag.referente}` : `Gentile amministrazione${ag?.nome ? ' ' + ag.nome : ''}`;
  return [
    `${saluto},`,
    `spero tutto bene. Vi scrivo cortesemente come promemoria per il saldo della fattura${s.numFattura ? ' n. ' + s.numFattura : ''}${s.dataFattura ? ' del ' + fmtData(s.dataFattura) : ''}, relativa al servizio guida del ${fmtData(s.data)}${s.rifAgenzia ? ' (Vs. rif. ' + s.rifAgenzia + ')' : ''}${s.titolo ? ' – ' + s.titolo : ''}.`,
    `Importo da saldare: ${eur(totDovuto)}${c.speseAnticipate ? ` (di cui ${eur(c.speseAnticipate)} per spese anticipate documentate)` : ''}${sc ? ` · scadenza ${fmtData(sc)}${ggRitardo > 0 ? ` (${ggRitardo} giorni fa)` : ''}` : ''}.`,
    p.iban ? `Coordinate IBAN: ${p.iban}${p.nome ? ' (intestato a ' + p.nome + ')' : ''}.` : '',
    `Qualora aveste già provveduto al bonifico negli ultimi giorni, vi prego di non considerare questo messaggio.`,
    `Grazie per la collaborazione e cordiali saluti,`,
    [p.nome, p.telefono, p.email].filter(Boolean).join(' · ')
  ].filter(Boolean).join('\n\n');
}

function apriModaleSollecito(servizioOrId) {
  const s = typeof servizioOrId === 'object' ? servizioOrId : db.servizi.find(x => x.id === servizioOrId);
  if (!s) return;
  const ag = agenzia(s.agenziaId);
  const testo = costruisciTestoSollecito(s);
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <div class="row between modal-head">
      <h2>📨 Sollecito pagamento gentile</h2>
      <button type="button" class="btn small" id="solClose">✕</button>
    </div>
    <p class="small muted">${esc(ag?.nome || '—')} · Fattura ${esc(s.numFattura || 's.n.')}${s.dataFattura ? ' del ' + fmtData(s.dataFattura) : ''}${scadenzaPagamento(s) ? ' · Scadenza ' + fmtData(scadenzaPagamento(s)) : ''}</p>
    <textarea id="solTxt" rows="10">${esc(testo)}</textarea>
    <div class="row wrap actions">
      ${ag?.telefono ? `<a class="btn primary" target="_blank" id="solWa" href="#">📤 WhatsApp agenzia</a>` : ''}
      ${ag?.email ? `<a class="btn primary" id="solMail" href="#">✉️ Email agenzia</a>` : ''}
      <button type="button" class="btn" id="solCopy">📋 Copia testo</button>
      <span class="grow"></span>
      <button type="button" class="btn" id="solSegnaPagata">✔ Segna già incassata oggi</button>
    </div>`;
  dlg.showModal();
  $('#solClose', dlg).onclick = () => dlg.close();
  $('#solCopy', dlg).onclick = async () => {
    try { await navigator.clipboard.writeText($('#solTxt', dlg).value); toast('Testo sollecito copiato'); } catch {}
  };
  if ($('#solWa', dlg)) {
    $('#solWa', dlg).onclick = e => { e.currentTarget.href = waLink(ag.telefono, $('#solTxt', dlg).value); };
  }
  if ($('#solMail', dlg)) {
    $('#solMail', dlg).onclick = e => {
      const subj = `Promemoria saldo fattura${s.numFattura ? ' n. ' + s.numFattura : ''} – servizio del ${fmtData(s.data)}`;
      e.currentTarget.href = `mailto:${ag.email}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent($('#solTxt', dlg).value)}`;
    };
  }
  const btnPag = document.getElementById('solSegnaPagata');
  if (btnPag) {
    btnPag.onclick = () => {
      const dbRec = db.servizi.find(x => x.id === s.id);
      if (dbRec) {
        dbRec.stato = 'pagata';
        if (!dbRec.dataPagamento) dbRec.dataPagamento = oggiISO();
        save();
      }
      dlg.close();
      toast('💶 Servizio segnato come incassato!');
      render();
    };
  }
}

// ---------- 8. Estratto conto mensile per Agenzia + Fatturazione cumulativa in blocco ----------
function apriEstrattoContoAgenzia(agenziaId, filtroIniziale = '') {
  const ag = agenzia(agenziaId);
  if (!ag) return;
  const tuttiAg = db.servizi.filter(s => s.agenziaId === agenziaId && validoContabile(s)).sort(ordinaPerData);
  const mesiSet = new Set([oggiISO().slice(0, 7)]);
  tuttiAg.forEach(s => { if (s.data?.length >= 7) mesiSet.add(s.data.slice(0, 7)); });
  const mesi = [...mesiSet].sort().reverse();
  const haDaFatt = tuttiAg.some(s => s.stato === 'svolta' || (s.stato === 'confermata' && s.data < oggiISO()));
  let periodo = filtroIniziale || (haDaFatt ? 'da_fatturare' : mesi[0]);
  let deselezionati = new Set();

  const dlg = $('#modal');
  const filtra = () => {
    const oggi = oggiISO();
    if (periodo === 'da_fatturare') return tuttiAg.filter(s => s.stato === 'svolta' || (s.stato === 'confermata' && s.data < oggi));
    if (periodo === 'da_incassare') return tuttiAg.filter(s => s.stato === 'fatturata');
    return tuttiAg.filter(s => s.data?.startsWith(periodo));
  };

  const draw = () => {
    const righe = filtra();
    const selRighe = righe.filter(s => !deselezionati.has(s.id));
    const totCompensi = selRighe.reduce((a, s) => a + calcola(s).totale, 0);
    const totNetto = selRighe.reduce((a, s) => a + calcola(s).netto, 0);
    const totSpese = selRighe.reduce((a, s) => a + calcola(s).speseAnticipate, 0);
    const usaRitenuta = (db.profilo?.regimeFiscale || 'forfettario') === 'ritenuta';
    const totDaBonificare = (usaRitenuta ? totNetto : totCompensi) + totSpese;

    const testoProforma = () => {
      const p = db.profilo || {};
      return [
        `RIEPILOGO SERVIZI GUIDA – ${ag.nome}`,
        `Periodo: ${periodo === 'da_fatturare' ? 'Servizi da fatturare' : periodo === 'da_incassare' ? 'Fatture in attesa di saldo' : periodo}`,
        '',
        ...selRighe.map((s, i) => {
          const c = calcola(s);
          return `${i + 1}. ${fmtData(s.data)} (${s.ora}) – ${s.titolo || percorsoTesto(s) || 'Visita guidata'}${s.rifAgenzia ? ' [rif. ' + s.rifAgenzia + ']' : ''}${s.isPenale ? ' [PENALE ' + c.pctPenale + '%]' : ''}: ${eur(c.totale)}${c.speseAnticipate ? ' + spese ant. ' + eur(c.speseAnticipate) : ''}`;
        }),
        '',
        `Totale compensi (${selRighe.length} servizi): ${eur(totCompensi)}`,
        usaRitenuta ? `Netto al netto ritenuta d'acconto: ${eur(totNetto)}` : '',
        totSpese ? `Rimborso spese anticipate in nome e per conto (esenti art. 15): ${eur(totSpese)}` : '',
        `TOTALE DA CORRISPONDERE: ${eur(totDaBonificare)}`,
        p.iban ? `IBAN: ${p.iban} (${p.nome || ''})` : '',
        p.nome ? `\n${p.nome} · ${p.telefono || ''}` : ''
      ].filter(Boolean).join('\n');
    };

    $('#modalBody').innerHTML = `
      <div class="row between modal-head no-print">
        <h2>🧾 Estratto conto – ${esc(ag.nome)}</h2>
        <button type="button" class="btn small" id="ecClose">✕</button>
      </div>
      <div class="row wrap no-print" style="margin-bottom:10px">
        <label class="f grow"><span>Periodo / Stato</span>
          <select id="ecPeriodo">
            <option value="da_fatturare" ${periodo === 'da_fatturare' ? 'selected' : ''}>📌 Da fatturare (svolti non ancora fatturati)</option>
            <option value="da_incassare" ${periodo === 'da_incassare' ? 'selected' : ''}>⏳ Fatturati da incassare</option>
            ${mesi.map(m => `<option value="${esc(m)}" ${periodo === m ? 'selected' : ''}>📅 Mese ${esc(m)}</option>`).join('')}
          </select>
        </label>
      </div>

      ${righe.length ? `
        <div class="table-wrap">
          <table class="tot tot-multi">
            <tr>
              <td class="no-print"><input type="checkbox" id="ecAll" ${selRighe.length === righe.length ? 'checked' : ''}></td>
              <td><b>Data</b></td>
              <td><b>Servizio / Rif.</b></td>
              <td><b>Stato</b></td>
              <td><b>Spese ant.</b></td>
              <td><b>Compenso</b></td>
            </tr>
            ${righe.map(s => {
              const c = calcola(s);
              const on = !deselezionati.has(s.id);
              return `<tr>
                <td class="no-print"><input type="checkbox" data-ecid="${esc(s.id)}" ${on ? 'checked' : ''}></td>
                <td>${fmtData(s.data)}</td>
                <td><b>${esc(s.titolo || percorsoTesto(s) || 'Tour')}</b>${s.rifAgenzia ? `<br><small class="muted">rif. ${esc(s.rifAgenzia)}</small>` : ''}${s.numFattura ? `<br><small class="muted">Fatt. ${esc(s.numFattura)}</small>` : ''}</td>
                <td><span class="badge b-${esc(s.stato)}">${esc(statoLabel(s.stato))}</span></td>
                <td>${c.speseAnticipate ? eur(c.speseAnticipate) : '—'}</td>
                <td><b>${eur(c.totale)}</b></td>
              </tr>`;
            }).join('')}
          </table>
        </div>
        <div class="panel" style="margin-top:10px;background:#fffaf3">
          <div class="row between"><span>Servizi selezionati: <b>${selRighe.length}</b> · Compensi: <b>${eur(totCompensi)}</b>${totSpese ? ` · Spese anticipate: <b>${eur(totSpese)}</b>` : ''}</span><b>Totale a pagare: ${eur(totDaBonificare)}</b></div>
        </div>

        <div class="row wrap actions no-print">
          <button type="button" class="btn" id="ecCopy">📋 Copia riepilogo</button>
          ${ag.telefono ? `<a class="btn" target="_blank" id="ecWa" href="#">📤 WhatsApp</a>` : ''}
          ${ag.email ? `<a class="btn" id="ecMail" href="#">✉️ Email</a>` : ''}
          <button type="button" class="btn" id="ecPrint">🖨️ Stampa / PDF</button>
        </div>

        <fieldset class="no-print" style="margin-top:12px">
          <legend>⚡ Fatturazione o incasso cumulativo (${selRighe.length} servizi selezionati)</legend>
          <div class="row wrap">
            ${field('Imposta stato', `<select id="ecNuovoStato">
              <option value="fatturata" ${periodo === 'da_incassare' ? '' : 'selected'}>🧾 Segna come Fatturata</option>
              <option value="pagata" ${periodo === 'da_incassare' ? 'selected' : ''}>💶 Segna come Pagata (incassata)</option>
            </select>`)}
            ${field('N° fattura cumulativa', `<input id="ecNumFatt" placeholder="es. 24/2026" value="${esc(selRighe.find(x => x.numFattura)?.numFattura || '')}">`)}
            ${field('Data fattura', `<input id="ecDataFatt" type="date" value="${esc(selRighe.find(x => x.dataFattura)?.dataFattura || oggiISO())}">`)}
            ${field('Data incasso (se pagata)', `<input id="ecDataPag" type="date" value="${oggiISO()}">`)}
          </div>
          <button type="button" class="btn primary" id="ecApply" ${selRighe.length ? '' : 'disabled'}>✅ Applica ai ${selRighe.length} servizi selezionati</button>
        </fieldset>
      ` : '<p class="muted">Nessun servizio trovato per questa agenzia nel filtro selezionato.</p>'}`;

    $('#ecClose', dlg).onclick = () => dlg.close();
    $('#ecPeriodo', dlg).onchange = e => { periodo = e.target.value; deselezionati.clear(); draw(); };
    $('#ecAll', dlg)?.addEventListener('change', e => {
      if (e.target.checked) deselezionati.clear();
      else righe.forEach(s => deselezionati.add(s.id));
      draw();
    });
    $$('[data-ecid]', dlg).forEach(cb => cb.onchange = () => {
      if (cb.checked) deselezionati.delete(cb.dataset.ecid);
      else deselezionati.add(cb.dataset.ecid);
      draw();
    });
    $('#ecCopy', dlg)?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(testoProforma()); toast('Riepilogo copiato negli appunti'); } catch {}
    });
    if ($('#ecWa', dlg)) $('#ecWa', dlg).onclick = e => { e.currentTarget.href = waLink(ag.telefono, testoProforma()); };
    if ($('#ecMail', dlg)) {
      $('#ecMail', dlg).onclick = e => {
        e.currentTarget.href = `mailto:${ag.email}?subject=${encodeURIComponent('Riepilogo servizi guida – ' + ag.nome)}&body=${encodeURIComponent(testoProforma())}`;
      };
    }
    $('#ecPrint', dlg)?.addEventListener('click', () => window.print());
    $('#ecApply', dlg)?.addEventListener('click', () => {
      if (!selRighe.length) return;
      const st = $('#ecNuovoStato', dlg).value;
      const nf = $('#ecNumFatt', dlg).value.trim();
      const df = $('#ecDataFatt', dlg).value;
      const dp = $('#ecDataPag', dlg).value;
      selRighe.forEach(s => {
        s.stato = st;
        if (nf) s.numFattura = nf;
        if (df) s.dataFattura = df;
        if (st === 'pagata' && dp) s.dataPagamento = dp;
      });
      save();
      toast(`✅ Aggiornati ${selRighe.length} servizi come "${statoLabel(st)}"`);
      render();
      draw();
    });
  };

  dlg.showModal();
  draw();
}
