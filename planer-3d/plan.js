// Planer obozu – edycja planu na zdjęciu satelitarnym (Leaflet).
// Stan planu ma ten sam układ co dane z Planera terenu w Arkuszach (camps, tents, ents, pths, teren),
// więc widok 3D (app.js) pokazuje go bez zmian. Plan zapisuje się sam w przeglądarce i do pliku .json.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const KM = Math.PI / 180 * 6371008.8;
  const KLUCZ = 'planer3d.stan.v1';
  const KOLORY = ['#e8453c', '#f4b400', '#0f9d58', '#ab47bc', '#00acc1', '#ff7043', '#5c6bc0', '#9e9d24', '#ec407a', '#8d6e63'];
  // Rodzaje namiotów: kształt, domyślne wymiary (w – szerokość/średnica, h – długość), odciągi, kolor na planie.
  const TT = {
    pav:  { n: 'Pawilon (okrągły)', s: 'circle', w: 5, h: 5, g: 1, c: '#6fa8dc' },
    pav2: { n: 'Pawilon dwumasztowy (owal)', s: 'stadium', w: 4, h: 6, g: 1, c: '#3d85c6' },
    sto:  { n: 'Stożek', s: 'circle', w: 5, h: 5, g: 0, c: '#93c47d' },
    sax:  { n: 'Saxon', s: 'stadium', w: 5, h: 7, g: 0, c: '#f6b26b' },
    bud:  { n: 'Buda (wall tent)', s: 'rect', w: 3.5, h: 4.5, g: 1, c: '#b4a7d6' },
    sol:  { n: 'Soldier (wojskowy)', s: 'rect', w: 5, h: 5.8, g: 1, c: '#d5a6bd' },
    kw:   { n: 'Kwadrat (rycerski)', s: 'rect', w: 3, h: 4, g: 1, c: '#a2c4c9' },
    wia:  { n: 'Wiata / baldachim', s: 'rect', w: 4, h: 6, g: 1, c: '#c9a66b' },
    inne: { n: 'Inny namiot', s: 'rect', w: 4, h: 6, g: 1, c: '#cccccc' },
  };
  const PK = { toi: { n: 'ToiToi', c: '#1e88e5', i: 'WC' }, pry: { n: 'Prysznic', c: '#00897b', i: 'P' }, mau: { n: 'Woda (Mauser)', c: '#3949ab', i: 'H₂O' }, dng: { n: 'Niebezpieczne miejsce', c: '#d93025', i: '!' } };
  const START = { lat: 50.4031, lng: 19.4101, z: 18 };

  let S = null;              // stan planu
  let map, warstwy, grupa, wybor = null, narzedzie = null, tmp = [], tmpWarstwa = null, AC = '';
  const historia = [];

  // ---------- geometria (jak w edytorze Planera terenu) ----------
  function sloc(sh, w, h, e) {
    const p = []; let i, a;
    if (sh === 'stadium') {
      const Lo = Math.max(w, h), So = Math.min(w, h), r2 = So / 2 + e, L2 = (Lo - So) / 2;
      for (i = 0; i <= 24; i++) { a = -Math.PI / 2 + Math.PI * i / 24; p.push([L2 + r2 * Math.cos(a), r2 * Math.sin(a)]); }
      for (i = 0; i <= 24; i++) { a = Math.PI / 2 + Math.PI * i / 24; p.push([-L2 + r2 * Math.cos(a), r2 * Math.sin(a)]); }
      return p;
    }
    if (sh === 'circle') { const R = w / 2 + e; for (i = 0; i < 48; i++) { a = 2 * Math.PI * i / 48; p.push([R * Math.cos(a), R * Math.sin(a)]); } return p; }
    const X = h / 2 + e, Y = w / 2 + e;
    return [[-X, -Y], [X, -Y], [X, Y], [-X, Y]];
  }
  function przedsionek(t, e) {
    if (!(t.pa > 0 && t.pb > 0)) return null;
    let ym = 0; sloc(t.shape, t.w, t.h, 0).forEach((p) => { ym = Math.max(ym, p[1]); });
    const X = t.pa / 2 + e;
    return [[-X, 0], [X, 0], [X, ym + t.pb + e], [-X, ym + t.pb + e]];
  }
  function tll(t, p) {
    const th = (t.rot || 0) * Math.PI / 180, co = Math.cos(t.lat * Math.PI / 180);
    const x = p[0] * Math.cos(th) + p[1] * Math.sin(th), y = -p[0] * Math.sin(th) + p[1] * Math.cos(th);
    return [t.lat + y / KM, t.lng + x / (KM * co)];
  }
  function lokal(o, ll) { const co = Math.cos(o.lat * Math.PI / 180); return [(ll[1] - o.lng) * KM * co, (ll[0] - o.lat) * KM]; }
  function pole(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
  function poleLL(pts) { if (pts.length < 3) return 0; const o = { lat: pts[0][0], lng: pts[0][1] }; return pole(pts.map((q) => lokal(o, q))); }
  function wPoli(q, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { if (((P[i][1] > q[1]) !== (P[j][1] > q[1])) && (q[0] < (P[j][0] - P[i][0]) * (q[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0])) c = !c; } return c; }
  function strefa(t) { return sloc(t.shape, t.w, t.h, t.guy ? (t.gd > 0 ? t.gd : 1) : 0).map((p) => tll(t, p)); }
  function obrys(t) { return sloc(t.shape, t.w, t.h, 0).map((p) => tll(t, p)); }
  const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const id = (p) => p + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- stan ----------
  function pusty() { return { v: 1, nazwa: 'Mój obóz', own: '', camps: [], tents: [], ents: [], pths: [], teren: { areas: [], pois: [] }, widok: null }; }
  function wczytajStan(demo) {
    try { const s = JSON.parse(localStorage.getItem(KLUCZ)); if (s && s.v === 1) return s; } catch (e) { /* brak */ }
    return demo ? JSON.parse(JSON.stringify(Object.assign(pusty(), demo, { demo: false, nazwa: 'Przykładowy plan' }))) : pusty();
  }
  function uzupelnij() {
    S.teren = S.teren || { areas: [], pois: [] }; S.teren.areas = S.teren.areas || []; S.teren.pois = S.teren.pois || [];
    ['camps', 'tents', 'ents', 'pths'].forEach((k) => { S[k] = S[k] || []; });
    S.camps.forEach((c, i) => { if (!c.kol) c.kol = KOLORY[i % KOLORY.length]; c.granice = c.granice || { pts: [], closed: false }; });
    [S.tents, S.ents, S.pths, S.teren.areas, S.teren.pois].forEach((L) => L.forEach((o) => { if (!o.id) o.id = id('x'); }));
    S.tents.forEach((t) => { if (!t.c) t.c = '_teren'; });
  }
  let zapisT = null;
  function zapisz() {
    clearTimeout(zapisT);
    zapisT = setTimeout(() => { try { localStorage.setItem(KLUCZ, JSON.stringify(S)); $('stan').textContent = 'Zapisano w przeglądarce'; } catch (e) { $('stan').textContent = 'Nie udało się zapisać w przeglądarce – zapisz plik'; } }, 400);
  }
  function zmiana() { historia.push(JSON.stringify(S)); if (historia.length > 60) historia.shift(); }
  function zmieniono() { rysuj(); panel(); zapisz(); }
  function cofnij() { const s = historia.pop(); if (!s) return; S = JSON.parse(s); wybor = null; zmieniono(); }
  function oboz(cid) { return S.camps.find((c) => c.id === cid); }

  // ---------- mapa ----------
  function init(demo) {
    S = wczytajStan(demo); uzupelnij();
    AC = (S.camps[0] || {}).id || '';
    const w = S.widok || START;
    map = L.map('mapa', { zoomControl: true, maxZoom: 22, doubleClickZoom: false }).setView([w.lat, w.lng], w.z);
    warstwy = {
      'Zdjęcie satelitarne': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 22, attribution: 'Esri World Imagery' }),
      'Mapa (OpenStreetMap)': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 22, attribution: '© OpenStreetMap' }),
    };
    warstwy['Zdjęcie satelitarne'].addTo(map);
    L.control.layers(warstwy, null, { position: 'topright' }).addTo(map);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    grupa = L.layerGroup().addTo(map);
    map.on('moveend', () => { const c = map.getCenter(); S.widok = { lat: c.lat, lng: c.lng, z: map.getZoom() }; zapisz(); });
    map.on('click', klikMapy);
    const skala = () => map.getContainer().classList.toggle('daleko', map.getZoom() < 19);
    map.on('zoomend', () => { skala(); rysuj(); }); skala();
    map.on('dblclick', () => { if (narzedzie === 'granice' || narzedzie === 'sciezka' || narzedzie === 'strefa') zakoncz(); });
    map.on('mousemove', (e) => { if (tmp.length && (narzedzie === 'granice' || narzedzie === 'sciezka' || narzedzie === 'strefa')) podglad(e.latlng); });
    wire();
    rysuj(); panel();
    if (!S.widok) dopasuj();
  }

  // ---------- rysowanie planu ----------
  function rysuj() {
    grupa.clearLayers();
    const ed = (fn) => (e) => { L.DomEvent.stopPropagation(e); fn(e); };
    S.teren.areas.forEach((a) => {
      if (a.pts.length < 2) return;
      const kol = a.kind === 'gt' ? '#ff6d00' : a.kind === 'park' ? '#5f6368' : '#8e24aa';
      const wyb = wybor && wybor.k === 'strefa' && wybor.id === a.id;
      const o = L.polygon(a.pts, { color: wyb ? '#1a73e8' : kol, weight: wyb ? 3 : 2, dashArray: a.kind === 'gt' ? '8 6' : null, fillOpacity: a.kind === 'gt' ? 0 : 0.2 }).addTo(grupa);
      o.on('click', (e) => { if (narzedzie) return; L.DomEvent.stopPropagation(e); wybierz({ k: 'strefa', id: a.id }); });
      if (a.name) L.tooltip({ permanent: true, direction: 'center', className: 'tt' }).setLatLng(L.polygon(a.pts).getBounds().getCenter()).setContent(esc(a.name)).addTo(grupa);
    });
    S.pths.forEach((p) => {
      const o = L.polyline(p.pts, { color: p.kind === 'road' ? '#bfa57a' : '#e3d3a8', weight: Math.max(3, metryPx(+p.w || 1)), opacity: 0.8 }).addTo(grupa);
      o.on('click', ed(() => wybierz({ k: 'pth', id: p.id })));
      if (wybor && wybor.k === 'pth' && wybor.id === p.id) L.polyline(p.pts, { color: '#1a73e8', weight: 2, dashArray: '4 4', interactive: false }).addTo(grupa);
    });
    S.camps.forEach((c) => {
      const g = c.granice; if (!g.pts.length) return;
      const st = { color: c.kol, weight: c.id === AC ? 3 : 2, fillColor: c.kol, fillOpacity: c.id === AC ? 0.15 : 0.08 };
      const o = (g.closed ? L.polygon(g.pts, st) : L.polyline(g.pts, st)).addTo(grupa);
      o.on('click', (e) => { if (narzedzie) return; L.DomEvent.stopPropagation(e); AC = c.id; wybierz({ k: 'oboz', id: c.id }); });
      L.tooltip({ permanent: true, direction: 'center', className: 'tt tto' }).setLatLng(L.polygon(g.pts).getBounds().getCenter()).setContent(esc(c.name)).addTo(grupa);
      if (wybor && wybor.k === 'oboz' && wybor.id === c.id) g.pts.forEach((q, i) => {
        const m = L.marker(q, { draggable: true, icon: L.divIcon({ className: 'vx', iconSize: [14, 14] }) }).addTo(grupa);
        m.on('dragstart', zmiana);
        m.on('drag', (e) => { g.pts[i] = [e.latlng.lat, e.latlng.lng]; o.setLatLngs(g.pts); });
        m.on('dragend', () => zmieniono());
        m.on('contextmenu', () => { if (g.pts.length > 3) { zmiana(); g.pts.splice(i, 1); zmieniono(); } });
      });
    });
    const kolizje = sprawdzKolizje();
    S.tents.forEach((t) => {
      const tt = TT[t.type] || TT.inne, wyb = wybor && wybor.k === 'namiot' && wybor.id === t.id;
      if (t.guy) L.polygon(strefa(t), { color: tt.c, weight: 1, dashArray: '3 4', fill: false, interactive: false }).addTo(grupa);
      const B = przedsionek(t, 0);
      if (B) L.polygon(B.map((p) => tll(t, p)), { color: tt.c, weight: 1, fillOpacity: 0.25, interactive: false }).addTo(grupa);
      const o = L.polygon(obrys(t), { color: kolizje.has(t.id) ? '#d92d20' : (wyb ? '#1a73e8' : '#344054'), weight: wyb || kolizje.has(t.id) ? 3 : 1.5, fillColor: tt.c, fillOpacity: 0.75 }).addTo(grupa);
      o.on('click', ed(() => wybierz({ k: 'namiot', id: t.id })));
      const srodek = L.marker([t.lat, t.lng], { draggable: true, icon: L.divIcon({ className: 'tlab', html: '<span>' + esc(t.name || tt.n) + '</span>', iconSize: [0, 0] }) }).addTo(grupa);
      srodek.on('click', ed(() => wybierz({ k: 'namiot', id: t.id })));
      srodek.on('dragstart', () => { zmiana(); wybor = { k: 'namiot', id: t.id }; });
      srodek.on('drag', (e) => { t.lat = e.latlng.lat; t.lng = e.latlng.lng; o.setLatLngs(obrys(t)); });
      srodek.on('dragend', () => { const ic = wObozie([t.lat, t.lng]); t.c = ic || t.c || '_teren'; zmieniono(); });
      if (wyb) {
        let ym = 0; sloc(t.shape, t.w, t.h, 0).forEach((p) => { ym = Math.max(ym, p[1]); });
        const r = L.marker(tll(t, [0, ym + 1.2]), { draggable: true, icon: L.divIcon({ className: 'rh', iconSize: [16, 16] }), title: 'Przeciągnij, aby obrócić' }).addTo(grupa);
        r.on('dragstart', zmiana);
        r.on('drag', (e) => { const q = lokal(t, [e.latlng.lat, e.latlng.lng]); t.rot = Math.round(((Math.atan2(q[0], q[1]) * 180 / Math.PI) % 360 + 360) % 360); o.setLatLngs(obrys(t)); $('t_rot') && ($('t_rot').value = t.rot, $('t_rotv').textContent = t.rot + '°'); });
        r.on('dragend', () => zmieniono());
      }
    });
    S.ents.forEach((e) => {
      const c = oboz(e.c), m = L.marker([e.lat, e.lng], { draggable: true, icon: L.divIcon({ className: 'enb', html: '<span style="background:' + (c ? c.kol : '#067647') + '">Brama' + (e.name ? ': ' + esc(e.name) : '') + '</span>', iconSize: [0, 0] }) }).addTo(grupa);
      m.on('click', ed(() => wybierz({ k: 'brama', id: e.id })));
      m.on('dragstart', zmiana); m.on('dragend', (ev) => { e.lat = ev.target.getLatLng().lat; e.lng = ev.target.getLatLng().lng; zmieniono(); });
    });
    S.teren.pois.forEach((p) => {
      const d = PK[p.kind] || { n: p.kind === 'wj' ? 'Wjazd' : p.kind === 'zk' ? 'Zakaz wjazdu' : p.kind, c: p.kind === 'wj' ? '#188038' : '#c5221f', i: p.kind === 'wj' ? '⇨' : '⛔' };
      const m = L.marker([p.lat, p.lng], { draggable: true, icon: L.divIcon({ className: 'pk', html: '<span style="background:' + d.c + '" title="' + esc(d.n + (p.desc ? ': ' + p.desc : '')) + '">' + d.i + '</span>', iconSize: [0, 0] }) }).addTo(grupa);
      m.on('click', ed(() => wybierz({ k: 'punkt', id: p.id })));
      m.on('dragstart', zmiana); m.on('dragend', (ev) => { p.lat = ev.target.getLatLng().lat; p.lng = ev.target.getLatLng().lng; zmieniono(); });
    });
  }
  function metryPx(m) { const c = map.getCenter(); return m / (156543.03392 * Math.cos(c.lat * Math.PI / 180) / 2 ** map.getZoom()); }
  function wObozie(q) { const c = S.camps.find((o) => o.granice.closed && o.granice.pts.length > 2 && wPoli([q[1], q[0]], o.granice.pts.map((p) => [p[1], p[0]]))); return c ? c.id : ''; }
  function sprawdzKolizje() {
    const zle = new Set(), T = S.tents;
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
      const a = T[i], b = T[j];
      if (Math.abs(a.lat - b.lat) * KM > 25 || Math.abs(a.lng - b.lng) * KM * 0.64 > 25) continue;
      const A = strefa(a).map((p) => [p[1], p[0]]), B = obrys(b).map((p) => [p[1], p[0]]), A2 = obrys(a).map((p) => [p[1], p[0]]), B2 = strefa(b).map((p) => [p[1], p[0]]);
      if (B.some((q) => wPoli(q, A)) || A2.some((q) => wPoli(q, B2))) { zle.add(a.id); zle.add(b.id); }
    }
    return zle;
  }

  // ---------- narzędzia ----------
  function ustawNarzedzie(n, dane) {
    narzedzie = n; tmp = []; if (tmpWarstwa) { map.removeLayer(tmpWarstwa); tmpWarstwa = null; }
    document.querySelectorAll('#bok button[data-n]').forEach((b) => b.classList.toggle('on', !!n && b.dataset.n === n && (!b.dataset.t || b.dataset.t === dane)));
    map.getContainer().style.cursor = n ? 'crosshair' : '';
    narzedzie_dane = dane || null;
    const pod = { granice: 'Klikaj narożniki granicy obozu. Dwuklik lub „Gotowe” kończy.', namiot: 'Kliknij na mapie, gdzie postawić namiot.', brama: 'Kliknij miejsce wejścia do obozu.', sciezka: 'Klikaj punkty ścieżki. Dwuklik lub „Gotowe” kończy.', punkt: 'Kliknij miejsce na mapie.', strefa: 'Klikaj narożniki strefy (parking, strefa organizatorów…). Dwuklik lub „Gotowe” kończy.' };
    $('podp').textContent = n ? pod[n] : ''; $('podpBox').style.display = n ? 'flex' : 'none';
    $('podpOk').style.display = n === 'granice' || n === 'sciezka' || n === 'strefa' ? '' : 'none';
  }
  let narzedzie_dane = null;
  function klikMapy(e) {
    const q = [e.latlng.lat, e.latlng.lng];
    if (!narzedzie) { if (wybor) wybierz(null); return; }
    if (narzedzie === 'granice' || narzedzie === 'sciezka' || narzedzie === 'strefa') { tmp.push(q); podglad(); return; }
    zmiana();
    if (narzedzie === 'namiot') {
      const ty = narzedzie_dane || 'pav', tt = TT[ty], n = S.tents.filter((t) => t.type === ty).length + 1;
      const t = { id: id('t'), type: ty, shape: tt.s, w: tt.w, h: tt.h, name: tt.n.split(' (')[0] + ' ' + n, lat: q[0], lng: q[1], rot: 0, guy: tt.g, pa: 0, pb: 0, gd: 0, c: wObozie(q) || '_teren' };
      S.tents.push(t); wybor = { k: 'namiot', id: t.id };
    } else if (narzedzie === 'brama') {
      const c = wObozie(q) || AC; if (!c) { historia.pop(); alertuj('Najpierw dodaj obóz i narysuj jego granice.'); return; }
      const e2 = { id: id('e'), c, lat: q[0], lng: q[1], ang: 0, name: '' };
      S.ents.push(e2); wybor = { k: 'brama', id: e2.id };
    } else if (narzedzie === 'punkt') {
      const p = { id: id('p'), kind: narzedzie_dane, lat: q[0], lng: q[1], rot: 0, desc: '' };
      S.teren.pois.push(p); wybor = { k: 'punkt', id: p.id };
    }
    ustawNarzedzie(null); zmieniono();
  }
  function podglad(kursor) {
    if (tmpWarstwa) map.removeLayer(tmpWarstwa);
    const pts = kursor ? tmp.concat([[kursor.lat, kursor.lng]]) : tmp;
    tmpWarstwa = L.polyline(pts, { color: '#ffeb3b', weight: 3, dashArray: '6 4', interactive: false }).addTo(map);
  }
  function zakoncz() {
    if (narzedzie === 'granice' && tmp.length >= 3) {
      zmiana(); const c = oboz(AC); c.granice = { pts: tmp.slice(), closed: true };
      S.tents.forEach((t) => { if (t.c === '_teren' && wObozie([t.lat, t.lng]) === c.id) t.c = c.id; });
      wybor = { k: 'oboz', id: c.id };
    } else if (narzedzie === 'sciezka' && tmp.length >= 2) {
      zmiana(); const p = { id: id('s'), kind: '', w: +narzedzie_dane || 1, pts: tmp.slice(), c: wObozie(tmp[0]) || '_teren' };
      S.pths.push(p); wybor = { k: 'pth', id: p.id };
    } else if (narzedzie === 'strefa' && tmp.length >= 3) {
      zmiana(); const a = { id: id('a'), kind: narzedzie_dane || 'ob', name: '', desc: '', pts: tmp.slice() };
      S.teren.areas.push(a); wybor = { k: 'strefa', id: a.id };
    }
    ustawNarzedzie(null); zmieniono();
  }
  function alertuj(t) { $('stan').textContent = t; $('stan').classList.add('zle'); setTimeout(() => $('stan').classList.remove('zle'), 3000); }

  // ---------- panel boczny ----------
  function wybierz(w) {
    wybor = w;
    if (w && w.k === 'namiot') { const t = S.tents.find((x) => x.id === w.id); if (t && oboz(t.c)) AC = t.c; }
    if (w && w.k === 'brama') { const e = S.ents.find((x) => x.id === w.id); if (e && oboz(e.c)) AC = e.c; }
    rysuj(); panel();
  }
  function panel() {
    // lista obozów
    const sel = $('oboz'); sel.textContent = '';
    S.camps.forEach((c) => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; sel.appendChild(o); });
    if (!oboz(AC) && S.camps[0]) AC = S.camps[0].id;
    sel.value = AC; sel.disabled = !S.camps.length;
    $('gran').disabled = $('brama').disabled = !S.camps.length;
    const c = oboz(AC);
    if (c) {
      const P = c.granice.closed ? poleLL(c.granice.pts) : 0, T = S.tents.filter((t) => t.c === c.id), pt = T.reduce((s, t) => s + pole(sloc(t.shape, t.w, t.h, 0)), 0);
      $('obStat').textContent = (P ? 'Powierzchnia: ' + Math.round(P) + ' m² · ' : 'Bez granic · ') + T.length + ' nam. (' + Math.round(pt) + ' m²' + (P ? ', ' + Math.round(pt / P * 100) + '%' : '') + ')';
    } else $('obStat').textContent = 'Dodaj obóz, żeby rysować granice i bramy.';
    const kol = sprawdzKolizje().size;
    $('kolizje').style.display = kol ? 'block' : 'none';
    $('kolizje').textContent = kol ? 'Uwaga: ' + kol + ' namiot(y) wchodzą w odciągi innych (czerwony obrys).' : '';
    // edycja wybranego
    const E = $('edycja'); E.textContent = '';
    if (!wybor) { E.style.display = 'none'; return; }
    E.style.display = 'block';
    const pole_ = (et, el) => { const l = document.createElement('label'); l.textContent = et; l.appendChild(el); E.appendChild(l); return el; };
    const inp = (typ, v, a) => { const i = document.createElement('input'); i.type = typ; i.value = v; Object.assign(i, a || {}); return i; };
    const przycisk = (t, fn, kl) => { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; if (kl) b.className = kl; return b; };
    const naglowek = (t) => { const h = document.createElement('h3'); h.textContent = t; E.appendChild(h); };
    const zm = (fn) => function () { zmiana(); fn.call(this); zmieniono(); };
    if (wybor.k === 'namiot') {
      const t = S.tents.find((x) => x.id === wybor.id); if (!t) { wybor = null; E.style.display = 'none'; return; }
      naglowek('Namiot');
      pole_('Nazwa', inp('text', t.name || '')).onchange = zm(function () { t.name = this.value.slice(0, 60); });
      const s = document.createElement('select');
      Object.keys(TT).forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = TT[k].n; s.appendChild(o); });
      s.value = t.type; pole_('Rodzaj', s).onchange = zm(function () { const tt = TT[this.value]; t.type = this.value; t.shape = tt.s; t.w = tt.w; t.h = tt.h; });
      if (t.shape === 'circle') pole_('Średnica (m)', inp('number', t.w, { step: 0.1, min: 0.5 })).onchange = zm(function () { t.w = t.h = Math.max(0.5, +this.value || 1); });
      else {
        pole_('Szerokość a (m)', inp('number', t.w, { step: 0.1, min: 0.5 })).onchange = zm(function () { t.w = Math.max(0.5, +this.value || 1); });
        pole_('Długość b (m)', inp('number', t.h, { step: 0.1, min: 0.5 })).onchange = zm(function () { t.h = Math.max(0.5, +this.value || 1); });
      }
      const r = inp('range', t.rot || 0, { min: 0, max: 359, step: 1, id: 't_rot' });
      const rl = pole_('Obrót', r).parentNode; const rv = document.createElement('span'); rv.id = 't_rotv'; rv.textContent = (t.rot || 0) + '°'; rl.insertBefore(rv, r);
      r.onpointerdown = zmiana; r.oninput = function () { t.rot = +this.value; rv.textContent = t.rot + '°'; rysuj(); }; r.onchange = () => zapisz();
      const g = inp('checkbox', '', { checked: !!t.guy }); const gl = pole_('Odciągi', g).parentNode; gl.className = 'chk';
      g.onchange = zm(function () { t.guy = this.checked ? 1 : 0; });
      if (t.guy) pole_('Odległość odciągów (m)', inp('number', t.gd > 0 ? t.gd : 1, { step: 0.1, min: 0.2 })).onchange = zm(function () { t.gd = Math.max(0.2, +this.value || 1); });
      const pc = inp('checkbox', '', { checked: t.pa > 0 && t.pb > 0 }); const pl = pole_('Przedsionek', pc).parentNode; pl.className = 'chk';
      pc.onchange = zm(function () { if (this.checked) { t.pa = 2; t.pb = 1.5; } else { t.pa = t.pb = 0; } });
      if (t.pa > 0 && t.pb > 0) {
        pole_('Przedsionek – szerokość (m)', inp('number', t.pa, { step: 0.1, min: 0.5 })).onchange = zm(function () { t.pa = Math.max(0.5, +this.value || 1); });
        pole_('Przedsionek – głębokość (m)', inp('number', t.pb, { step: 0.1, min: 0.5 })).onchange = zm(function () { t.pb = Math.max(0.5, +this.value || 1); });
      }
      const info = document.createElement('small'); info.textContent = 'Powierzchnia ' + fmt(pole(sloc(t.shape, t.w, t.h, 0))) + ' m². Przeciągnij namiot za nazwę, a czerwonym punktem obracaj.'; E.appendChild(info);
      const r2 = document.createElement('div'); r2.className = 'r';
      r2.append(przycisk('Duplikuj', zm(() => { const k = Object.assign({}, t, { id: id('t'), lat: t.lat - 7 / KM, name: (t.name || '') + ' (kopia)' }); S.tents.push(k); wybor = { k: 'namiot', id: k.id }; })),
        przycisk('W 3D', () => window.PLAN.do3D(t)), przycisk('Usuń', zm(() => { S.tents = S.tents.filter((x) => x !== t); wybor = null; }), 'del'));
      E.appendChild(r2);
    } else if (wybor.k === 'oboz') {
      const c2 = oboz(wybor.id); if (!c2) { wybor = null; return panel(); }
      naglowek('Obóz');
      pole_('Nazwa', inp('text', c2.name)).onchange = zm(function () { c2.name = this.value.slice(0, 60) || c2.name; });
      pole_('Kolor', inp('color', c2.kol)).onchange = zm(function () { c2.kol = this.value; });
      const info = document.createElement('small'); info.textContent = 'Przeciągaj żółte narożniki. Prawy klik na narożniku usuwa go.'; E.appendChild(info);
      const r2 = document.createElement('div'); r2.className = 'r';
      r2.append(przycisk('Rysuj granice od nowa', () => { AC = c2.id; ustawNarzedzie('granice'); }), przycisk('Usuń obóz', zm(() => {
        S.camps = S.camps.filter((x) => x !== c2); S.ents = S.ents.filter((e) => e.c !== c2.id); S.tents.forEach((t) => { if (t.c === c2.id) t.c = '_teren'; }); wybor = null;
      }), 'del'));
      E.appendChild(r2);
    } else if (wybor.k === 'brama') {
      const e = S.ents.find((x) => x.id === wybor.id); if (!e) { wybor = null; return panel(); }
      naglowek('Brama obozu');
      pole_('Nazwa', inp('text', e.name || '')).onchange = zm(function () { e.name = this.value.slice(0, 60); });
      const r = inp('range', e.ang || 0, { min: 0, max: 359 }); const rl = pole_('Kierunek przejścia', r).parentNode; const rv = document.createElement('span'); rv.textContent = (e.ang || 0) + '°'; rl.insertBefore(rv, r);
      r.onpointerdown = zmiana; r.oninput = function () { e.ang = +this.value; rv.textContent = e.ang + '°'; }; r.onchange = () => zmieniono();
      const r2 = document.createElement('div'); r2.className = 'r'; r2.append(przycisk('Usuń', zm(() => { S.ents = S.ents.filter((x) => x !== e); wybor = null; }), 'del')); E.appendChild(r2);
    } else if (wybor.k === 'pth') {
      const p = S.pths.find((x) => x.id === wybor.id); if (!p) { wybor = null; return panel(); }
      naglowek(p.kind === 'road' ? 'Droga' : 'Ścieżka');
      pole_('Szerokość (m)', inp('number', p.w, { step: 0.5, min: 0.5 })).onchange = zm(function () { p.w = Math.max(0.5, +this.value || 1); });
      const r2 = document.createElement('div'); r2.className = 'r'; r2.append(przycisk('Usuń', zm(() => { S.pths = S.pths.filter((x) => x !== p); wybor = null; }), 'del')); E.appendChild(r2);
    } else if (wybor.k === 'strefa') {
      const a = S.teren.areas.find((x) => x.id === wybor.id); if (!a) { wybor = null; return panel(); }
      naglowek('Strefa terenu');
      pole_('Nazwa', inp('text', a.name || '')).onchange = zm(function () { a.name = this.value.slice(0, 60); });
      const s = document.createElement('select');
      [['ob', 'Strefa (np. organizatorzy)'], ['park', 'Parking'], ['gt', 'Granica terenu']].forEach(([k, n]) => { const o = document.createElement('option'); o.value = k; o.textContent = n; s.appendChild(o); });
      s.value = a.kind; pole_('Rodzaj', s).onchange = zm(function () { a.kind = this.value; });
      const info = document.createElement('small'); info.textContent = 'Powierzchnia ' + Math.round(poleLL(a.pts)) + ' m².'; E.appendChild(info);
      const r2 = document.createElement('div'); r2.className = 'r'; r2.append(przycisk('Usuń', zm(() => { S.teren.areas = S.teren.areas.filter((x) => x !== a); wybor = null; }), 'del')); E.appendChild(r2);
    } else if (wybor.k === 'punkt') {
      const p = S.teren.pois.find((x) => x.id === wybor.id); if (!p) { wybor = null; return panel(); }
      naglowek((PK[p.kind] || {}).n || 'Punkt');
      pole_('Opis', inp('text', p.desc || '')).onchange = zm(function () { p.desc = this.value.slice(0, 200); });
      const r2 = document.createElement('div'); r2.className = 'r'; r2.append(przycisk('Usuń', zm(() => { S.teren.pois = S.teren.pois.filter((x) => x !== p); wybor = null; }), 'del')); E.appendChild(r2);
    }
  }

  // ---------- szukanie miejsca, pliki ----------
  async function szukaj() {
    const q = $('szukaj').value.trim(); if (!q) return;
    const m = q.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)\s*$/);
    if (m) { map.setView([+m[1].replace(',', '.'), +m[2].replace(',', '.')], 18); return; }
    try {
      const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q))).json();
      if (r[0]) map.setView([+r[0].lat, +r[0].lon], 17); else alertuj('Nie znaleziono: ' + q);
    } catch (e) { alertuj('Wyszukiwarka nie odpowiada. Wpisz współrzędne, np. 50.403, 19.410'); }
  }
  function pobierzPlik() {
    const b = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = (S.nazwa || 'plan-obozu').replace(/[^\wąćęłńóśźżĄĆĘŁŃÓŚŹŻ -]/g, '') + '.json';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function wczytajPlik(f) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result); if (!d || !Array.isArray(d.tents) && !Array.isArray(d.camps)) throw new Error('to nie jest plan obozu');
        zmiana(); S = Object.assign(pusty(), d, { v: 1, demo: false }); uzupelnij();
        AC = (S.camps[0] || {}).id || ''; wybor = null; zmieniono(); dopasuj();
      } catch (e) { alertuj('Nie udało się wczytać pliku: ' + e.message); }
    };
    r.readAsText(f);
  }
  function dopasuj() {
    const P = [];
    S.camps.forEach((c) => c.granice.pts.forEach((q) => P.push(q))); S.tents.forEach((t) => P.push([t.lat, t.lng]));
    if (P.length) map.fitBounds(L.latLngBounds(P), { padding: [60, 60], maxZoom: 20 });
  }
  function nowyOboz() {
    const n = (prompt('Nazwa obozu:', 'Obóz ' + (S.camps.length + 1)) || '').trim(); if (!n) return;
    zmiana(); const c = { id: id('o'), name: n.slice(0, 60), kol: KOLORY[S.camps.length % KOLORY.length], granice: { pts: [], closed: false } };
    S.camps.push(c); AC = c.id; zmieniono(); ustawNarzedzie('granice');
  }

  // ---------- przyciski ----------
  function wire() {
    $('szukajB').onclick = szukaj; $('szukaj').onkeydown = (e) => { if (e.key === 'Enter') szukaj(); };
    $('oboz').onchange = function () { AC = this.value; wybierz({ k: 'oboz', id: AC }); };
    $('nowyOb').onclick = nowyOboz;
    $('gran').onclick = () => ustawNarzedzie('granice');
    $('brama').onclick = () => ustawNarzedzie('brama');
    $('sciezka').onclick = () => ustawNarzedzie('sciezka', $('sciezkaW').value);
    $('strefa').onclick = () => ustawNarzedzie('strefa', 'ob');
    const kat = $('katalog');
    Object.keys(TT).forEach((k) => {
      const b = document.createElement('button'); b.dataset.n = 'namiot'; b.dataset.t = k; b.className = 'kat';
      b.innerHTML = '<i style="background:' + TT[k].c + ';border-radius:' + (TT[k].s === 'rect' ? '2px' : '50%') + '"></i>' + esc(TT[k].n);
      b.onclick = () => ustawNarzedzie('namiot', k);
      kat.appendChild(b);
    });
    Object.keys(PK).forEach((k) => {
      const b = document.createElement('button'); b.dataset.n = 'punkt'; b.dataset.t = k; b.className = 'kat';
      b.innerHTML = '<i style="background:' + PK[k].c + '"></i>' + esc(PK[k].n);
      b.onclick = () => ustawNarzedzie('punkt', k); $('punkty').appendChild(b);
    });
    $('podpOk').onclick = zakoncz; $('podpX').onclick = () => ustawNarzedzie(null);
    $('cofnij').onclick = cofnij;
    $('zapiszPlik').onclick = pobierzPlik;
    $('wczytaj').onclick = () => $('plik').click();
    $('plik').onchange = function () { if (this.files[0]) wczytajPlik(this.files[0]); this.value = ''; };
    $('nowy').onclick = () => { if (confirm('Zacząć nowy, pusty plan? Obecny zostanie usunięty z przeglądarki (zapisz go wcześniej do pliku).')) { zmiana(); const w = S.widok; S = pusty(); S.widok = w; AC = ''; wybor = null; zmieniono(); } };
    $('dopasuj').onclick = dopasuj;
    addEventListener('keydown', (e) => {
      if (document.body.classList.contains('plan') === false) return;
      if (e.target.matches('input,select,textarea')) return;
      if (e.key === 'Escape') ustawNarzedzie(null);
      if (e.key === 'Enter' && narzedzie) zakoncz();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); cofnij(); }
      if ((e.key === 'Delete') && wybor) { const b = document.querySelector('#edycja .del'); if (b) b.click(); }
      if (e.key === 'Backspace' && tmp.length) { tmp.pop(); podglad(); }
    });
  }

  window.PLAN = {
    init,
    stan: () => JSON.parse(JSON.stringify(S)),
    odswiez() { setTimeout(() => map.invalidateSize(), 0); },
    widok() { const c = map.getCenter(), b = map.getBounds(); return { lat: c.lat, lng: c.lng, szer: map.distance(b.getSouthWest(), b.getSouthEast()) }; },
    edytuj(tid) { const t = S.tents.find((x) => x.id === tid); if (t) { map.setView([t.lat, t.lng], Math.max(map.getZoom(), 20)); wybierz({ k: 'namiot', id: t.id }); } },
    do3D: () => {},
  };
})();
