/* GuidaPA – Funzioni ispirate a TourForge Baseline:
   1. Mappa interattiva integrata (Leaflet + OpenStreetMap) con tappe, GPS live, Bagni, Bus e POI
   2. Geofencing GPS automatico alle tappe (avviso arrivo entro raggio e promemoria uscita)
   3. "Cartelletta digitale" di tavole e immagini didattiche zoomabili per ogni sito
   4. "Punti di fiducia della guida" (POI personali fuori preventivo)
   5. "Ripasso vocale in cuffia" (SpeechSynthesis con frasi spezzate, Play/Pausa/Stop/Velocità)
   6. "Scheda Ospiti" via QR (#/ospiti/...) + apertura intelligente Apple Maps / Google Maps */

const POI_CATS = {
  pausa: { ico: '🍰', l: 'Pasticceria / Pausa caffè' },
  artigianato: { ico: '🎨', l: 'Bottega artigiana' },
  foto: { ico: '📸', l: 'Punto panoramico / Foto' },
  ombra: { ico: '🌳', l: 'Ombra / Sosta gruppo' },
  acqua: { ico: '🚰', l: 'Acqua / Fontanella' },
  altro: { ico: '⭐', l: 'Altro punto utile' }
};

// ---------- Link mappe intelligenti (Apple Maps su iPhone/iPad, Google Maps altrove) ----------
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const coordValida = (lat, lng) => lat !== '' && lng !== '' && lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

function urlAppleMaps(lat, lng, query = '') {
  if (coordValida(lat, lng)) return `https://maps.apple.com/?daddr=${Number(lat)},${Number(lng)}&dirflg=w`;
  return `https://maps.apple.com/?q=${encodeURIComponent(String(query || ''))}`;
}
function urlGoogleMapsPunto(lat, lng, query = '') {
  if (coordValida(lat, lng)) return `https://www.google.com/maps/dir/?api=1&destination=${Number(lat)},${Number(lng)}&travelmode=walking`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(query || ''))}`;
}
function urlMappaSmart(lat, lng, query = '') {
  return isIOS() ? urlAppleMaps(lat, lng, query) : urlGoogleMapsPunto(lat, lng, query);
}

// ---------- 1 & 2. Mappa interattiva Leaflet + Geofencing GPS ----------
let leafletMap = null;
let leafletResizeTimer = null;
let leafletLayers = {};
let mapUiState = { poi: true, bagni: false, bus: false, sat: false };
let gpsWatchId = null;
let gpsServizioId = null;
let ultimaPosGps = null;
let mapAutoFollow = true;
let geofenceAvvisati = new Set();

function distMetri(lat1, lng1, lat2, lng2) {
  const km = distanzaKm({ lat: lat1, lng: lng1 }, { lat: lat2, lng: lng2 });
  return km == null ? null : Math.round(km * 1000);
}

function creaIconaDiv(html, cls = 'mk-pin', size = [30, 30]) {
  return L.divIcon({ html, className: cls, iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2] });
}

const ROUTE_CACHE_KEY = 'guidapa_routes_v1';

function leggiCachePercorsi() {
  try { return JSON.parse(localStorage.getItem(ROUTE_CACHE_KEY) || '{}'); } catch { return {}; }
}

function salvaCachePercorso(key, val) {
  try {
    const c = leggiCachePercorsi();
    c[key] = val;
    const keys = Object.keys(c);
    if (keys.length > 25) delete c[keys[0]];
    localStorage.setItem(ROUTE_CACHE_KEY, JSON.stringify(c));
  } catch {}
}

async function fetchOsrmTratto(mode, pts) {
  const key = `${mode}:${pts.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(';')}`;
  const cached = leggiCachePercorsi()[key];
  if (cached?.coords?.length >= 2) return cached;

  const coordStr = pts.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';');
  const endpoints = mode === 'foot'
    ? [`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordStr}?overview=full&geometries=geojson`]
    : [
        `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
        `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`
      ];

  for (const url of endpoints) {
    try {
      const r = await fetchConTimeout(url, {}, 5000);
      if (!r || !r.ok) continue;
      const j = await r.json();
      const rt = j?.routes?.[0];
      const raw = rt?.geometry?.coordinates;
      if (Array.isArray(raw) && raw.length >= 2) {
        const out = {
          mode,
          distM: Math.round(rt.distance || 0),
          durMin: Math.max(1, Math.round((rt.duration || 0) / 60)),
          coords: raw.map(c => [Number(c[1].toFixed(5)), Number(c[0].toFixed(5))])
        };
        salvaCachePercorso(key, out);
        return out;
      }
    } catch { /* offline o ambiente di test senza rete: mantiene linea di fallback */ }
  }
  return null;
}

async function calcolaTracciatoStradale(coordsPercorso) {
  const punti = coordsPercorso.filter((pt, i, a) =>
    i === 0 || distMetri(a[i - 1][0], a[i - 1][1], pt[0], pt[1]) >= 15
  );
  if (punti.length < 2) return [];

  // Raggruppa tratte consecutive per modalità: a piedi (<= 2,5 km) o in bus/auto (> 2,5 km, es. Palermo-Monreale)
  const gruppi = [];
  for (let i = 0; i < punti.length - 1; i++) {
    const d = distMetri(punti[i][0], punti[i][1], punti[i + 1][0], punti[i + 1][1]) || 0;
    const mode = d > 2500 ? 'car' : 'foot';
    const last = gruppi[gruppi.length - 1];
    if (last && last.mode === mode) last.pts.push(punti[i + 1]);
    else gruppi.push({ mode, pts: [punti[i], punti[i + 1]] });
  }

  const risultati = await Promise.all(gruppi.map(async g => {
    const seg = await fetchOsrmTratto(g.mode, g.pts);
    return seg || { mode: g.mode, distM: 0, durMin: 0, coords: g.pts, fallback: true };
  }));
  return risultati;
}

function montaMappaTour(containerId, s, { mostraControlliLayer = true } = {}) {
  const wrap = document.getElementById(containerId);
  if (!wrap || typeof L === 'undefined') return null;

  let showPoi = mapUiState.poi, showBagni = mapUiState.bagni, showBus = mapUiState.bus;
  const gmapsFull = typeof urlGoogleMapsPercorso === 'function' ? urlGoogleMapsPercorso(s) : '';
  wrap.innerHTML = `
    ${mostraControlliLayer ? `<div class="map-bar small">
      <label class="chk inline"><input type="checkbox" id="mpPoi" ${showPoi ? 'checked' : ''}> ⭐ Miei POI</label>
      <label class="chk inline"><input type="checkbox" id="mpBagni" ${showBagni ? 'checked' : ''}> 🚻 Bagni</label>
      <label class="chk inline"><input type="checkbox" id="mpBus" ${showBus ? 'checked' : ''}> 🚌 Stalli Bus</label>
      <label class="chk inline"><input type="checkbox" id="mpSat" ${mapUiState.sat ? 'checked' : ''}> 🛰️ Satellite</label>
      <span id="mpRouteInfo" class="muted"></span>
      <span class="grow"></span>
      <button type="button" class="btn small" id="mpCenter" title="Centra sulla mia posizione GPS">🎯 Centra GPS</button>
      <button type="button" class="btn small" id="mpFit" title="Inquadra tutto il percorso">🗺️ Tutto</button>
      ${gmapsFull ? `<a class="btn small" href="${esc(gmapsFull)}" target="_blank" rel="noopener" title="Apri l'intero itinerario su Google Maps">↗ Google Maps</a>` : ''}
    </div>` : ''}
    <div id="${containerId}_canvas" class="map-canvas"></div>`;

  const canvasEl = document.getElementById(`${containerId}_canvas`);
  if (leafletResizeTimer) { clearTimeout(leafletResizeTimer); leafletResizeTimer = null; }
  if (leafletMap) { try { leafletMap.remove(); } catch {} leafletMap = null; }

  const map = L.map(canvasEl, { zoomControl: true, attributionControl: true });
  leafletMap = map;
  // OpenStreetMap.de (dettaglio vicoli/monumenti) con fallback automatico Esri Street + Esri Satellite:
  // funzionano sia da file:// locale (nessuna API key né blocco Referer) sia su GitHub Pages (HTTPS).
  const layerOsmDe = L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  });
  const layerEsriStrade = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: '© Esri'
  });
  const layerSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: '© Esri'
  });
  let layerStradeAttivo = layerOsmDe;
  let tileErrCount = 0;
  layerOsmDe.on('tileerror', () => {
    tileErrCount++;
    if (tileErrCount >= 2 && layerStradeAttivo === layerOsmDe) {
      layerStradeAttivo = layerEsriStrade;
      if (map.hasLayer(layerOsmDe)) {
        map.removeLayer(layerOsmDe);
        layerEsriStrade.addTo(map);
      }
    }
  });
  if (mapUiState.sat) layerSat.addTo(map);
  else layerStradeAttivo.addTo(map);

  map.on('dragstart', () => { mapAutoFollow = false; });

  const grpRoute = L.layerGroup().addTo(map);
  const grpTour = L.layerGroup().addTo(map);
  const grpExtra = L.layerGroup().addTo(map);
  const grpGps = L.layerGroup().addTo(map);
  leafletLayers = { grpRoute, grpTour, grpExtra, grpGps };

  const coordsPercorso = [];
  const start = risolviPuntoIncontro(s);
  if (start?.lat != null) {
    coordsPercorso.push([start.lat, start.lng]);
    L.marker([start.lat, start.lng], {
      icon: creaIconaDiv('<div class="mk-badge mk-start">🚩</div>', 'mk-wrap', [32, 32])
    }).bindPopup(`<b>🚩 Punto d'incontro</b><br>${esc(s.puntoIncontro || start.nome)}`).addTo(grpTour);
  }

  const T = s.tour || {};
  (s.tappe || []).forEach((id, idx) => {
    const t = sito(id);
    if (!t || t.lat == null || t.lng == null) return;
    coordsPercorso.push([t.lat, t.lng]);
    const r = T.tappe?.[idx] || {};
    const cls = r.fine ? 'mk-done' : r.inizio ? 'mk-now' : 'mk-todo';
    const slot = s.slots?.[id];
    const m = L.marker([t.lat, t.lng], {
      icon: creaIconaDiv(`<div class="mk-badge ${cls}">${idx + 1}</div>`, 'mk-wrap', [30, 30])
    }).addTo(grpTour);
    m.bindPopup(`
      <b>${idx + 1}. ${esc(t.nome)}</b><br>
      <span class="small muted">~${t.durata}' · ${t.coperto ? '🏛️ Al coperto' : '☀️ All\'aperto'}</span>
      ${slot?.ora || slot?.codice ? `<br><span class="small">🎟️ Slot ${esc(slot.ora || '')} ${esc(slot.codice || '')}</span>` : ''}
      ${t.note ? `<br><span class="small">${esc(t.note)}</span>` : ''}
      <br><a href="${esc(urlMappaSmart(t.lat, t.lng, t.nome))}" target="_blank" rel="noopener">🧭 Indicazioni</a>
    `);
  });

  // Punto di ritrovo attivo se impostato in Modalità Tour
  if (T.raccolta?.coords) {
    const [rlat, rlng] = T.raccolta.coords.split(',').map(Number);
    if (rlat && rlng) {
      L.marker([rlat, rlng], {
        icon: creaIconaDiv('<div class="mk-badge mk-meet">📍</div>', 'mk-wrap', [32, 32])
      }).bindPopup(`<b>📍 Ritrovo gruppo${T.raccolta.ora ? ' ore ' + esc(T.raccolta.ora) : ''}</b><br>${esc(T.raccolta.luogo || '')}`).addTo(grpTour);
    }
  }

  let boundsPercorso = coordsPercorso;
  if (coordsPercorso.length >= 2) {
    // Mostra subito il collegamento provvisorio, poi lo sostituisce col tracciato reale lungo strade e vicoli
    L.polyline(coordsPercorso, { color: '#b5432a', weight: 3, opacity: 0.45, dashArray: '6, 6' }).addTo(grpRoute);
    calcolaTracciatoStradale(coordsPercorso).then(segmenti => {
      if (leafletMap !== map || !segmenti.length) return;
      grpRoute.clearLayers();
      const tuttiPunti = [];
      let totDistM = 0, totMin = 0, haStradale = false;
      segmenti.forEach(seg => {
        tuttiPunti.push(...seg.coords);
        if (!seg.fallback) { haStradale = true; totDistM += seg.distM; totMin += seg.durMin; }
        const col = seg.mode === 'car' ? '#1f6f8b' : '#b5432a';
        if (seg.fallback) {
          L.polyline(seg.coords, { color: col, weight: 4, opacity: 0.75, dashArray: '8, 6' }).addTo(grpRoute);
        } else {
          L.polyline(seg.coords, { color: '#ffffff', weight: 8, opacity: 0.85, lineJoin: 'round', lineCap: 'round' }).addTo(grpRoute);
          const line = L.polyline(seg.coords, {
            color: col, weight: 5, opacity: 0.92, lineJoin: 'round', lineCap: 'round',
            dashArray: seg.mode === 'car' ? '10, 6' : null
          }).addTo(grpRoute);
          if (seg.distM) {
            const km = (seg.distM / 1000).toFixed(1).replace('.', ',');
            line.bindPopup(`${seg.mode === 'car' ? '🚌 Tratto stradale' : '🚶 Percorso pedonale'}: <b>${km} km</b> (~${seg.durMin} min)`);
          }
        }
      });
      if (tuttiPunti.length >= 2) boundsPercorso = tuttiPunti;
      const infoEl = document.getElementById('mpRouteInfo');
      if (infoEl && haStradale && totDistM > 0) {
        const kmTot = (totDistM / 1000).toFixed(1).replace('.', ',');
        infoEl.textContent = `· 🚶 ${kmTot} km`;
      }
    });
  }

  const fitPercorso = () => {
    if (boundsPercorso.length >= 2) map.fitBounds(boundsPercorso, { padding: [28, 28] });
    else if (coordsPercorso.length === 1) map.setView(coordsPercorso[0], 16);
    else map.setView([38.1157, 13.3614], 14);
  };
  fitPercorso();
  leafletResizeTimer = setTimeout(() => {
    leafletResizeTimer = null;
    if (leafletMap === map && canvasEl.isConnected) {
      try { map.invalidateSize(); } catch {}
    }
  }, 120);

  const disegnaExtra = () => {
    grpExtra.clearLayers();
    const zoneTour = new Set((s.tappe || []).map(id => sito(id)?.zona).filter(Boolean));
    if (!zoneTour.size) zoneTour.add('Palermo');

    if (showPoi) {
      (db.pois || []).filter(p => p.lat != null && (!zoneTour.size || zoneTour.has(p.zona))).forEach(p => {
        const ico = POI_CATS[p.cat]?.ico || '⭐';
        L.marker([p.lat, p.lng], {
          icon: creaIconaDiv(`<div class="mk-poi">${ico}</div>`, 'mk-wrap', [26, 26])
        }).bindPopup(`<b>${ico} ${esc(p.nome)}</b><br><span class="small">${esc(p.note || '')}</span><br><a href="${esc(urlMappaSmart(p.lat, p.lng, p.nome))}" target="_blank" rel="noopener">🧭 Indicazioni</a>`).addTo(grpExtra);
      });
    }
    zoneTour.forEach(z => {
      const lz = LOGISTICA_ZONE[z];
      if (!lz) return;
      if (showBagni) {
        lz.bagni.forEach(b => {
          L.marker([b.lat, b.lng], {
            icon: creaIconaDiv('<div class="mk-poi">🚻</div>', 'mk-wrap', [26, 26])
          }).bindPopup(`<b>🚻 ${esc(b.nome)}</b><br><span class="small">${esc(b.note)}</span><br><a href="${esc(urlMappaSmart(b.lat, b.lng, b.nome))}" target="_blank" rel="noopener">🧭 Indicazioni</a>`).addTo(grpExtra);
        });
      }
      if (showBus) {
        lz.bus.forEach(b => {
          L.marker([b.lat, b.lng], {
            icon: creaIconaDiv('<div class="mk-poi">🚌</div>', 'mk-wrap', [26, 26])
          }).bindPopup(`<b>🚌 ${esc(b.nome)}</b><br><span class="small">${esc(b.note)}</span><br><a href="${esc(urlMappaSmart(b.lat, b.lng, b.nome))}" target="_blank" rel="noopener">🧭 Indicazioni</a>`).addTo(grpExtra);
        });
      }
    });
  };
  disegnaExtra();

  if (ultimaPosGps) aggiornaPallinoGps(ultimaPosGps.lat, ultimaPosGps.lng, false);

  if (mostraControlliLayer) {
    document.getElementById('mpPoi').onchange = e => { showPoi = mapUiState.poi = e.target.checked; disegnaExtra(); };
    document.getElementById('mpBagni').onchange = e => { showBagni = mapUiState.bagni = e.target.checked; disegnaExtra(); };
    document.getElementById('mpBus').onchange = e => { showBus = mapUiState.bus = e.target.checked; disegnaExtra(); };
    document.getElementById('mpSat').onchange = e => {
      mapUiState.sat = e.target.checked;
      if (e.target.checked) { map.removeLayer(layerStradeAttivo); layerSat.addTo(map); }
      else { map.removeLayer(layerSat); layerStradeAttivo.addTo(map); }
    };
    document.getElementById('mpFit').onclick = fitPercorso;
    document.getElementById('mpCenter').onclick = () => {
      mapAutoFollow = true;
      if (ultimaPosGps) { map.setView([ultimaPosGps.lat, ultimaPosGps.lng], 17); }
      else if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
          ultimaPosGps = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
          aggiornaPallinoGps(ultimaPosGps.lat, ultimaPosGps.lng, true);
        }, () => toast('Attiva il GPS sul dispositivo'));
      }
    };
  }
  return map;
}

function aggiornaPallinoGps(lat, lng, centra = false) {
  if (!leafletMap || !leafletLayers.grpGps) return;
  leafletLayers.grpGps.clearLayers();
  L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 })
    .bindPopup('📍 La tua posizione attuale')
    .addTo(leafletLayers.grpGps);
  if (centra || mapAutoFollow) leafletMap.panTo([lat, lng]);
}

function apriMappaInternaModale(s) {
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <div class="row between modal-head">
      <h2>🗺️ Mappa interattiva itinerario</h2>
      <button type="button" class="btn small" id="mpModClose">✕</button>
    </div>
    <div id="mpModWrap"></div>`;
  dlg.showModal();
  $('#mpModClose', dlg).onclick = () => dlg.close();
  montaMappaTour('mpModWrap', s, { mostraControlliLayer: true });
}

// Geofencing GPS attivo durante la Modalità Tour
function valutaGeofencePosizione(s, lat, lng) {
  ultimaPosGps = { lat, lng };
  aggiornaPallinoGps(lat, lng, false);
  const T = s.tour || {};

  // Aggiorna chip distanza su ogni tappa visibile
  (s.tappe || []).forEach((id, idx) => {
    const t = sito(id);
    const chip = document.querySelector(`[data-dist-idx="${idx}"]`);
    if (chip && t?.lat != null) {
      const m = distMetri(lat, lng, t.lat, t.lng);
      chip.textContent = m != null ? (m < 1000 ? `📍 ${m}m` : `📍 ${(m / 1000).toFixed(1)}km`) : '';
    }
  });

  const box = document.getElementById('geofenceBanner');
  if (!box) return;

  // 1. Controlla se ti sei allontanata troppo da una tappa lasciata aperta
  for (let i = 0; i < (s.tappe || []).length; i++) {
    const r = T.tappe?.[i];
    if (r?.inizio && !r?.fine) {
      const t = sito(s.tappe[i]);
      const d = t?.lat != null ? distMetri(lat, lng, t.lat, t.lng) : null;
      const sogliaUscita = (num(t?.raggio) || 85) + 110;
      if (d != null && d > sogliaUscita && !geofenceAvvisati.has(`out_${s.id}_${i}`)) {
        geofenceAvvisati.add(`out_${s.id}_${i}`);
        if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
        box.innerHTML = `<div class="warn row between">
          <span>🚶 Sei a <b>${d}m</b> da <b>${esc(t.nome)}</b>: vuoi chiudere la tappa?</span>
          <button type="button" class="btn small primary" id="gfEndBtn">■ Chiudi tappa</button>
        </div>`;
        document.getElementById('gfEndBtn').onclick = () => {
          document.querySelector(`[data-end="${i}"]`)?.click();
        };
        return;
      }
    }
  }

  // 2. Controlla se sei entrata nel raggio (default 85m) di una tappa non ancora iniziata
  for (let i = 0; i < (s.tappe || []).length; i++) {
    const r = T.tappe?.[i];
    if (r?.inizio) continue;
    const t = sito(s.tappe[i]);
    const d = t?.lat != null ? distMetri(lat, lng, t.lat, t.lng) : null;
    const soglia = num(t?.raggio) || 85;
    if (d != null && d <= soglia && !geofenceAvvisati.has(`in_${s.id}_${i}`)) {
      geofenceAvvisati.add(`in_${s.id}_${i}`);
      if (navigator.vibrate) navigator.vibrate(50);
      const slot = s.slots?.[s.tappe[i]];
      box.innerHTML = `<div class="ok row between">
        <span>📍 Sei arrivata a <b>${esc(t.nome)}</b> (${d}m)${slot?.codice ? ` · Voucher: <b>${esc(slot.codice)}</b>` : ''}!</span>
        <div class="row">
          <button type="button" class="btn small primary" id="gfStartBtn">▶ Inizia tappa</button>
          <button type="button" class="btn small" id="gfHideBtn">✕</button>
        </div>
      </div>`;
      document.getElementById('gfStartBtn').onclick = () => document.querySelector(`[data-start="${i}"]`)?.click();
      document.getElementById('gfHideBtn').onclick = () => { box.innerHTML = ''; };
      return;
    }
  }
}

function fermaGeofenceTour(silenzioso = false) {
  if (gpsWatchId != null) {
    try { navigator.geolocation?.clearWatch(gpsWatchId); } catch {}
    gpsWatchId = null;
    gpsServizioId = null;
    if (!silenzioso) toast('📡 Rilevamento GPS continuo disattivato');
  }
}

function toggleGeofenceTour(s, onStatoChange) {
  if (gpsWatchId != null) {
    fermaGeofenceTour(false);
    onStatoChange?.(false);
    return;
  }
  if (!navigator.geolocation) { toast('GPS non supportato dal browser'); return; }
  gpsServizioId = s.id;
  gpsWatchId = navigator.geolocation.watchPosition(
    pos => {
      const live = db.servizi.find(x => x.id === gpsServizioId);
      if (!live) { fermaGeofenceTour(true); return; }
      valutaGeofencePosizione(live, pos.coords.latitude, pos.coords.longitude);
    },
    () => toast('Segnale GPS debole o permesso negato'),
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
  );
  onStatoChange?.(true);
  toast('📡 Rilevamento GPS tappe attivato');
}

// ---------- 3. "Cartelletta digitale" di tavole e immagini zoomabili ----------
const MEDIA_DB_NAME = 'guidapa_media_v1';
const MEDIA_STORE = 'files';
const mediaMemCache = new Map();

function apriMediaDb() {
  return new Promise((resolve, reject) => {
    // Su apertura locale file:// (origine opaca) Chromium non completa indexedDB.open: usa fallback controllato
    if (!('indexedDB' in window) || !location.protocol.startsWith('http')) {
      reject(new Error('IndexedDB non disponibile su protocollo locale'));
      return;
    }
    try {
      const req = indexedDB.open(MEDIA_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(MEDIA_STORE)) idb.createObjectStore(MEDIA_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Errore apertura IndexedDB'));
      req.onblocked = () => reject(new Error('IndexedDB bloccato'));
    } catch (e) {
      reject(e);
    }
  });
}

async function idbSalvaMedia(mediaId, dataUrl) {
  const idb = await apriMediaDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(MEDIA_STORE, 'readwrite');
    tx.objectStore(MEDIA_STORE).put(dataUrl, mediaId);
    tx.oncomplete = () => { mediaMemCache.set(mediaId, dataUrl); idb.close(); resolve(true); };
    tx.onerror = () => { idb.close(); reject(tx.error || new Error('Errore salvataggio IndexedDB')); };
  });
}

async function idbLeggiMedia(mediaId) {
  if (mediaMemCache.has(mediaId)) return mediaMemCache.get(mediaId);
  try {
    const idb = await apriMediaDb();
    return await new Promise(resolve => {
      const tx = idb.transaction(MEDIA_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_STORE).get(mediaId);
      req.onsuccess = () => {
        if (req.result) mediaMemCache.set(mediaId, req.result);
        idb.close();
        resolve(req.result || '');
      };
      req.onerror = () => { idb.close(); resolve(''); };
    });
  } catch {
    return '';
  }
}

async function idbEliminaMedia(mediaId) {
  mediaMemCache.delete(mediaId);
  try {
    const idb = await apriMediaDb();
    await new Promise(resolve => {
      const tx = idb.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).delete(mediaId);
      tx.oncomplete = () => { idb.close(); resolve(); };
      tx.onerror = () => { idb.close(); resolve(); };
    });
  } catch {}
}

async function idbEsportaTuttiMedia() {
  const out = {};
  mediaMemCache.forEach((v, k) => { if (v) out[k] = v; });
  try {
    const idb = await apriMediaDb();
    await new Promise(resolve => {
      const tx = idb.transaction(MEDIA_STORE, 'readonly');
      const store = tx.objectStore(MEDIA_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          out[cur.key] = cur.value;
          cur.continue();
        } else {
          idb.close();
          resolve();
        }
      };
      req.onerror = () => { idb.close(); resolve(); };
    });
  } catch {}
  return out;
}

async function idbImportaTuttiMedia(mediaMap) {
  if (!mediaMap || typeof mediaMap !== 'object') return;
  const entries = Object.entries(mediaMap).filter(([k, v]) => k && typeof v === 'string' && v.startsWith('data:image/'));
  entries.forEach(([k, v]) => mediaMemCache.set(k, v));
  if (!entries.length) return;
  try {
    const idb = await apriMediaDb();
    await new Promise(resolve => {
      const tx = idb.transaction(MEDIA_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE);
      entries.forEach(([k, v]) => store.put(v, k));
      tx.oncomplete = () => { idb.close(); resolve(); };
      tx.onerror = () => { idb.close(); resolve(); };
    });
  } catch {}
}

function tavoleDelSito(idSito) {
  const st = sito(idSito);
  const pre = (typeof TAVOLE_SVG !== 'undefined' && TAVOLE_SVG[idSito]) ? TAVOLE_SVG[idSito].map(x => ({
    titolo: x.titolo,
    didascalia: x.didascalia,
    src: 'data:image/svg+xml;utf8,' + encodeURIComponent(x.svg),
    predefinita: true
  })) : [];
  const extra = (st?.tavole || []).map((x, idx) => ({
    ...x,
    src: x.src || (x.mediaId && mediaMemCache.get(x.mediaId)) || '',
    customIdx: idx
  }));
  return [...pre, ...extra];
}

function ridimensionaImmagineFile(file, maxLato = 900) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Errore lettura file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Immagine non valida'));
      img.onload = () => {
        const scala = Math.min(1, maxLato / Math.max(img.width, img.height));
        const w = Math.round(img.width * scala), h = Math.round(img.height * scala);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', 0.75));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function apriCartelletta(idSito) {
  const st = sito(idSito);
  if (!st) return;
  let idx = 0;
  let zoom = 1;
  const dlg = $('#modal');

  const draw = () => {
    const lista = tavoleDelSito(idSito);
    const cur = lista[idx] || null;
    $('#modalBody').innerHTML = `
      <div class="row between modal-head">
        <h2>🖼️ Cartelletta – ${esc(st.nome)}</h2>
        <button type="button" class="btn small" id="galClose">✕</button>
      </div>
      ${cur ? `
        <div class="gal-stage" id="galStage">
          <img id="galImg" src="${esc(cur.src)}" alt="${esc(cur.titolo)}" style="transform:scale(${zoom})">
        </div>
        <div class="row between" style="margin-top:8px">
          <div class="row">
            <button type="button" class="btn small" id="galPrev" ${idx === 0 ? 'disabled' : ''}>‹ Prec.</button>
            <span class="small muted">${idx + 1} / ${lista.length}</span>
            <button type="button" class="btn small" id="galNext" ${idx >= lista.length - 1 ? 'disabled' : ''}>Succ. ›</button>
          </div>
          <div class="row">
            <button type="button" class="btn small ${zoom === 1 ? 'primary' : ''}" data-zoom="1">1×</button>
            <button type="button" class="btn small ${zoom === 2 ? 'primary' : ''}" data-zoom="2">2×</button>
            <button type="button" class="btn small ${zoom === 3 ? 'primary' : ''}" data-zoom="3">3×</button>
            ${cur.customIdx != null ? `<button type="button" class="btn small danger" id="galDel">🗑</button>` : ''}
          </div>
        </div>
        <div class="gal-caption">
          <b>${esc(cur.titolo)}</b>
          ${cur.didascalia ? `<div class="small muted">${esc(cur.didascalia)}</div>` : ''}
        </div>
      ` : `<p class="muted">Nessuna tavola o immagine ancora salvata per questo sito. Aggiungi qui sotto piantine, ricostruzioni storiche o foto d'archivio da mostrare al gruppo!</p>`}

      <details style="margin-top:10px" ${!cur ? 'open' : ''}>
        <summary class="small">➕ Aggiungi tavola o immagine didattica a ${esc(st.nome)}</summary>
        <form id="fAddTavola" style="margin-top:8px">
          ${field('Titolo tavola *', `<input name="titolo" required placeholder="es. Pianta ricostruzione storica">`)}
          <div class="row wrap">
            ${field('Carica immagine dal telefono/PC', `<input type="file" id="galFile" accept="image/*">`, 'grow')}
            ${field('oppure incolla URL immagine web', `<input name="url" type="url" placeholder="https://...">`, 'grow')}
          </div>
          ${field('Didascalia / note da raccontare', `<input name="didascalia" placeholder="es. Confronto tra fase araba e normanna">`)}
          <button type="submit" class="btn primary small">💾 Salva nella cartelletta</button>
        </form>
      </details>`;

    if (cur && cur.mediaId && !cur.src) {
      idbLeggiMedia(cur.mediaId).then(dataUrl => {
        const imgEl = $('#galImg', dlg);
        if (imgEl && dataUrl) imgEl.src = dataUrl;
        else if (!dataUrl) {
          const stage = $('#galStage', dlg);
          if (stage) stage.innerHTML = '<div class="warn small" style="margin:12px">Immagine salvata solo sul dispositivo originale: importa un backup completo o ricaricala qui sotto.</div>';
        }
      });
    }

    $('#galClose', dlg).onclick = () => dlg.close();
    $('#galPrev', dlg) && ($('#galPrev', dlg).onclick = () => { idx--; zoom = 1; draw(); });
    $('#galNext', dlg) && ($('#galNext', dlg).onclick = () => { idx++; zoom = 1; draw(); });
    $$('[data-zoom]', dlg).forEach(b => b.onclick = () => { zoom = Number(b.dataset.zoom); draw(); });
    $('#galDel', dlg)?.addEventListener('click', () => {
      if (!confirm('Rimuovere questa immagine dalla cartelletta?')) return;
      const rimosso = st.tavole.splice(cur.customIdx, 1)[0];
      if (rimosso?.mediaId) idbEliminaMedia(rimosso.mediaId);
      save();
      idx = Math.max(0, idx - 1);
      draw();
    });
    $('#fAddTavola', dlg).onsubmit = async e => {
      e.preventDefault();
      const o = formData(e.target);
      const file = $('#galFile', dlg).files?.[0];
      let urlEsterno = safeUrl(o.url);
      let mediaId = '';
      let inlineSrc = '';

      if (file) {
        try {
          const dataUrl = await ridimensionaImmagineFile(file);
          mediaId = 'img_' + uid();
          try {
            await idbSalvaMedia(mediaId, dataUrl);
          } catch {
            mediaId = '';
            inlineSrc = dataUrl;
          }
        } catch (err) {
          alert(err.message);
          return;
        }
      } else if (urlEsterno) {
        inlineSrc = urlEsterno;
      }

      if (!mediaId && !inlineSrc) { alert('Carica un file immagine oppure inserisci un indirizzo URL valido.'); return; }
      st.tavole ??= [];
      st.tavole.push({
        titolo: o.titolo.trim(),
        didascalia: o.didascalia.trim(),
        ...(mediaId ? { mediaId } : { src: inlineSrc })
      });
      if (save() === false) {
        st.tavole.pop();
        if (mediaId) idbEliminaMedia(mediaId);
        alert('Spazio di archiviazione locale esaurito: impossibile salvare la nuova immagine.');
        return;
      }
      idx = tavoleDelSito(idSito).length - 1;
      zoom = 1;
      toast('🖼️ Immagine aggiunta alla cartelletta!');
      draw();
    };
  };

  dlg.showModal();
  draw();
}

// ---------- 4. Gestione "Punti di fiducia della guida" (POI personali) ----------
function modalePoi(idPoi = null, onSaved = null, coordsIniziali = null) {
  db.pois ??= structuredClone(DEFAULT_POIS);
  const p = idPoi ? structuredClone(db.pois.find(x => x.id === idPoi)) : {
    id: 'poi_' + uid(), zona: 'Palermo', cat: 'pausa', nome: '',
    lat: coordsIniziali?.lat ?? '', lng: coordsIniziali?.lng ?? '', note: ''
  };
  const dlg = $('#modal');
  $('#modalBody').innerHTML = `
    <form id="fPoi">
      <div class="row between modal-head">
        <h2>${idPoi ? 'Modifica punto di fiducia' : '⭐ Nuovo punto di fiducia (POI)'}</h2>
        <button type="button" class="btn small" id="poiClose">✕</button>
      </div>
      <p class="small muted">I tuoi indirizzi personali (pasticcerie oneste, artigiani, punti ombra, fontanelle, panorami): appaiono sulla mappa guida ma non entrano mai nei preventivi delle agenzie.</p>
      ${field('Nome *', inp('nome', p.nome, 'text', 'required placeholder="es. Pasticceria / Bottega / Fontanella"'))}
      <div class="row wrap">
        ${field('Zona', sel('zona', p.zona, [['Palermo', 'Palermo'], ['Monreale', 'Monreale'], ['Cefalù', 'Cefalù']]))}
        ${field('Categoria', sel('cat', p.cat, Object.entries(POI_CATS).map(([k, v]) => [k, `${v.ico} ${v.l}`])), 'grow')}
      </div>
      <div class="row wrap">
        ${field('Latitudine', inp('lat', p.lat, 'number', 'step="any"'))}
        ${field('Longitudine', inp('lng', p.lng, 'number', 'step="any"'))}
        <button type="button" class="btn small" id="poiGpsQui" style="margin-bottom:10px">📍 Sono qui (GPS)</button>
        <button type="button" class="btn small" id="poiCercaInd" style="margin-bottom:10px">🔍 Cerca dal nome</button>
      </div>
      ${field('Note per te', ta('note', p.note, 2, 'placeholder="es. Ottimi cannoli espressi, bagno pulito, sconto gruppi…"'))}
      <div class="row actions">
        ${idPoi ? '<button type="button" class="btn danger" id="poiDel">Elimina</button>' : ''}
        <span class="grow"></span>
        <button type="submit" class="btn primary">💾 Salva POI</button>
      </div>
    </form>`;
  dlg.showModal();
  $('#poiClose', dlg).onclick = () => dlg.close();
  $('#poiGpsQui', dlg).onclick = () => {
    if (!navigator.geolocation) { toast('GPS non disponibile'); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      $('#fPoi').elements['lat'].value = pos.coords.latitude.toFixed(5);
      $('#fPoi').elements['lng'].value = pos.coords.longitude.toFixed(5);
      toast('📍 Coordinate attuali inserite');
    }, () => toast('Posizione GPS non disponibile'));
  };
  $('#poiCercaInd', dlg).onclick = async () => {
    const f = $('#fPoi');
    try {
      const g = await geocodificaIndirizzo(f.elements['nome'].value, f.elements['zona'].value);
      f.elements['lat'].value = g.lat.toFixed(5);
      f.elements['lng'].value = g.lng.toFixed(5);
      toast('📍 Coordinate trovate');
    } catch (e) { alert(e.message); }
  };
  $('#poiDel', dlg)?.addEventListener('click', () => {
    if (!confirm('Eliminare questo punto di fiducia?')) return;
    db.pois = db.pois.filter(x => x.id !== idPoi);
    save(); dlg.close(); onSaved?.();
  });
  $('#fPoi', dlg).onsubmit = e => {
    e.preventDefault();
    const o = formData(e.target);
    const rec = {
      id: p.id, nome: o.nome.trim(), zona: o.zona, cat: o.cat,
      lat: o.lat === '' ? null : num(o.lat), lng: o.lng === '' ? null : num(o.lng), note: o.note.trim()
    };
    const i = db.pois.findIndex(x => x.id === p.id);
    if (i >= 0) db.pois[i] = rec; else db.pois.push(rec);
    save(); dlg.close(); toast('⭐ Punto di fiducia salvato'); onSaved?.();
  };
}

// ---------- 5. "Ripasso vocale in cuffia" (SpeechSynthesis) ----------
let ttsStato = { attivo: false, inPausa: false, rate: 1, frasi: [], idx: 0, titolo: '' };
let ttsSeq = 0;

function mostraBarraAudio() {
  let bar = document.getElementById('ttsBar');
  if (!ttsStato.attivo) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'ttsBar';
    bar.className = 'tts-bar no-print';
    document.body.appendChild(bar);
  }
  bar.innerHTML = `
    <span class="tts-tit">🎧 ${esc(ttsStato.titolo)} <small>(${ttsStato.idx + 1}/${ttsStato.frasi.length})</small></span>
    <div class="row">
      <button type="button" class="btn small" id="ttsPause">${ttsStato.inPausa ? '▶ Riprendi' : '⏸ Pausa'}</button>
      <button type="button" class="btn small" id="ttsRate">${ttsStato.rate === 1 ? '1×' : '1.25×'}</button>
      <button type="button" class="btn small danger" id="ttsStop">⏹</button>
    </div>`;
  document.getElementById('ttsPause').onclick = () => {
    if (!window.speechSynthesis) return;
    if (ttsStato.inPausa) { window.speechSynthesis.resume(); ttsStato.inPausa = false; }
    else { window.speechSynthesis.pause(); ttsStato.inPausa = true; }
    mostraBarraAudio();
  };
  document.getElementById('ttsRate').onclick = () => {
    ttsStato.rate = ttsStato.rate === 1 ? 1.25 : 1;
    parlaFraseCorrente();
  };
  document.getElementById('ttsStop').onclick = fermaRipassoVocale;
}

function parlaFraseCorrente() {
  if (!ttsStato.attivo || !window.speechSynthesis) return;
  const mySeq = ++ttsSeq;
  ttsStato.inPausa = false;
  window.speechSynthesis.cancel();
  if (ttsStato.idx >= ttsStato.frasi.length) { fermaRipassoVocale(); return; }
  const u = new SpeechSynthesisUtterance(ttsStato.frasi[ttsStato.idx]);
  u.lang = 'it-IT';
  u.rate = ttsStato.rate;
  u.onend = () => {
    if (mySeq !== ttsSeq || !ttsStato.attivo) return;
    ttsStato.idx++;
    if (ttsStato.idx < ttsStato.frasi.length) parlaFraseCorrente();
    else fermaRipassoVocale();
  };
  u.onerror = e => {
    if (mySeq !== ttsSeq || !ttsStato.attivo) return;
    if (e?.error === 'canceled' || e?.error === 'interrupted') return;
    fermaRipassoVocale();
    toast('Audio vocale non disponibile su questo dispositivo');
  };
  mostraBarraAudio();
  window.speechSynthesis.speak(u);
}

function avviaRipassoVocale(titolo, testoGrezzo) {
  if (!('speechSynthesis' in window)) { alert('Sintesi vocale non supportata su questo browser.'); return; }
  const pulito = String(testoGrezzo || '')
    .replace(/[*#_`>•]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!pulito) { toast('Nessun appunto testuale da leggere'); return; }
  const frasi = pulito.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) || [pulito];
  ttsStato = { attivo: true, inPausa: false, rate: ttsStato.rate || 1, frasi, idx: 0, titolo: titolo || 'Ripasso appunti' };
  parlaFraseCorrente();
}

function fermaRipassoVocale() {
  ttsSeq++;
  ttsStato.attivo = false;
  try { window.speechSynthesis?.cancel(); } catch {}
  mostraBarraAudio();
}

function testoRipassoServizio(s) {
  const parti = [];
  if (s.titolo) parti.push(`Ripasso per il tour: ${s.titolo}.`);
  (s.tappe || []).forEach((id, i) => {
    const t = sito(id);
    if (!t) return;
    parti.push(`Tappa ${i + 1}: ${t.nome}. ${t.note || ''}`);
  });
  (s.appuntiAI || []).forEach(a => {
    parti.push(`Approfondimento: ${a.titolo}. ${a.testo}`);
  });
  return parti.join(' ');
}

// ---------- 6. Pagina "Scheda Ospiti" via QR (#/ospiti/...) ----------
function b64UrlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlDecode(b64) {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm);
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function costruisciUrlSchedaOspiti(s) {
  const p = db.profilo || {};
  const R = s.tour?.raccolta || {};
  let mLat = null, mLng = null;
  if (R.coords) { [mLat, mLng] = R.coords.split(',').map(Number); }
  const fl = typeof rilevaFlagsPratici === 'function' ? rilevaFlagsPratici(s) : { dress: false, security: false, docs: false };
  const fMask = (fl.dress ? 1 : 0) | (fl.security ? 2 : 0) | (fl.docs ? 4 : 0);
  const payload = {
    g: p.nome || '',
    p: p.telefono || '',
    l: s.lingua || 'Italiano',
    d: s.data || '',
    t: s.titolo || '',
    ...(s.tuttiABordo ? { b: s.tuttiABordo } : {}),
    ...(fMask ? { f: fMask } : {}),
    m: (R.luogo || mLat) ? [R.luogo || '', R.ora || '', mLat, mLng] : (s.puntoIncontro ? [s.puntoIncontro, s.ora || '', null, null] : null),
    s: (s.tappe || []).map(id => {
      const def = DEFAULT_DB.siti.some(x => x.id === id);
      if (def) return id;
      const st = sito(id);
      return st ? [st.nome, st.lat, st.lng] : id;
    })
  };
  const base = location.protocol.startsWith('http')
    ? location.origin + location.pathname
    : 'https://antonior56-only.github.io/guidapa/';
  return `${base}#/ospiti/${b64UrlEncode(JSON.stringify(payload))}`;
}

function mostraQrSchedaOspiti(s) {
  const url = costruisciUrlSchedaOspiti(s);
  mostraQR(
    '📱 Scheda Tour per gli Ospiti',
    s.titolo || percorsoTesto(s) || 'Programma e punto di ritrovo',
    url,
    'I turisti inquadrano il QR per aprire sul loro telefono programma, contatti della guida e indicazioni Apple/Google Maps (senza alcun dato riservato).'
  );
}

function vOspiti(encoded) {
  document.body.classList.add('guest-mode');
  let d = null;
  try { d = JSON.parse(b64UrlDecode(encoded || '')); } catch {}
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    app.innerHTML = '<section class="panel"><h2>Link non valido</h2><p class="muted">Richiedi nuovamente il codice QR alla tua guida.</p></section>';
    return;
  }
  const i18n = {
    Inglese: { guide: 'Your Licensed Tour Guide', meet: 'Next Meeting Point', at: 'at', stops: 'Today\'s Stops', dir: 'Directions', wa: 'WhatsApp Guide', call: 'Call Guide', em: 'Emergency 112', tips: 'Useful Tips', aboard: 'Ship All Aboard' },
    Francese: { guide: 'Votre Guide Conférencier', meet: 'Prochain Point de Rendez-vous', at: 'à', stops: 'Étapes de la visite', dir: 'Itinéraire', wa: 'WhatsApp Guide', call: 'Appeler', em: 'Urgences 112', tips: 'Conseils pratiques', aboard: 'Tous à bord (navire)' },
    Tedesco: { guide: 'Ihre Reiseleitung', meet: 'Nächster Treffpunkt', at: 'um', stops: 'Heutige Stationen', dir: 'Route', wa: 'WhatsApp', call: 'Anrufen', em: 'Notruf 112', tips: 'Wichtige Hinweise', aboard: 'Alle an Bord (Schiff)' },
    Spagnolo: { guide: 'Su Guía Oficial', meet: 'Próximo Punto de Encuentro', at: 'a las', stops: 'Etapas de hoy', dir: 'Cómo llegar', wa: 'WhatsApp Guía', call: 'Llamar', em: 'Emergencias 112', tips: 'Consejos útiles', aboard: 'Todos a bordo (barco)' },
    Portoghese: { guide: 'Seu Guia de Turismo', meet: 'Próximo Ponto de Encontro', at: 'às', stops: 'Paradas de hoje', dir: 'Direções', wa: 'WhatsApp Guia', call: 'Ligar', em: 'Emergência 112', tips: 'Dicas úteis', aboard: 'Todos a bordo (navio)' },
    Italiano: { guide: 'La tua Guida Turistica', meet: 'Punto di Ritrovo', at: 'ore', stops: 'Tappe della visita', dir: 'Indicazioni mappa', wa: 'Scrivimi su WhatsApp', call: 'Chiama guida', em: 'Emergenza 112', tips: 'Promemoria utili', aboard: 'Tutti a bordo (nave)' }
  };
  const LBL = i18n[d.l] || i18n.Inglese;

  const tappe = (Array.isArray(d.s) ? d.s : []).map(item => {
    if (typeof item === 'string') {
      const st = DEFAULT_DB.siti.find(x => x.id === item) || sito(item);
      return st ? { id: st.id, nome: st.nome, lat: st.lat, lng: st.lng, zona: st.zona } : { nome: item };
    }
    if (Array.isArray(item)) return { nome: String(item[0] || ''), lat: item[1], lng: item[2] };
    return null;
  }).filter(x => x && x.nome);

  const fNum = Number(d.f || 0);
  const flags = d.f !== undefined
    ? { dress: Boolean(fNum & 1), security: Boolean(fNum & 2), docs: Boolean(fNum & 4) }
    : {
        dress: tappe.some(t => /cattedrale|duomo|chiesa|cappella|oratorio|monastero|santuario|catacombe/i.test(t.nome)),
        security: tappe.some(t => t.id === 'normanni' || /normanni|palatina/i.test(t.nome)),
        docs: false
      };
  const tipsList = typeof testiPromemoriaLingua === 'function' ? testiPromemoriaLingua(flags, d.l || 'Inglese') : [];

  const m = Array.isArray(d.m) ? d.m : null; // [luogo, ora, lat, lng]
  const mQuery = m ? (String(m[0] || '') + (tappe[0]?.zona ? ', ' + tappe[0].zona : ', Sicilia')) : '';

  app.innerHTML = `
    <div class="tour">
      <section class="panel" style="border-top:5px solid var(--terra)">
        <div class="small muted">🧭 GuidaPA · ${esc(fmtData(d.d))}</div>
        <h1>${esc(d.t || 'Welcome!')}</h1>
        ${d.g || d.p ? `<div style="margin-top:8px">
          <div class="small muted">${esc(LBL.guide)}</div>
          <b class="big-t">${esc(d.g || '')}</b>
          ${d.p ? `<div class="row wrap" style="margin-top:8px">
            <a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/${telWa(d.p)}">💬 ${esc(LBL.wa)}</a>
            <a class="btn" href="${telLink(d.p)}">📞 ${esc(LBL.call)}</a>
          </div>` : ''}
        </div>` : ''}
      </section>

      ${m ? `<section class="panel" style="background:#fffaf0;border-color:var(--oro)">
        <h3>📍 ${esc(LBL.meet)}${m[1] ? ` · ${esc(LBL.at)} <b>${esc(m[1])}</b>` : ''}</h3>
        <p class="big-t" style="margin:4px 0 10px">${esc(m[0] || 'GPS Pin')}</p>
        <div class="row wrap">
          <a class="btn primary" target="_blank" rel="noopener" href="${esc(urlMappaSmart(m[2], m[3], mQuery))}">🧭 ${esc(LBL.dir)} (${isIOS() ? 'Apple Maps' : 'Google Maps'})</a>
          ${isIOS()
            ? `<a class="btn" target="_blank" rel="noopener" href="${esc(urlGoogleMapsPunto(m[2], m[3], mQuery))}">🗺️ Google Maps</a>`
            : `<a class="btn" target="_blank" rel="noopener" href="${esc(urlAppleMaps(m[2], m[3], mQuery))}">🍏 Apple Maps</a>`}
        </div>
      </section>` : ''}

      ${d.b ? `<section class="panel" style="background:#eef7ff;border-color:#93c5fd">
        <b>🚢 ${esc(LBL.aboard)}: ${esc(String(d.b))}</b>
      </section>` : ''}

      ${tappe.length ? `<section class="panel">
        <h3>🏛️ ${esc(LBL.stops)}</h3>
        <ol class="tps">
          ${tappe.map((t, idx) => `<li class="tp">
            <div class="row between">
              <div><b>${idx + 1}. ${esc(t.nome)}</b>${t.zona ? ` <span class="small muted">(${esc(t.zona)})</span>` : ''}</div>
              <a class="btn small" target="_blank" rel="noopener" href="${esc(urlMappaSmart(t.lat, t.lng, t.nome + ', ' + (t.zona || 'Sicilia')))}">🧭 ${esc(LBL.dir)}</a>
            </div>
          </li>`).join('')}
        </ol>
      </section>` : ''}

      ${tipsList.length ? `<section class="panel">
        <h3>ℹ️ ${esc(LBL.tips)}</h3>
        <ul class="log">${tipsList.map(tx => `<li>${esc(tx)}</li>`).join('')}</ul>
      </section>` : ''}

      <section class="panel center">
        <a class="btn danger" href="tel:112">🚑 ${esc(LBL.em)}</a>
      </section>
    </div>`;
}
