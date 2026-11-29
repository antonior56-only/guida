// Dati iniziali di GuidaPA.
// Tariffe, costi d'ingresso, giorni di chiusura e fasce orarie sono INDICATIVI:
// verificali sui siti ufficiali (icona 🌐) e aggiornali dalla schermata "Siti".

const LUOGHI_INCONTRO = [
  { nome: 'Porto di Palermo – Stazione Marittima', lat: 38.1287, lng: 13.3647, zona: 'Palermo' },
  { nome: 'Piazza Politeama (Teatro Politeama)', lat: 38.1251, lng: 13.3563, zona: 'Palermo' },
  { nome: 'Teatro Massimo (Piazza Verdi)', lat: 38.1203, lng: 13.3572, zona: 'Palermo' },
  { nome: 'Piazza Indipendenza (Palazzo dei Normanni)', lat: 38.1109, lng: 13.3518, zona: 'Palermo' },
  { nome: 'Porta Nuova', lat: 38.1119, lng: 13.3526, zona: 'Palermo' },
  { nome: 'Quattro Canti', lat: 38.1157, lng: 13.3614, zona: 'Palermo' },
  { nome: 'Piazza Marina / Foro Italico (parcheggio bus)', lat: 38.1180, lng: 13.3688, zona: 'Palermo' },
  { nome: 'Stazione Centrale di Palermo', lat: 38.1098, lng: 13.3675, zona: 'Palermo' },
  { nome: 'Grand Hotel et Des Palmes', lat: 38.1235, lng: 13.3592, zona: 'Palermo' },
  { nome: 'Grand Hotel Villa Igiea', lat: 38.1469, lng: 13.3698, zona: 'Palermo' },
  { nome: 'NH Palermo (Foro Italico)', lat: 38.1150, lng: 13.3732, zona: 'Palermo' },
  { nome: 'Aeroporto Falcone-Borsellino', lat: 38.1824, lng: 13.0998, zona: 'Palermo' },
  { nome: 'Monreale – Parcheggio Bus / Piazzale Candido', lat: 38.0798, lng: 13.2905, zona: 'Monreale' },
  { nome: 'Monreale – Piazza Guglielmo II', lat: 38.0819, lng: 13.2922, zona: 'Monreale' },
  { nome: 'Cefalù – Piazza Duomo', lat: 38.0396, lng: 14.0229, zona: 'Cefalù' },
  { nome: 'Cefalù – Piazza Garibaldi', lat: 38.0365, lng: 14.0216, zona: 'Cefalù' },
  { nome: 'Cefalù – Lungomare Giardina (parcheggio bus)', lat: 38.0348, lng: 14.0145, zona: 'Cefalù' },
  { nome: 'Cefalù – Stazione Ferroviaria', lat: 38.0335, lng: 14.0191, zona: 'Cefalù' }
];

const PACCHETTI_TOUR = [
  { id: 'pk_unesco', titolo: 'Palermo Arabo-Normanna UNESCO', durata: 'mezza', tappe: ['normanni', 'cattedrale', 'quattrocanti', 'martorana'] },
  { id: 'pk_classica', titolo: 'Palermo Classica e Mercato del Capo', durata: 'mezza', tappe: ['massimo', 'capo', 'cattedrale', 'quattrocanti', 'martorana'] },
  { id: 'pk_pamonreale', titolo: 'Palermo e Duomo di Monreale (FD)', durata: 'intera', tappe: ['monreale', 'chiostro', 'normanni', 'cattedrale', 'quattrocanti', 'martorana'] },
  { id: 'pk_monreale', titolo: 'Monreale: Duomo, Chiostro e Museo', durata: 'mezza', tappe: ['monreale', 'chiostro', 'museomonreale'] },
  { id: 'pk_barocca', titolo: 'Palermo Barocca e Oratori del Serpotta', durata: 'mezza', tappe: ['gesu', 'martorana', 'quattrocanti', 'santacita'] },
  { id: 'pk_streetfood', titolo: 'Palermo tra Mercati Storici e Street Food', durata: 'mezza', tappe: ['capo', 'cattedrale', 'quattrocanti', 'ballaro'] },
  { id: 'pk_cefalu', titolo: 'Cefalù Normanna e Borgo Marinaro', durata: 'mezza', tappe: ['duomocefalu', 'corsoruggero', 'osteriomagno', 'lavatoio', 'mandralisca', 'lungomare'] },
  { id: 'pk_cefalumon', titolo: 'Monreale e Cefalù (FD)', durata: 'intera', tappe: ['monreale', 'chiostro', 'duomocefalu', 'corsoruggero', 'lavatoio', 'lungomare'] }
];

const LOGISTICA_ZONE = {
  Palermo: {
    bus: [
      { nome: 'Piazza Indipendenza / Corso Calatafimi (salita/discesa Normanni)', lat: 38.1106, lng: 13.3514, note: 'Solo carico/scarico rapido (max 15\'). Verificare pass ZTL Bus AMAT.' },
      { nome: 'Via Matteo Bonello / retro Cattedrale', lat: 38.1149, lng: 13.3551, note: 'Stallo carico/scarico vicino Cattedrale (attenzione sensi unici/eventi).' },
      { nome: 'Foro Italico / Piazza Kalsa (sosta e carico/scarico)', lat: 38.1165, lng: 13.3712, note: 'Comodo per Kalsa, Abatellis, Mirto, Piazza Marina.' },
      { nome: 'Piazza Verdi / Via Volturno (zona Teatro Massimo)', lat: 38.1206, lng: 13.3558, note: 'Salita/discesa rapida per Teatro Massimo e Capo.' },
      { nome: 'Porto – Stazione Marittima (Via Francesco Crispi)', lat: 38.1287, lng: 13.3647, note: 'Punto di incontro gruppi crociere.' },
      { nome: 'Parcheggio Basile (sosta lunga bus)', lat: 38.1032, lng: 13.3498, note: 'Parcheggio scambiatore per sosta lunga pullman.' }
    ],
    bagni: [
      { nome: 'Palazzo dei Normanni (area biglietteria / cortile)', lat: 38.1111, lng: 13.3535, note: 'Per possessori biglietto, capienti e accessibili.' },
      { nome: 'Cattedrale – servizi igienici lato Via Matteo Bonello', lat: 38.1147, lng: 13.3556, note: 'A pagamento (spiccioli consigliati), utili prima/dopo visita.' },
      { nome: 'Piazza Bellini / discesa Maccheronai – Rinascente (Via Roma)', lat: 38.1168, lng: 13.3625, note: 'Ultimo piano Rinascente (bar terrazza) o bar convenzionati per piccoli gruppi.' },
      { nome: 'Teatro Massimo (foyer / caffetteria interna)', lat: 38.1203, lng: 13.3572, note: 'Accessibili durante la visita guidata interna.' },
      { nome: 'Museo Salinas / Palazzo Abatellis / GAM', lat: 38.1210, lng: 13.3606, note: 'Ottimi servizi interni inclusi con ingresso museale.' }
    ]
  },
  Monreale: {
    bus: [
      { nome: 'Parcheggio Bus Torres / Piazzale Candido', lat: 38.0798, lng: 13.2905, note: 'Parcheggio obbligatorio bus turistici con risalita scale/navetta verso il Duomo.' },
      { nome: 'Check-point ZTL Bus Monreale (Via Regione Siciliana / Rocca)', lat: 38.0972, lng: 13.3210, note: 'Ricordare all\'autista il pass/ticket ingresso bus Comune di Monreale.' }
    ],
    bagni: [
      { nome: 'Bagni pubblici Piazzale Candido / arrivo scale', lat: 38.0804, lng: 13.2912, note: 'Comodi appena scesi dal bus prima di salire in piazza.' },
      { nome: 'Chiostro dei Benedettini (interni biglietteria)', lat: 38.0814, lng: 13.2918, note: 'Per chi visita il Chiostro.' },
      { nome: 'Piazza Guglielmo II / Via Torres (bar accoglienti per gruppi)', lat: 38.0817, lng: 13.2925, note: 'Utili per pausa caffè + toilette.' }
    ]
  },
  'Cefalù': {
    bus: [
      { nome: 'Lungomare Giuseppe Giardina (stallo scarico/parcheggio bus)', lat: 38.0348, lng: 14.0145, note: 'Punto standard discesa gruppi; 8-10 min a piedi pianeggianti dal centro storico.' },
      { nome: 'Zona Stazione FS / Via Moro (parcheggi alternativi)', lat: 38.0335, lng: 14.0191, note: 'Verifica stagionale ordinanze ZTL Bus Comune di Cefalù.' }
    ],
    bagni: [
      { nome: 'Lungomare Giardina (servizi / lidi e bar sul punto discesa bus)', lat: 38.0352, lng: 14.0155, note: 'Consigliatissimo appena scesi dal pullman prima di entrare in centro.' },
      { nome: 'Bagni pubblici Piazza Colombo / Molo (Porta Pescara)', lat: 38.0399, lng: 14.0199, note: 'Vicino lungomare antico e Lavatoio.' },
      { nome: 'Museo Mandralisca / Corte delle Stelle (Corso Ruggero)', lat: 38.0392, lng: 14.0217, note: 'Servizi interni per i visitatori.' }
    ]
  }
};

// "Punti di fiducia della guida" (ispirati ai POI di TourForge: separati dalle tappe del preventivo)
const DEFAULT_POIS = [
  { id: 'poi_scaterina', zona: 'Palermo', cat: 'pausa', nome: 'I Segreti del Chiostro (Santa Caterina)', lat: 38.1153, lng: 13.3631, note: 'Cannoli espressi e pasticceria storica conventuale in Piazza Bellini.' },
  { id: 'poi_sfrancesco', zona: 'Palermo', cat: 'pausa', nome: 'Piazza San Francesco (street food storico)', lat: 38.1167, lng: 13.3666, note: 'Ottima sosta per panelle, crocchè e milza in piazza pedonale.' },
  { id: 'poi_pupi', zona: 'Palermo', cat: 'artigianato', nome: 'Botteghe Opera dei Pupi (Corso V. Emanuele / Olivella)', lat: 38.1149, lng: 13.3578, note: 'Artigiani pupari tradizionali (patrimonio UNESCO).' },
  { id: 'poi_vbonanno', zona: 'Palermo', cat: 'ombra', nome: 'Villa Bonanno (panchine e ombra)', lat: 38.1131, lng: 13.3546, note: 'Palmeto ombreggiato ideale per far riposare il gruppo tra Normanni e Cattedrale.' },
  { id: 'poi_rinascente', zona: 'Palermo', cat: 'foto', nome: 'Terrazza Rinascente – Piazza San Domenico', lat: 38.1189, lng: 13.3627, note: 'Vista panoramica gratuita sui tetti e facciata barocca di San Domenico.' },
  { id: 'poi_belvmon', zona: 'Monreale', cat: 'foto', nome: 'Belvedere Villa Comunale (Conca d\'Oro)', lat: 38.0825, lng: 13.2932, note: 'Affaccio panoramico spettacolare su tutta Palermo e la Conca d\'Oro.' },
  { id: 'poi_panemon', zona: 'Monreale', cat: 'pausa', nome: 'Forni e pasticcerie Piazza Guglielmo II', lat: 38.0816, lng: 13.2925, note: 'Pane tradizionale di Monreale, biscotti a S e spremute d\'arancia.' },
  { id: 'poi_portapescara', zona: 'Cefalù', cat: 'foto', nome: 'Porta Pescara e Molo Vecchio', lat: 38.0401, lng: 14.0200, note: 'Lo scatto fotografico più amato di Cefalù sull\'arco gotico verso il mare.' },
  { id: 'poi_gelatocef', zona: 'Cefalù', cat: 'pausa', nome: 'Gelaterie e bar Piazza Duomo', lat: 38.0394, lng: 14.0224, note: 'Sosta granita/brioche con vista sulla facciata normanna.' }
];

// Tavole didattiche vettoriali offline ("Cartelletta digitale" della guida, ispirata alla Gallery di TourForge)
const TAVOLE_SVG = {
  normanni: [{
    titolo: 'Schema sincretismo Cappella Palatina (1130–1143)',
    didascalia: 'Tre culture fuse sotto Ruggero II: impianto basilicale latino, cupola e mosaici bizantini, soffitto ligneo fatimide a muqarnas.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#1e1916"/><text x="400" y="42" fill="#f3c669" font-family="sans-serif" font-size="24" font-weight="bold" text-anchor="middle">CAPPELLA PALATINA – SINCRETISMO ARABO-NORMANNO</text><rect x="60" y="90" width="420" height="280" rx="8" fill="#2c241f" stroke="#d99b1e" stroke-width="3"/><line x1="60" y1="175" x2="480" y2="175" stroke="#bfa78a" stroke-dasharray="8,6" stroke-width="2"/><line x1="60" y1="285" x2="480" y2="285" stroke="#bfa78a" stroke-dasharray="8,6" stroke-width="2"/><text x="270" y="140" fill="#e8ddd0" font-family="sans-serif" font-size="16" text-anchor="middle">Navata laterale nord</text><rect x="130" y="190" width="280" height="80" rx="6" fill="#5a3422" stroke="#f3c669" stroke-width="2"/><text x="270" y="226" fill="#fff" font-family="sans-serif" font-size="16" font-weight="bold" text-anchor="middle">SOFFITTO ISLAMICO A MUQARNAS</text><text x="270" y="250" fill="#f3c669" font-family="sans-serif" font-size="13" text-anchor="middle">Maestranze fatimidi · Legno dipinto</text><text x="270" y="335" fill="#e8ddd0" font-family="sans-serif" font-size="16" text-anchor="middle">Navata laterale sud (impianto latino)</text><rect x="480" y="90" width="240" height="280" rx="8" fill="#3b2c44" stroke="#c89ef2" stroke-width="3"/><circle cx="600" cy="230" r="68" fill="#543864" stroke="#f3c669" stroke-width="3"/><text x="600" y="224" fill="#fff" font-family="sans-serif" font-size="16" font-weight="bold" text-anchor="middle">CUPOLA BIZANTINA</text><text x="600" y="248" fill="#f3c669" font-family="sans-serif" font-size="13" text-anchor="middle">Cristo Pantocratore</text><path d="M720 150 A80 80 0 0 1 720 310" fill="#543864" stroke="#f3c669" stroke-width="3"/><rect x="60" y="195" width="46" height="70" fill="#3a4f41" stroke="#8fd1a6" stroke-width="2"/><text x="83" y="235" fill="#fff" font-family="sans-serif" font-size="13" font-weight="bold" text-anchor="middle">TRONO</text><text x="400" y="425" fill="#e8ddd0" font-family="sans-serif" font-size="15" text-anchor="middle">← Ovest: Solium Regale (Potere Civile)  |  Est: Santuario e Cupola (Potere Divino) →</text><text x="400" y="458" fill="#bfa78a" font-family="sans-serif" font-size="14" text-anchor="middle">Iscrizioni trilingui del palazzo: Latino · Greco bizantino · Arabo</text></svg>`
  }],
  cattedrale: [{
    titolo: 'Stratificazione storica della Cattedrale di Palermo',
    didascalia: 'Oltre 1500 anni di trasformazioni: basilica bizantina, Grande Moschea Gami, fondazione normanna (1185), portico gotico-catalano e cupola neoclassica.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 460"><rect width="800" height="460" fill="#1e1916"/><text x="400" y="42" fill="#f3c669" font-family="sans-serif" font-size="23" font-weight="bold" text-anchor="middle">CATTEDRALE DI PALERMO – 5 EPOCHE IN UN MONUMENTO</text><g font-family="sans-serif"><rect x="55" y="80" width="690" height="58" rx="8" fill="#2e3b4e"/><text x="75" y="115" fill="#fff" font-size="16"><b>1. Età Paleocristiana / Bizantina (VI sec.)</b> – Antica basilica della Vergine</text><rect x="55" y="150" width="690" height="58" rx="8" fill="#29483b"/><text x="75" y="185" fill="#fff" font-size="16"><b>2. Età Islamica (831–1072)</b> – Grande Moschea Gami (colonna col versetto del Corano sul portico)</text><rect x="55" y="220" width="690" height="58" rx="8" fill="#5a3422"/><text x="75" y="255" fill="#fff" font-size="16"><b>3. Età Normanna / Sveva (1185)</b> – Gualtiero Offamilio · Absidi a tarsie laviche · Tombe Reali (Federico II)</text><rect x="55" y="290" width="690" height="58" rx="8" fill="#4f3b22"/><text x="75" y="325" fill="#fff" font-size="16"><b>4. Età Gotico-Catalana (1426–1453)</b> – Grande portico meridionale di Antonio Gambara</text><rect x="55" y="360" width="690" height="58" rx="8" fill="#42334d"/><text x="75" y="395" fill="#fff" font-size="16"><b>5. Riforma Neoclassica (1781–1801)</b> – Ferdinando Fuga: grande cupola e interno bianco</text></g></svg>`
  }],
  quattrocanti: [{
    titolo: 'Quattro Canti (Teatro del Sole, 1608–1620) – Schema dei 4 ordini',
    didascalia: 'Dal basso verso l\'alto: le fontane delle 4 Stagioni, i 4 Re spagnoli e le 4 Sante Patrone dei mandamenti storici.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 460"><rect width="800" height="460" fill="#1e1916"/><text x="400" y="40" fill="#f3c669" font-family="sans-serif" font-size="22" font-weight="bold" text-anchor="middle">QUATTRO CANTI – IL TEATRO DEL SOLE BAROCCO</text><g font-family="sans-serif" font-size="15" text-anchor="middle"><rect x="50" y="75" width="165" height="330" rx="8" fill="#2d2520" stroke="#d99b1e"/><text x="132" y="108" fill="#f3c669" font-weight="bold">ALBERGHERIA</text><text x="132" y="170" fill="#fff">👑 S. Cristina</text><text x="132" y="250" fill="#e8ddd0">⚔️ Carlo V</text><text x="132" y="330" fill="#9cd3f0">🌸 Primavera</text><rect x="232" y="75" width="165" height="330" rx="8" fill="#2d2520" stroke="#d99b1e"/><text x="314" y="108" fill="#f3c669" font-weight="bold">SERALCADIO / CAPO</text><text x="314" y="170" fill="#fff">👑 S. Ninfa</text><text x="314" y="250" fill="#e8ddd0">⚔️ Filippo II</text><text x="314" y="330" fill="#f7b267">☀️ Estate</text><rect x="414" y="75" width="165" height="330" rx="8" fill="#2d2520" stroke="#d99b1e"/><text x="496" y="108" fill="#f3c669" font-weight="bold">LA LOGGIA</text><text x="496" y="170" fill="#fff">👑 S. Oliva</text><text x="496" y="250" fill="#e8ddd0">⚔️ Filippo IV</text><text x="496" y="330" fill="#e08e6d">🍂 Autunno</text><rect x="596" y="75" width="165" height="330" rx="8" fill="#2d2520" stroke="#d99b1e"/><text x="678" y="108" fill="#f3c669" font-weight="bold">KALSA</text><text x="678" y="170" fill="#fff">👑 S. Agata</text><text x="678" y="250" fill="#e8ddd0">⚔️ Filippo III</text><text x="678" y="330" fill="#a8dadc">❄️ Inverno</text></g><text x="400" y="438" fill="#bfa78a" font-family="sans-serif" font-size="14" text-anchor="middle">Ascensione allegorica: Natura (Stagioni) → Potere terreno (Re) → Santità celeste (Sante)</text></svg>`
  }],
  monreale: [{
    titolo: 'I tre grandi Pantocratori della Sicilia Normanna a confronto',
    didascalia: 'Confronto cronologico e stilistico tra Cefalù (1148), Cappella Palatina (~1140-1150) e Monreale (~1180-1190).',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 440"><rect width="800" height="440" fill="#1e1916"/><text x="400" y="42" fill="#f3c669" font-family="sans-serif" font-size="22" font-weight="bold" text-anchor="middle">I TRE CRISTI PANTOCRATORI DELLA SICILIA NORMANNA</text><g font-family="sans-serif" text-anchor="middle"><rect x="45" y="80" width="225" height="310" rx="10" fill="#2e2620" stroke="#d99b1e" stroke-width="2"/><text x="157" y="118" fill="#f3c669" font-size="18" font-weight="bold">CEFALÙ (1148)</text><text x="157" y="150" fill="#bfa78a" font-size="14">Ruggero II</text><text x="157" y="198" fill="#fff" font-size="14">Maestranze costantinopolitane</text><text x="157" y="232" fill="#e8ddd0" font-size="14">Volto ieratico, spirituale</text><text x="157" y="266" fill="#e8ddd0" font-size="14">e profondamente umano</text><text x="157" y="320" fill="#f3c669" font-size="13">Solo conca absidale e presbiterio</text><rect x="288" y="80" width="225" height="310" rx="10" fill="#2e2620" stroke="#d99b1e" stroke-width="2"/><text x="400" y="118" fill="#f3c669" font-size="18" font-weight="bold">PALATINA (~1143)</text><text x="400" y="150" fill="#bfa78a" font-size="14">Ruggero II e Guglielmo I</text><text x="400" y="198" fill="#fff" font-size="14">Doppio Pantocratore:</text><text x="400" y="232" fill="#e8ddd0" font-size="14">nella Cupola (bizantino puro)</text><text x="400" y="266" fill="#e8ddd0" font-size="14">e nell'Abside centrale</text><text x="400" y="320" fill="#f3c669" font-size="13">Dimensione intima di cappella regia</text><rect x="531" y="80" width="225" height="310" rx="10" fill="#2e2620" stroke="#d99b1e" stroke-width="2"/><text x="643" y="118" fill="#f3c669" font-size="18" font-weight="bold">MONREALE (~1180)</text><text x="643" y="150" fill="#bfa78a" font-size="14">Guglielmo II il Buono</text><text x="643" y="198" fill="#fff" font-size="14">6.400 m² di mosaici d'oro</text><text x="643" y="232" fill="#e8ddd0" font-size="14">Busto colossale (7×13 m)</text><text x="643" y="266" fill="#e8ddd0" font-size="14">che abbraccia l'intera navata</text><text x="643" y="320" fill="#f3c669" font-size="13">Biblia pauperum completa</text></g></svg>`
  }]
};
TAVOLE_SVG.duomocefalu = TAVOLE_SVG.monreale;

const DEFAULT_DB = {
  versione: 6,
  seq: 1, // contatore numerazione preventivi
  updatedAt: '',
  profilo: {
    nome: '',
    piva: '',
    cf: '',
    tesserino: '',
    telefono: '',
    email: '',
    iban: '',
    regimeFiscale: 'forfettario', // 'forfettario' | 'ritenuta' | 'ordinario'
    bolloCliente: false, // addebita 2,00 € di bollo virtuale sopra 77,47 €
    ivaPct: 22,
    ritenutaPct: 20,
    tariffe: { mezza: 180, intera: 300, oraExtra: 45, lingua: 30, festivoPct: 20 },
    giorniPagamento: 30,
    spostamento: 10, // minuti medi minimi di spostamento a piedi tra tappe
    condizioni:
      "Il prezzo si riferisce al solo servizio di guida, salvo diversa indicazione. " +
      "Ingressi, auricolari e trasporti esclusi se non specificato. " +
      "Cancellazione gratuita fino a 48 ore prima del servizio; successivamente verrà addebitato il 50% (100% in caso di no-show). " +
      "Pagamento tramite bonifico bancario entro i termini concordati."
  },
  agenzie: [],
  servizi: [],
  pacchetti: [],
  pois: structuredClone(DEFAULT_POIS),
  // chiuso: giorni della settimana di chiusura abituale (0 = domenica ... 6 = sabato)
  // orariFeriali / orariFestivi: es. "08:30-16:30" o "09:00-13:00, 15:30-18:30" (vuoto = sempre accessibile; "chiuso" = non visitabile)
  siti: [
    { id: 'normanni', zona: 'Palermo', nome: 'Palazzo dei Normanni – Cappella Palatina', durata: 75, costo: 0, coperto: true, lat: 38.1111, lng: 13.3535, orariFeriali: '08:30-16:30', orariFestivi: '08:30-12:30', url: 'https://www.federicosecondo.org', chiuso: [], note: 'Verificare slot/prenotazione. Domenica sospensione visite durante messa (ca. 09:45-11:00). Abbigliamento consono.' },
    { id: 'cattedrale', zona: 'Palermo', nome: 'Cattedrale di Palermo', durata: 45, costo: 0, coperto: true, lat: 38.1145, lng: 13.3561, orariFeriali: '09:00-17:30', orariFestivi: '09:00-13:00, 16:00-18:00', url: 'https://www.cattedrale.palermo.it', chiuso: [], note: 'Biglietti separati per tetti (scoperti), tesoro, cripta. Possibili funzioni religiose.' },
    { id: 'quattrocanti', zona: 'Palermo', nome: 'Quattro Canti e Piazza Pretoria', durata: 20, costo: 0, coperto: false, lat: 38.1157, lng: 13.3614, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['gesu', 'santacita', 'martorana'], chiuso: [], note: 'Sosta racconto e foto all\'aperto (sempre accessibile).' },
    { id: 'martorana', zona: 'Palermo', nome: 'Martorana e San Cataldo', durata: 40, costo: 0, coperto: true, lat: 38.1148, lng: 13.3627, orariFeriali: '09:30-13:00, 15:30-17:30', orariFestivi: '10:30-13:00', url: 'https://turismo.comune.palermo.it', chiuso: [], note: 'Ingressi separati. Domenica mattina funzioni di rito bizantino.' },
    { id: 'gesu', zona: 'Palermo', nome: 'Chiesa del Gesù (Casa Professa)', durata: 35, costo: 0, coperto: true, lat: 38.1128, lng: 13.3612, orariFeriali: '09:30-16:30', orariFestivi: '09:30-12:30', url: 'https://www.casaprofessa.it', chiuso: [], note: 'Capolavoro barocco a due passi da Ballarò. Ottima tappa al coperto.' },
    { id: 'santacita', zona: 'Palermo', nome: 'Oratori del Serpotta (Santa Cita / San Lorenzo)', durata: 45, costo: 0, coperto: true, lat: 38.1211, lng: 13.3638, orariFeriali: '10:00-17:30', orariFestivi: '10:00-17:30', url: 'https://www.amicimuseisiciliani.it', chiuso: [], note: 'Stucchi di Giacomo Serpotta. San Lorenzo è in via Immacolatella (Kalsa).' },
    { id: 'ballaro', zona: 'Palermo', nome: 'Mercato di Ballarò', durata: 40, costo: 0, coperto: false, lat: 38.1110, lng: 13.3608, orariFeriali: '08:00-14:30', orariFestivi: '08:30-13:30', url: '', altCoperto: ['gesu', 'cattedrale', 'normanni'], chiuso: [], note: 'Più vivo al mattino. Alto rischio dispersione: fissare punto di raccolta.' },
    { id: 'capo', zona: 'Palermo', nome: 'Mercato del Capo', durata: 30, costo: 0, coperto: false, lat: 38.1180, lng: 13.3555, orariFeriali: '08:00-14:00', orariFestivi: '08:30-13:00', url: '', altCoperto: ['massimo', 'salinas', 'santacita'], chiuso: [], note: 'Più vivo al mattino. Fissare punto di raccolta.' },
    { id: 'vucciria', zona: 'Palermo', nome: 'Vucciria', durata: 25, costo: 0, coperto: false, lat: 38.1176, lng: 13.3647, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['santacita', 'salinas', 'gam'], chiuso: [], note: '' },
    { id: 'massimo', zona: 'Palermo', nome: 'Teatro Massimo (visita interna)', durata: 40, costo: 0, coperto: true, lat: 38.1203, lng: 13.3572, orariFeriali: '09:30-18:00', orariFestivi: '09:30-18:00', url: 'https://www.teatromassimo.it', chiuso: [], note: 'Visite interne a orari fissi, verificare prove/spettacoli.' },
    { id: 'politeama', zona: 'Palermo', nome: 'Politeama e via Libertà', durata: 20, costo: 0, coperto: false, lat: 38.1251, lng: 13.3563, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['massimo', 'salinas'], chiuso: [], note: 'Passeggiata esterna.' },
    { id: 'zisa', zona: 'Palermo', nome: 'Castello della Zisa', durata: 45, costo: 0, coperto: true, lat: 38.1167, lng: 13.3411, orariFeriali: '09:00-18:30', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', chiuso: [1], note: 'Serve bus o taxi dal centro.' },
    { id: 'eremiti', zona: 'Palermo', nome: 'San Giovanni degli Eremiti', durata: 30, costo: 0, coperto: false, lat: 38.1095, lng: 13.3547, orariFeriali: '09:00-18:30', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', altCoperto: ['normanni', 'gesu', 'zisa'], chiuso: [], note: 'Chiostro e giardino arabo all\'aperto.' },
    { id: 'salinas', zona: 'Palermo', nome: 'Museo Archeologico Salinas', durata: 60, costo: 0, coperto: true, lat: 38.1210, lng: 13.3606, orariFeriali: '09:00-18:30', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', chiuso: [1], note: 'Ottima alternativa museale al coperto.' },
    { id: 'abatellis', zona: 'Palermo', nome: 'Palazzo Abatellis', durata: 60, costo: 0, coperto: true, lat: 38.1165, lng: 13.3693, orariFeriali: '09:00-18:00', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', chiuso: [1], note: 'Annunziata di Antonello da Messina e Trionfo della Morte.' },
    { id: 'gam', zona: 'Palermo', nome: 'Galleria d\'Arte Moderna (GAM)', durata: 50, costo: 0, coperto: true, lat: 38.1151, lng: 13.3659, orariFeriali: '09:30-18:30', orariFestivi: '09:30-18:30', url: 'https://www.gampalermo.it', chiuso: [1], note: 'Complesso monumentale Sant\'Anna, al coperto.' },
    { id: 'palazzomirto', zona: 'Palermo', nome: 'Palazzo Mirto', durata: 45, costo: 0, coperto: true, lat: 38.1169, lng: 13.3676, orariFeriali: '09:00-18:00', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', chiuso: [1], note: 'Dimora storica arredata alla Kalsa.' },
    { id: 'cappuccini', zona: 'Palermo', nome: 'Catacombe dei Cappuccini', durata: 40, costo: 0, coperto: true, lat: 38.1117, lng: 13.3396, orariFeriali: '09:00-17:00', orariFestivi: '09:00-17:00', url: 'https://www.catacombefraticappuccini.com', chiuso: [], note: 'Biglietti solo in cassa sul posto. Avvisare il gruppo sul contenuto; foto vietate.' },
    { id: 'mondello', zona: 'Palermo', nome: 'Mondello', durata: 60, costo: 0, coperto: false, lat: 38.2008, lng: 13.3262, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['palazzomirto', 'abatellis', 'salinas'], chiuso: [], note: 'Trasferimento bus. Sconsigliato con pioggia/vento forte.' },
    { id: 'monreale', zona: 'Monreale', nome: 'Duomo di Monreale', durata: 60, costo: 0, coperto: true, lat: 38.0819, lng: 13.2922, orariFeriali: '09:00-12:45, 14:00-17:00', orariFestivi: '14:00-17:00', url: 'https://www.duomomonreale.com', chiuso: [], note: 'Domenica mattina sospese visite turistiche per messe. Parcheggio bus dedicato.' },
    { id: 'chiostro', zona: 'Monreale', nome: 'Chiostro di Monreale', durata: 30, costo: 0, coperto: false, lat: 38.0814, lng: 13.2918, orariFeriali: '09:00-18:30', orariFestivi: '09:00-13:00', url: 'https://www.coopculture.it', altCoperto: ['museomonreale', 'monreale'], chiuso: [], note: 'Porticato aperto: esposto a pioggia e vento.' },
    { id: 'museomonreale', zona: 'Monreale', nome: 'Museo Diocesano di Monreale', durata: 45, costo: 0, coperto: true, lat: 38.0820, lng: 13.2927, orariFeriali: '09:30-13:00, 14:30-17:00', orariFestivi: '14:30-17:00', url: 'https://www.diocesimonreale.it', chiuso: [], note: 'Ottima estensione al coperto accanto al Duomo.' },
    { id: 'duomocefalu', zona: 'Cefalù', nome: 'Duomo di Cefalù', durata: 40, costo: 0, coperto: true, lat: 38.0396, lng: 14.0229, orariFeriali: '08:30-13:00, 15:30-18:30', orariFestivi: '08:30-10:45, 15:30-18:00', url: 'https://duomocefalu.it', chiuso: [], note: 'Abbigliamento consono. Verificare orari messe domenicali e percorsi torri/chiostro.' },
    { id: 'corsoruggero', zona: 'Cefalù', nome: 'Corso Ruggero (passeggiata esterna)', durata: 20, costo: 0, coperto: false, lat: 38.0383, lng: 14.0218, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['osteriomagno', 'mandralisca', 'duomocefalu'], chiuso: [], note: '' },
    { id: 'osteriomagno', zona: 'Cefalù', nome: 'Osterio Magno (sale interne)', durata: 30, costo: 0, coperto: true, lat: 38.0378, lng: 14.0216, orariFeriali: '10:00-13:00, 15:30-18:30', orariFestivi: '10:00-13:00, 15:30-18:30', url: 'https://duomocefalu.it', chiuso: [], note: 'Residenza normanna su Corso Ruggero, verificare mostre/orari.' },
    { id: 'lavatoio', zona: 'Cefalù', nome: 'Lavatoio medievale', durata: 15, costo: 0, coperto: false, lat: 38.0397, lng: 14.0201, orariFeriali: '09:00-19:00', orariFestivi: '09:00-19:00', url: 'https://visitcefalu.com', altCoperto: ['mandralisca', 'osteriomagno'], chiuso: [], note: 'Scalinata in pietra scivolosa in caso di pioggia; attenzione a mobilità ridotta.' },
    { id: 'mandralisca', zona: 'Cefalù', nome: 'Museo Mandralisca', durata: 35, costo: 0, coperto: true, lat: 38.0395, lng: 14.0215, orariFeriali: '09:00-19:00', orariFestivi: '09:00-19:00', url: 'https://www.fondazionemandralisca.it', chiuso: [], note: "Ritratto d'ignoto di Antonello da Messina. Perfetto in caso di maltempo." },
    { id: 'teatrocicero', zona: 'Cefalù', nome: 'Teatro Comunale Salvatore Cicero', durata: 25, costo: 0, coperto: true, lat: 38.0389, lng: 14.0228, orariFeriali: '09:30-13:00, 16:00-19:00', orariFestivi: '10:00-13:00', url: 'https://visitcefalu.com', chiuso: [], note: 'Gioiello ottocentesco al coperto, verificare apertura effettiva.' },
    { id: 'rocca', zona: 'Cefalù', nome: 'Rocca e Tempio di Diana', durata: 120, costo: 0, coperto: false, lat: 38.0373, lng: 14.0235, orariFeriali: '08:30-16:30', orariFestivi: '08:30-16:30', url: 'https://visitcefalu.com', altCoperto: ['mandralisca', 'osteriomagno', 'duomocefalu'], chiuso: [], note: 'Ultimo ingresso 1-2h prima della chiusura (estivo fino alle 19). Solo gruppi allenati.' },
    { id: 'lungomare', zona: 'Cefalù', nome: 'Lungomare e porticciolo', durata: 20, costo: 0, coperto: false, lat: 38.0402, lng: 14.0197, orariFeriali: '', orariFestivi: '', url: '', altCoperto: ['mandralisca', 'teatrocicero'], chiuso: [], note: 'Buon punto di raccolta finale col bel tempo.' }
  ]
};
