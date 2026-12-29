// Widok 3D obozu – moduł do Planera terenu.
// Dane planu przychodzą z edytora mapy (postMessage, typ "w3d-dane") albo z pliku demo.json.
// Teren: zdjęcie Esri World Imagery (kafelki na żywo) + model wysokości (teren-dem.json lub kafelki Terrarium).
// Namioty: modele glTF z Lagerplanera, skalowane do wymiarów z planu.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const $ = (id) => document.getElementById(id);
const KM = Math.PI / 180 * 6371008.8;          // metry na stopień szerokości
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const MARGINES = 90;                             // metry terenu wokół planu

// Rodzaje namiotów z planera → model Lagerplanera (w = wymiar wzdłuż osi x modelu, d = wzdłuż osi z).
const TT = {
  pav:  { n: 'Pawilon', m: '30', w: 5, d: 5, kol: '#6fa8dc' },
  pav2: { n: 'Pawilon dwumasztowy', m: '31', w: 6, d: 4, kol: '#3d85c6' },
  sto:  { n: 'Stożek', m: '44', w: 5, d: 5, kol: '#93c47d' },
  sax:  { n: 'Saxon', m: '21', w: 7, d: 5, kol: '#f6b26b' },
  bud:  { n: 'Buda', m: '25', w: 3.5, d: 4.5, kol: '#b4a7d6' },
  sol:  { n: 'Soldier', m: '7', w: 5, d: 5.8, kol: '#d5a6bd' },
  kw:   { n: 'Kwadrat', m: '11', w: 4, d: 3, kol: '#a2c4c9' },
  wia:  { n: 'Wiata', m: '34', w: 6, d: 6, kol: '#c9a66b' },
  inne: { n: 'Inne', m: '37', w: 6, d: 4, kol: '#cccccc' },
};
const KOLORY = ['#e8453c', '#f4b400', '#0f9d58', '#ab47bc', '#00acc1', '#ff7043', '#5c6bc0', '#9e9d24', '#ec407a', '#8d6e63'];
const POI = {
  toi: { n: 'ToiToi', kol: 0x1e88e5, w: 1.2, h: 2.3, d: 1.2 },
  pry: { n: 'Prysznic', kol: 0x00897b, w: 1.2, h: 2.3, d: 1.2 },
  mau: { n: 'Mauser (woda)', kol: 0xf2f2f2, w: 1.2, h: 1.15, d: 1.0 },
  dng: { n: 'Niebezpieczne miejsce', kol: 0xd93025 },
  wj:  { n: 'Wjazd na teren', kol: 0x188038 },
  zk:  { n: 'Zakaz wjazdu', kol: 0xc5221f },
};

// ---------------- stan ----------------
let D = null;               // dane planu
let O = null;               // początek układu (lat, lng) i cos
let BB = null;              // bbox terenu {s,w,n,e}
let H = null;               // funkcja wysokości h(lat,lng) w m n.p.m.
let H0 = 0;                 // wysokość odniesienia
let PRZ = 1.5;              // przewyższenie
let tryb = '3d';
let satCanvas = null, texCanvas = null, tex = null, kafZ = 0, kafX0 = 0, kafY0 = 0, kafS = 1;
const embedded = window.parent !== window || !!window.opener;
const rodzic = window.parent !== window ? window.parent : window.opener;

// ---------------- scena ----------------
const scena = new THREE.Scene();
scena.background = new THREE.Color(0xb9d3ea);
scena.fog = new THREE.Fog(0xb9d3ea, 400, 1600);
const kamera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('scena').appendChild(renderer.domElement);
const etykiety = new CSS2DRenderer();
etykiety.domElement.style.cssText = 'position:absolute;inset:0;pointer-events:none';
$('scena').appendChild(etykiety.domElement);

scena.add(new THREE.HemisphereLight(0xdfefff, 0x5d6b45, 1.6));
const slonce = new THREE.DirectionalLight(0xfff2dc, 2.4);
slonce.castShadow = true;
slonce.shadow.mapSize.set(2048, 2048);
Object.assign(slonce.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 600 });
slonce.shadow.bias = -0.0004;
slonce.shadow.normalBias = 0.05;
scena.add(slonce, slonce.target);

const sterowanie = new OrbitControls(kamera, renderer.domElement);
sterowanie.enableDamping = true;
sterowanie.maxPolarAngle = Math.PI * 0.47;
sterowanie.minDistance = 4;
sterowanie.maxDistance = 1400;
sterowanie.screenSpacePanning = false;

const grupaTeren = new THREE.Group(), grupaObiekty = new THREE.Group(), grupaEtykiety = new THREE.Group(), grupaDrzewa = new THREE.Group();
scena.add(grupaTeren, grupaObiekty, grupaEtykiety, grupaDrzewa);
let terenMesh = null, spodMesh = null;
const loader = new GLTFLoader();
const modele = {};

function rozmiar() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); etykiety.setSize(w, h);
  kamera.aspect = w / h; kamera.updateProjectionMatrix();
}
addEventListener('resize', rozmiar); rozmiar();

// ---------------- geometria ----------------
function xz(lat, lng) { return { x: (lng - O.lng) * KM * O.co, z: -(lat - O.lat) * KM }; }
function ll(x, z) { return { lat: O.lat - z / KM, lng: O.lng + x / (KM * O.co) }; }
function wys(lat, lng) { return (H(lat, lng) - H0) * PRZ; }
function wysXZ(x, z) { const p = ll(x, z); return wys(p.lat, p.lng); }

// Kształt namiotu w układzie lokalnym [px, py] (jak w edytorze mapy: px – oś długa, py – przód).
function sloc(sh, w, h, e) {
  const p = []; let i, a;
  if (sh === 'stadium') {
    const Lo = Math.max(w, h), So = Math.min(w, h), r2 = So / 2 + e, L2 = (Lo - So) / 2;
    for (i = 0; i <= 32; i++) { a = -Math.PI / 2 + Math.PI * i / 32; p.push([L2 + r2 * Math.cos(a), r2 * Math.sin(a)]); }
    for (i = 0; i <= 32; i++) { a = Math.PI / 2 + Math.PI * i / 32; p.push([-L2 + r2 * Math.cos(a), r2 * Math.sin(a)]); }
    return p;
  }
  if (sh === 'circle' || sh === 'ellipse') {
    const A = (sh === 'circle' ? w : h) / 2 + e, B = w / 2 + e;
    for (i = 0; i < 64; i++) { a = 2 * Math.PI * i / 64; p.push([A * Math.cos(a), B * Math.sin(a)]); }
  } else if (sh === 'rect' || sh === 'square') {
    const X = (sh === 'square' ? w : h) / 2 + e, Y = w / 2 + e;
    p.push([-X, -Y], [X, -Y], [X, Y], [-X, Y]);
  } else {
    const k = sh === 'hex' ? 6 : sh === 'oct' ? 8 : 3, f = sh === 'hex' ? 1.155 : sh === 'oct' ? 1.082 : 2;
    const R = (sh === 'tri' ? w / Math.sqrt(3) : w / 2) + e * f;
    for (i = 0; i < k; i++) { a = Math.PI / 2 + 2 * Math.PI * i / k; p.push([R * Math.cos(a), R * Math.sin(a)]); }
  }
  return p;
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
function wymiaryNamiotu(t) {
  const s = t.shape, w = +t.w || 3, h = +t.h || w;
  if (s === 'stadium') return [Math.max(w, h), Math.min(w, h)];
  if (s === 'rect' || s === 'ellipse') return [h, w];
  return [w, w];
}
function pole(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }

// ---------------- dane ----------------
function normalizuj(d) {
  d = d || {};
  const out = { camps: [], tents: [], ents: [], pths: [], teren: { areas: [], pois: [] }, own: d.own || '', widok: d.widok || null };
  (d.camps || []).forEach((c, i) => out.camps.push({ id: c.id, name: c.name || ('Obóz ' + (i + 1)), granice: c.granice || { pts: [], closed: false }, kol: c.kol || KOLORY[i % KOLORY.length] }));
  out.tents = (d.tents || []).filter((t) => isFinite(t.lat) && isFinite(t.lng));
  out.ents = (d.ents || []).filter((e) => isFinite(e.lat));
  out.pths = (d.pths || []).filter((p) => p.pts && p.pts.length > 1);
  if (d.teren) out.teren = { areas: d.teren.areas || [], pois: d.teren.pois || [] };
  out.drzewa = (d.drzewa || []).filter((t) => Array.isArray(t) && isFinite(t[0]) && isFinite(t[1]));
  return out;
}
function wszystkiePunkty(d) {
  const P = [];
  d.camps.forEach((c) => (c.granice.pts || []).forEach((p) => P.push(p)));
  d.tents.forEach((t) => P.push([t.lat, t.lng]));
  d.ents.forEach((e) => P.push([e.lat, e.lng]));
  d.pths.forEach((p) => p.pts.forEach((q) => P.push(q)));
  d.teren.areas.forEach((a) => a.pts.forEach((q) => P.push(q)));
  d.teren.pois.forEach((o) => P.push([o.lat, o.lng]));
  return P;
}

// ---------------- teren: wysokości ----------------
async function wczytajWysokosci() {
  try {
    const dem = await (await fetch('teren-dem.json')).json();
    const [s, w, n, e] = dem.bbox;
    if (BB.s >= s && BB.n <= n && BB.w >= w && BB.e <= e) {
      const N = dem.n, A = dem.h;
      return (lat, lng) => {
        const r = Math.min(N - 1.001, Math.max(0, (n - lat) / (n - s) * (N - 1)));
        const c = Math.min(N - 1.001, Math.max(0, (lng - w) / (e - w) * (N - 1)));
        const r0 = Math.floor(r), c0 = Math.floor(c), fr = r - r0, fc = c - c0;
        const g = (i, j) => A[i * N + j];
        return g(r0, c0) * (1 - fr) * (1 - fc) + g(r0, c0 + 1) * (1 - fr) * fc + g(r0 + 1, c0) * fr * (1 - fc) + g(r0 + 1, c0 + 1) * fr * fc;
      };
    }
  } catch (e) { /* brak pliku – kafelki */ }
  try { return await wysokosciTerrarium(); } catch (e) { console.warn('Brak danych wysokości', e); return () => 0; }
}
async function wysokosciTerrarium() {
  const z = 15, n = 2 ** z;
  const tx = (lng) => (lng + 180) / 360 * n, ty = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
  const x0 = Math.floor(tx(BB.w)), x1 = Math.floor(tx(BB.e)), y0 = Math.floor(ty(BB.n)), y1 = Math.floor(ty(BB.s));
  const W = (x1 - x0 + 1) * 256, Hh = (y1 - y0 + 1) * 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = Hh; const cx = cv.getContext('2d', { willReadFrequently: true });
  const zad = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) zad.push(obraz(TERRARIUM.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((im) => cx.drawImage(im, (x - x0) * 256, (y - y0) * 256)));
  await Promise.all(zad);
  const d = cx.getImageData(0, 0, W, Hh).data;
  const v = (i, j) => { i = Math.max(0, Math.min(Hh - 1, i)); j = Math.max(0, Math.min(W - 1, j)); const k = (i * W + j) * 4; return d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; };
  return (lat, lng) => {
    const px = (tx(lng) - x0) * 256 - 0.5, py = (ty(lat) - y0) * 256 - 0.5, j = Math.floor(px), i = Math.floor(py), fx = px - j, fy = py - i;
    return v(i, j) * (1 - fx) * (1 - fy) + v(i, j + 1) * fx * (1 - fy) + v(i + 1, j) * (1 - fx) * fy + v(i + 1, j + 1) * fx * fy;
  };
}
function obraz(url) {
  return new Promise((ok, zle) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = zle; im.src = url; });
}

// ---------------- teren: zdjęcie ----------------
function merc(lat, lng, z) { const n = 2 ** z; return [(lng + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n]; }
async function wczytajZdjecie() {
  const maks = Math.min(8192, renderer.capabilities.maxTextureSize);
  const docel = Math.min(4096, maks);
  let z = 19;
  for (; z > 12; z--) {
    const a = merc(BB.n, BB.w, z), b = merc(BB.s, BB.e, z);
    if ((b[0] - a[0]) * 256 <= docel * 1.25 && (b[1] - a[1]) * 256 <= docel * 1.25) break;
  }
  const a = merc(BB.n, BB.w, z), b = merc(BB.s, BB.e, z);
  const x0 = Math.floor(a[0]), y0 = Math.floor(a[1]), x1 = Math.floor(b[0]), y1 = Math.floor(b[1]);
  const pw = (b[0] - a[0]) * 256, ph = (b[1] - a[1]) * 256, s = Math.min(1, docel / Math.max(pw, ph));
  satCanvas = document.createElement('canvas');
  satCanvas.width = Math.round(pw * s); satCanvas.height = Math.round(ph * s);
  const cx = satCanvas.getContext('2d');
  cx.fillStyle = '#56603f'; cx.fillRect(0, 0, satCanvas.width, satCanvas.height);
  kafZ = z; kafX0 = a[0]; kafY0 = a[1]; kafS = s;
  const lista = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) lista.push([x, y]);
  let gotowe = 0;
  const jeden = async ([x, y]) => {
    try {
      const im = await obraz(SAT.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      cx.drawImage(im, ((x - a[0]) * 256) * s, ((y - a[1]) * 256) * s, 256 * s + 0.5, 256 * s + 0.5);
    } catch (e) { /* kafelek niedostępny */ }
    gotowe++; $('ldt').textContent = `Pobieram zdjęcie terenu: ${gotowe} z ${lista.length}`;
  };
  const kolejka = lista.slice();
  await Promise.all(Array.from({ length: 8 }, async () => { while (kolejka.length) await jeden(kolejka.shift()); }));
}
function doPx(lat, lng) { const m = merc(lat, lng, kafZ); return [(m[0] - kafX0) * 256 * kafS, (m[1] - kafY0) * 256 * kafS]; }
function mNaPx() { return 1 / (156543.03392 * Math.cos(O.lat * Math.PI / 180) / 2 ** kafZ / kafS); }

// Rysunek planu na zdjęciu (leży dokładnie na rzeźbie terenu).
function rysujPlan() {
  if (!texCanvas) { texCanvas = document.createElement('canvas'); texCanvas.width = satCanvas.width; texCanvas.height = satCanvas.height; }
  const c = texCanvas.getContext('2d'), k = mNaPx();
  c.setLineDash([]); c.globalAlpha = 1; c.drawImage(satCanvas, 0, 0);
  const sciezka = (pts, zamk) => { c.beginPath(); pts.forEach((p, i) => { const q = doPx(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); if (zamk) c.closePath(); };
  c.lineJoin = 'round'; c.lineCap = 'round';
  D.teren.areas.forEach((a) => {
    if (a.pts.length < 2) return;
    if (a.kind === 'gt') { sciezka(a.pts, true); c.strokeStyle = '#ff6d00'; c.lineWidth = Math.max(2, 0.8 * k); c.setLineDash([4 * k, 3 * k]); c.stroke(); c.setLineDash([]); return; }
    const kol = a.kind === 'park' ? '#5f6368' : '#8e24aa';
    sciezka(a.pts, true); c.globalAlpha = 0.28; c.fillStyle = kol; c.fill(); c.globalAlpha = 0.9; c.strokeStyle = kol; c.lineWidth = Math.max(1.5, 0.35 * k); c.stroke(); c.globalAlpha = 1;
  });
  D.pths.forEach((p) => {
    sciezka(p.pts, false);
    c.strokeStyle = p.kind === 'road' ? '#bfa57a' : '#e3d3a8'; c.globalAlpha = p.kind === 'road' ? 0.55 : 0.75;
    c.lineWidth = Math.max(1.5, (+p.w || 1) * k); c.stroke(); c.globalAlpha = 1;
  });
  D.camps.forEach((o) => {
    const g = o.granice; if (!g.pts || g.pts.length < 2) return;
    sciezka(g.pts, g.closed);
    if (g.closed) { c.globalAlpha = o.id === D.own ? 0.2 : 0.12; c.fillStyle = o.kol; c.fill(); }
    c.globalAlpha = 1; c.strokeStyle = o.kol; c.lineWidth = Math.max(2, (o.id === D.own ? 0.6 : 0.4) * k); c.stroke();
  });
  if ($('opOdc').checked) {
    D.tents.forEach((t) => {
      const tt = TT[t.type] || TT.inne;
      const P = sloc(t.shape, +t.w || 3, +t.h || +t.w || 3, 0);
      sciezka(P.map((p) => tll(t, p)), true); c.globalAlpha = 0.35; c.fillStyle = '#2a2a2a'; c.fill(); c.globalAlpha = 1;
      if (t.guy) {
        const gd = t.gd > 0 ? t.gd : 1;
        sciezka(sloc(t.shape, +t.w || 3, +t.h || +t.w || 3, gd).map((p) => tll(t, p)), true);
        c.setLineDash([0.4 * k, 0.3 * k]); c.strokeStyle = tt.kol; c.lineWidth = Math.max(1, 0.12 * k); c.stroke(); c.setLineDash([]);
      }
      const B = przedsionek(t, 0);
      if (B) { sciezka(B.map((p) => tll(t, p)), true); c.globalAlpha = 0.25; c.fillStyle = tt.kol; c.fill(); c.globalAlpha = 1; }
    });
  }
  if (!tex) {
    tex = new THREE.CanvasTexture(texCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  } else tex.needsUpdate = true;
}

function zbudujTeren() {
  grupaTeren.clear();
  const sz = (BB.e - BB.w) * KM * O.co, dl = (BB.n - BB.s) * KM;
  const nx = Math.min(320, Math.ceil(sz / 2.5)), nz = Math.min(320, Math.ceil(dl / 2.5));
  const geo = new THREE.PlaneGeometry(sz, dl, nx, nz);
  geo.rotateX(-Math.PI / 2);
  const c = xz((BB.n + BB.s) / 2, (BB.w + BB.e) / 2);
  geo.translate(c.x, 0, c.z);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const p = ll(pos.getX(i), pos.getZ(i)), q = doPx(p.lat, p.lng);
    pos.setY(i, wys(p.lat, p.lng));
    uv.setXY(i, q[0] / texCanvas.width, 1 - q[1] / texCanvas.height);
  }
  geo.computeVertexNormals();
  terenMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
  terenMesh.receiveShadow = true;
  grupaTeren.add(terenMesh);
  let hmin = Infinity; for (let i = 0; i < pos.count; i++) hmin = Math.min(hmin, pos.getY(i));
  spodMesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5f6b48 }));
  spodMesh.position.set(c.x, hmin - 0.6, c.z);
  grupaTeren.add(spodMesh);
}

// ---------------- obiekty ----------------
async function model(m) {
  if (!modele[m]) modele[m] = loader.loadAsync('modele/' + m + '.glb').then((g) => { g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g.scene; });
  return modele[m];
}
function etykieta(tekst, klasa, kol) {
  const el = document.createElement('div');
  el.className = 'etk ' + (klasa || ''); el.textContent = tekst;
  if (kol) el.style.background = kol;
  return new CSS2DObject(el);
}
async function zbudujObiekty() {
  grupaObiekty.clear(); grupaEtykiety.clear();
  const zad = D.tents.map(async (t) => {
    const tt = TT[t.type] || TT.inne;
    const [L, W] = wymiaryNamiotu(t);
    const wz = await model(tt.m), inst = wz.clone(true);
    const wewn = new THREE.Group(); wewn.add(inst);
    const dlugaZ = tt.d > tt.w;               // oś długa modelu wzdłuż z
    const nomL = Math.max(tt.w, tt.d), nomW = Math.min(tt.w, tt.d);
    const sL = L / nomL, sW = W / nomW, sY = Math.min(1.3, Math.max(0.75, Math.sqrt(sL * sW)));
    if (dlugaZ) { wewn.rotation.y = Math.PI / 2; inst.scale.set(sW, sY, sL); } else inst.scale.set(sL, sY, sW);
    const g = new THREE.Group(); g.add(wewn);
    const p = xz(t.lat, t.lng);
    g.position.set(p.x, wysXZ(p.x, p.z), p.z);
    g.rotation.y = Math.PI - (t.rot || 0) * Math.PI / 180;     // wejście modelu (−z) w stronę przedsionka z planu (+py)
    g.userData = { rodzaj: 'namiot', t };
    grupaObiekty.add(g);
    if (t.name) { const e = etykieta(t.name, 'nm'); e.position.set(p.x, g.position.y + 3.8 * sY, p.z); e.userData.nm = 1; grupaEtykiety.add(e); }
  });
  D.ents.forEach((e) => { const o = D.camps.find((c) => c.id === e.c); grupaObiekty.add(brama(e, o ? o.kol : '#8d6e63')); });
  D.teren.pois.forEach((o) => grupaObiekty.add(punkt(o)));
  D.camps.forEach((o) => {
    const P = o.granice.pts || []; if (!P.length) return;
    let la = 0, ln = 0; P.forEach((q) => { la += q[0]; ln += q[1]; });
    const p = xz(la / P.length, ln / P.length), e = etykieta(o.name, 'oboz', o.kol);
    e.position.set(p.x, wysXZ(p.x, p.z) + 9, p.z); grupaEtykiety.add(e);
  });
  D.teren.areas.forEach((a) => {
    if (!a.name || a.pts.length < 3) return;
    let la = 0, ln = 0; a.pts.forEach((q) => { la += q[0]; ln += q[1]; });
    const p = xz(la / a.pts.length, ln / a.pts.length), e = etykieta(a.name, 'oboz', a.kind === 'park' ? '#5f6368' : '#8e24aa');
    e.position.set(p.x, wysXZ(p.x, p.z) + 7, p.z); grupaEtykiety.add(e);
  });
  zbudujDrzewa();
  await Promise.all(zad);
  grupaEtykiety.children.forEach((e) => { e.userData.off = e.position.y - wysXZ(e.position.x, e.position.z); });
  pokazPodpisy();
}
// Drzewa z planu (wykryte ze zdjęcia lub dodane ręcznie): pień + korona, wysokość szacowana z szerokości korony.
const drzGeo = { pien: new THREE.CylinderGeometry(0.14, 0.2, 1, 6).translate(0, 0.5, 0), igl: new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0), lis: new THREE.IcosahedronGeometry(1, 1) };
const drzMat = { pien: new THREE.MeshLambertMaterial({ color: 0x5b4330 }), igl: new THREE.MeshLambertMaterial({ color: 0x2c4a26 }), lis: new THREE.MeshLambertMaterial({ color: 0x5f7a35 }) };
function zbudujDrzewa() {
  grupaDrzewa.clear();
  const T = D.drzewa; if (!T.length) return;
  const ig = T.filter((t) => t[3]), li = T.filter((t) => !t[3]);
  const pnie = new THREE.InstancedMesh(drzGeo.pien, drzMat.pien, T.length);
  const ki = new THREE.InstancedMesh(drzGeo.igl, drzMat.igl, Math.max(1, ig.length)), kl = new THREE.InstancedMesh(drzGeo.lis, drzMat.lis, Math.max(1, li.length));
  ki.count = ig.length; kl.count = li.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  let a = 0, b = 0;
  T.forEach((t, i) => {
    const p = xz(t[0], t[1]), y = wysXZ(p.x, p.z), r = Math.max(0.8, +t[2] || 2);
    const los = Math.abs(Math.sin(i * 12.9898 + t[0] * 78.233) * 43758.5453) % 1;      // stała „losowość” na drzewo
    const h = Math.min(20, Math.max(5, r * (t[3] ? 4.2 : 3.2) * (0.85 + 0.3 * los)));
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), los * 6.28);
    if (t[3]) {
      m.compose(v.set(p.x, y, p.z), q, sc.set(1, h * 0.35, 1)); pnie.setMatrixAt(i, m);
      m.compose(v.set(p.x, y + h * 0.22, p.z), q, sc.set(r, h * 0.78, r)); ki.setMatrixAt(a++, m);
    } else {
      m.compose(v.set(p.x, y, p.z), q, sc.set(1.3, h * 0.55, 1.3)); pnie.setMatrixAt(i, m);
      m.compose(v.set(p.x, y + h * 0.62, p.z), q, sc.set(r, h * 0.42, r)); kl.setMatrixAt(b++, m);
    }
  });
  [pnie, ki, kl].forEach((o) => { o.castShadow = true; o.receiveShadow = true; o.instanceMatrix.needsUpdate = true; grupaDrzewa.add(o); });
  grupaDrzewa.visible = $('opDrz').checked;
}
$('opDrz').onchange = () => { grupaDrzewa.visible = $('opDrz').checked; };

// Brama obozu: dwa słupy, belka i proporce w kolorze obozu. Przejście w poprzek kierunku „ang”.
function brama(e, kol) {
  const g = new THREE.Group(), p = xz(e.lat, e.lng), drewno = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
  const flaga = new THREE.MeshLambertMaterial({ color: kol, side: THREE.DoubleSide });
  for (const s of [-1.6, 1.6]) {
    const slup = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.4, 10), drewno); slup.position.set(s, 1.7, 0);
    const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.3), flaga); pr.position.set(s, 2.45, 0.16);
    g.add(slup, pr);
  }
  const belka = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.22, 0.22), drewno); belka.position.y = 3.2; g.add(belka);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.set(p.x, wysXZ(p.x, p.z), p.z);
  g.rotation.y = Math.PI - (e.ang || 0) * Math.PI / 180;
  if (e.name) { const l = etykieta(e.name, 'nm'); l.position.y = 3.8; l.userData.nm = 1; g.add(l); }
  g.userData = { rodzaj: 'brama', e };
  return g;
}
function punkt(o) {
  const d = POI[o.kind] || POI.dng, g = new THREE.Group(), p = xz(o.lat, o.lng);
  g.position.set(p.x, wysXZ(p.x, p.z), p.z);
  g.rotation.y = -(o.rot || 0) * Math.PI / 180;
  const mat = (k) => new THREE.MeshLambertMaterial({ color: k });
  if (d.w) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.d), mat(d.kol)); b.position.y = d.h / 2; b.castShadow = true; g.add(b);
  } else {
    const slup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2), mat(0x777777)); slup.position.y = 1.1; slup.castShadow = true; g.add(slup);
    const tarcza = o.kind === 'dng' ? new THREE.CircleGeometry(0.45, 3) : new THREE.CircleGeometry(0.4, 32);
    const t1 = new THREE.Mesh(tarcza, new THREE.MeshLambertMaterial({ color: d.kol, side: THREE.DoubleSide }));
    t1.position.y = 2.3; if (o.kind === 'dng') t1.rotation.z = Math.PI / 2; t1.castShadow = true; g.add(t1);
  }
  const e = etykieta(d.n + (o.desc ? ': ' + o.desc : ''), 'nm'); e.position.y = 3; e.userData.nm = 1; g.add(e);
  g.userData = { rodzaj: 'punkt', o };
  return g;
}
let PODPISY = true, male = [];
const tmpV = new THREE.Vector3();
function pokazPodpisy() {
  PODPISY = $('opNazwy').checked; male = [];
  scena.traverse((o) => { if (o.isCSS2DObject) { o.visible = PODPISY; if (o.userData.nm) male.push(o); } });
}

// ---------------- lista obozów i informacje ----------------
function lista() {
  const L = $('lista'); L.textContent = '';
  const pozycje = D.camps.map((o) => ({ id: o.id, name: o.name, kol: o.kol, pts: o.granice.pts || [], n: D.tents.filter((t) => t.c === o.id).length }));
  const tn = D.tents.filter((t) => t.c === '_teren').length;
  if (tn) pozycje.push({ id: '_teren', name: 'Na terenie (poza obozami)', kol: '#98a2b3', pts: D.tents.filter((t) => t.c === '_teren').map((t) => [t.lat, t.lng]), n: tn });
  pozycje.forEach((o) => {
    const b = document.createElement('button'), i = document.createElement('i'), s = document.createElement('span'), m = document.createElement('small');
    i.style.background = o.kol; s.textContent = o.name; m.textContent = o.n ? o.n + ' nam.' : '';
    b.append(i, s, m);
    b.onclick = () => { if (o.pts.length) pokaz(o.pts); };
    if (!o.pts.length) b.disabled = true;
    L.appendChild(b);
  });
  if (!pozycje.length) L.textContent = 'Brak obozów w planie.';
}
function pokaz(pts, odl) {
  let s = 90, n = -90, w = 180, e = -180;
  pts.forEach((q) => { s = Math.min(s, q[0]); n = Math.max(n, q[0]); w = Math.min(w, q[1]); e = Math.max(e, q[1]); });
  const c = xz((s + n) / 2, (w + e) / 2), r = Math.max(15, (n - s) * KM, (e - w) * KM * O.co);
  const cel = new THREE.Vector3(c.x, wysXZ(c.x, c.z), c.z);
  const d = odl || r * 1.6;
  lot(cel, tryb === '2d' ? new THREE.Vector3(cel.x, cel.y + d * 1.4, cel.z + 0.01) : new THREE.Vector3(cel.x + d * 0.55, cel.y + d * 0.7, cel.z + d * 0.75));
}
let lotA = null;
function lot(cel, poz) { lotA = { t0: performance.now(), c0: sterowanie.target.clone(), p0: kamera.position.clone(), cel, poz }; }
function info(t) {
  if (!t) { $('info').style.display = 'none'; return; }
  const tt = TT[t.type] || TT.inne, [L, W] = wymiaryNamiotu(t), oboz = D.camps.find((o) => o.id === t.c);
  $('infoT').textContent = t.name || tt.n;
  const D2 = $('infoD'); D2.textContent = '';
  const wiersz = (a, b) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; D2.append(dt, dd); };
  wiersz('Rodzaj', tt.n);
  wiersz('Wymiary', t.shape === 'circle' ? '⌀ ' + fmt(L) + ' m' : fmt(L) + ' × ' + fmt(W) + ' m');
  wiersz('Powierzchnia', fmt(pole(sloc(t.shape, +t.w || 3, +t.h || +t.w || 3, 0))) + ' m²');
  if (t.guy) wiersz('Odciągi', (t.gd > 0 ? t.gd : 1) + ' m');
  if (t.pa > 0 && t.pb > 0) wiersz('Przedsionek', fmt(t.pa) + ' × ' + fmt(t.pb) + ' m');
  wiersz('Obóz', oboz ? oboz.name : 'teren');
  const p = xz(t.lat, t.lng);
  wiersz('Wysokość terenu', Math.round(H(t.lat, t.lng)) + ' m n.p.m.');
  $('infoSp').onclick = () => spacerStart(p.x, p.z + 6, 0);
  $('infoEd').onclick = () => { naPlan(); window.PLAN.edytuj(t.id); };
  $('info').style.display = 'block';
}
const fmt = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

// ---------------- tryby widoku ----------------
function ustawTryb(t) {
  if (tryb === 'sp' && t !== 'sp') spacerStop();
  tryb = t;
  zaznacz({ '2d': 'v2d', '3d': 'v3d', sp: 'vsp' }[t]);
  if (t === '2d') {
    sterowanie.enableRotate = false; sterowanie.maxPolarAngle = 0.0001; sterowanie.minPolarAngle = 0;
    const c = sterowanie.target, d = kamera.position.distanceTo(c);
    lot(c.clone(), new THREE.Vector3(c.x, c.y + d, c.z + 0.01));
  } else if (t === '3d') {
    sterowanie.enableRotate = true; sterowanie.maxPolarAngle = Math.PI * 0.47; sterowanie.minPolarAngle = 0;
    const c = sterowanie.target, d = Math.max(30, kamera.position.distanceTo(c));
    lot(c.clone(), new THREE.Vector3(c.x + d * 0.45, c.y + d * 0.6, c.z + d * 0.65));
  } else {
    const c = sterowanie.target;
    spacerStart(c.x, c.z, Math.atan2(kamera.position.x - c.x, kamera.position.z - c.z));
  }
}
function zaznacz(id) { ['vpl', 'v2d', 'v3d', 'vsp'].forEach((k) => $(k).classList.toggle('on', k === id)); }
$('v2d').onclick = () => przelacz('2d');
$('v3d').onclick = () => przelacz('3d');
$('vsp').onclick = () => przelacz('sp');

// Spacer: pierwsza osoba, wysokość oczu 1,7 m nad terenem.
const SP = { on: false, x: 0, z: 0, yaw: 0, pitch: 0, klaw: new Set(), pad: new Set(), drag: null };
function spacerStart(x, z, yaw) {
  tryb = 'sp'; zaznacz('vsp');
  Object.assign(SP, { on: true, x, z, yaw: yaw || 0, pitch: -0.05 });
  sterowanie.enabled = false; lotA = null;
  document.body.classList.add('spacer');
  $('spacerHUD').style.display = 'flex';
  $('pad').style.display = matchMedia('(pointer:coarse)').matches ? 'grid' : 'none';
  kamera.near = 0.05; kamera.updateProjectionMatrix();
  info(null);
}
function spacerStop() {
  SP.on = false; sterowanie.enabled = true;
  document.body.classList.remove('spacer');
  $('spacerHUD').style.display = 'none'; $('pad').style.display = 'none';
  kamera.near = 0.1; kamera.updateProjectionMatrix();
  const y = wysXZ(SP.x, SP.z);
  sterowanie.target.set(SP.x, y, SP.z);
  kamera.position.set(SP.x + 25, y + 30, SP.z + 35);
  tryb = '3d'; zaznacz('v3d');
  sterowanie.enableRotate = true; sterowanie.maxPolarAngle = Math.PI * 0.47;
}
$('spX').onclick = () => spacerStop();
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && SP.on) { spacerStop(); return; }
  if (SP.on) { SP.klaw.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); }
});
addEventListener('keyup', (e) => SP.klaw.delete(e.code));
addEventListener('blur', () => SP.klaw.clear());
document.querySelectorAll('#pad button').forEach((b) => {
  const k = b.dataset.k;
  b.onpointerdown = (e) => { e.preventDefault(); SP.pad.add(k); };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => SP.pad.delete(k);
});
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (SP.on) { SP.drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); return; }
  klik0 = { x: e.clientX, y: e.clientY, t: performance.now() };
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!SP.on || !SP.drag) return;
  SP.yaw -= (e.clientX - SP.drag.x) * 0.004; SP.pitch = Math.max(-1.3, Math.min(1.3, SP.pitch - (e.clientY - SP.drag.y) * 0.004));
  SP.drag = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (SP.on) { SP.drag = null; return; }
  if (klik0 && Math.hypot(e.clientX - klik0.x, e.clientY - klik0.y) < 5 && performance.now() - klik0.t < 400) wybierz(e);
});
renderer.domElement.addEventListener('dblclick', (e) => {
  if (SP.on || !terenMesh) return;
  const hit = promien(e, [terenMesh]);
  if (hit) spacerStart(hit.point.x, hit.point.z, Math.atan2(kamera.position.x - hit.point.x, kamera.position.z - hit.point.z));
});
let klik0 = null;
const rc = new THREE.Raycaster();
function promien(e, obj) {
  const r = renderer.domElement.getBoundingClientRect();
  rc.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), kamera);
  return rc.intersectObjects(obj, true)[0] || null;
}
function wybierz(e) {
  const hit = promien(e, grupaObiekty.children);
  let o = hit && hit.object;
  while (o && !o.userData.rodzaj) o = o.parent;
  info(o && o.userData.rodzaj === 'namiot' ? o.userData.t : null);
}
$('infoX').onclick = () => info(null);

// ---------------- opcje ----------------
$('przew').oninput = function () {
  PRZ = +this.value; $('przv').textContent = String(PRZ).replace('.', ',');
  if (!D) return;
  zbudujTeren(); przesunObiekty(); zbudujDrzewa();
};
function przesunObiekty() {
  grupaObiekty.children.forEach((g) => { g.position.y = wysXZ(g.position.x, g.position.z); });
  grupaEtykiety.children.forEach((e) => { e.position.y = wysXZ(e.position.x, e.position.z) + e.userData.off; });
  sterowanie.target.y = wysXZ(sterowanie.target.x, sterowanie.target.z);
}
$('opNazwy').onchange = pokazPodpisy;
$('opOdc').onchange = () => { if (D) rysujPlan(); };

// ---------------- pętla ----------------
const zegar = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.1, zegar.getDelta());
  if (document.body.classList.contains('plan')) return;
  if (lotA) {
    const k = Math.min(1, (performance.now() - lotA.t0) / 900), e = 1 - (1 - k) ** 3;
    sterowanie.target.lerpVectors(lotA.c0, lotA.cel, e); kamera.position.lerpVectors(lotA.p0, lotA.poz, e);
    if (k >= 1) lotA = null;
  }
  if (SP.on) {
    const K = SP.klaw, P = SP.pad, bieg = K.has('ShiftLeft') || K.has('ShiftRight') ? 4.5 : 1.6;
    let f = 0, s = 0;
    if (K.has('KeyW') || K.has('ArrowUp') || P.has('f')) f += 1;
    if (K.has('KeyS') || K.has('ArrowDown') || P.has('b')) f -= 1;
    if (K.has('KeyA') || P.has('l')) s -= 1;
    if (K.has('KeyD') || P.has('r')) s += 1;
    if (K.has('ArrowLeft')) SP.yaw += 1.8 * dt;
    if (K.has('ArrowRight')) SP.yaw -= 1.8 * dt;
    const fx = -Math.sin(SP.yaw), fz = -Math.cos(SP.yaw);
    SP.x += (fx * f - fz * s) * bieg * dt; SP.z += (fz * f + fx * s) * bieg * dt;
    const y = wysXZ(SP.x, SP.z) + 1.7;
    kamera.position.set(SP.x, y, SP.z);
    kamera.rotation.set(SP.pitch, SP.yaw, 0, 'YXZ');
    slonce.target.position.set(SP.x, y, SP.z);
  } else {
    sterowanie.update();
    slonce.target.position.copy(sterowanie.target);
  }
  slonce.position.copy(slonce.target.position).add(new THREE.Vector3(-120, 220, 90));
  if (PODPISY) for (const e of male) e.visible = kamera.position.distanceToSquared(e.getWorldPosition(tmpV)) < 110 * 110;
  renderer.render(scena, kamera);
  etykiety.render(scena, kamera);
});

// ---------------- start ----------------
// Wczytanie planu do sceny. Gdy nowy plan mieści się w już pobranym terenie, teren zostaje (bez ponownego pobierania).
async function zaladuj(dane, opc) {
  opc = opc || {};
  $('ladowanie').style.display = 'flex'; $('ldt').textContent = 'Przygotowuję teren…'; $('ladowanie').querySelector('.sp').style.display = '';
  info(null); if (SP.on) spacerStop();
  D = normalizuj(dane);
  const P = wszystkiePunkty(D);
  if (opc.obszar) { const o = opc.obszar, r = Math.min(150, o.szer / 2 || 60), dla = r / KM, dln = r / (KM * Math.cos(o.lat * Math.PI / 180)); P.push([o.lat - dla, o.lng - dln], [o.lat + dla, o.lng + dln]); }
  if (!P.length) { $('ldt').textContent = 'W planie nie ma jeszcze żadnych obiektów. Narysuj granice obozu albo postaw namiot i otwórz widok 3D ponownie.'; $('ladowanie').querySelector('.sp').style.display = 'none'; return false; }
  let s = 90, n = -90, w = 180, e = -180;
  P.forEach((q) => { s = Math.min(s, q[0]); n = Math.max(n, q[0]); w = Math.min(w, q[1]); e = Math.max(e, q[1]); });
  const lat0 = (s + n) / 2, co = Math.cos(lat0 * Math.PI / 180), z = 25 / KM, zl = 25 / (KM * co);
  const mieści = BB && H && satCanvas && s - z >= BB.s && n + z <= BB.n && w - zl >= BB.w && e + zl <= BB.e;
  if (!mieści) {
    const dLat = MARGINES / KM, dLng = MARGINES / (KM * co);
    O = { lat: lat0, lng: (w + e) / 2, co };
    BB = { s: s - dLat, n: n + dLat, w: w - dLng, e: e + dLng };
    satCanvas = texCanvas = null; if (tex) { tex.dispose(); tex = null; }
    const [h] = await Promise.all([wczytajWysokosci(), wczytajZdjecie()]);
    H = h;
    const own = D.camps.find((o) => o.id === D.own && o.granice.pts.length) || D.camps.find((o) => o.granice.pts.length);
    const c0 = own ? own.granice.pts[0] : [O.lat, O.lng];
    H0 = H(c0[0], c0[1]);
  }
  $('ldt').textContent = 'Stawiam namioty…';
  rysujPlan(); if (!mieści) zbudujTeren(); lista();
  await zbudujObiekty();
  $('ladowanie').style.display = 'none';
  if (opc.obszar) {
    const c = xz(opc.obszar.lat, opc.obszar.lng), d = Math.max(25, Math.min(400, opc.obszar.szer * 0.75));
    const cel = new THREE.Vector3(c.x, wysXZ(c.x, c.z), c.z);
    if (!mieści) { sterowanie.target.copy(cel); kamera.position.set(cel.x, cel.y + 300, cel.z + 300); }
    lot(cel, new THREE.Vector3(cel.x + d * 0.45, cel.y + d * 0.6, cel.z + d * 0.65));
    return true;
  }
  sterowanie.target.set(0, 0, 0); kamera.position.set(0, 400, 500);
  const own = D.camps.find((o) => o.id === D.own && o.granice.pts.length);
  if (own) pokaz(own.granice.pts); else pokaz(P, Math.max(120, (n - s) * KM * 1.1));
  return true;
}

// ---------------- samodzielny planer: przełączanie plan ↔ 3D ----------------
function naPlan() {
  if (SP.on) spacerStop();
  info(null);
  document.body.classList.add('plan'); zaznacz('vpl'); wysokoscPaska();
  window.PLAN.odswiez();
}
async function przelacz(t) {
  if (!embedded && document.body.classList.contains('plan')) {
    const st = window.PLAN.stan(), ob = window.PLAN.widok();
    document.body.classList.remove('plan');
    const ok = await zaladuj(st, { obszar: ob }).catch((err) => { $('ldt').textContent = 'Nie udało się wczytać widoku 3D: ' + err.message; return false; });
    if (!ok) { setTimeout(naPlan, 2500); return; }
    if (t === 'sp') { const c = xz(ob.lat, ob.lng); spacerStart(c.x, c.z + 12, 0); return; }
    if (t === '3d') { zaznacz('v3d'); tryb = '3d'; sterowanie.enableRotate = true; sterowanie.maxPolarAngle = Math.PI * 0.47; return; }
  }
  ustawTryb(t);
}
function wysokoscPaska() { document.documentElement.style.setProperty('--th', $('top').offsetHeight + 'px'); }
addEventListener('resize', wysokoscPaska);
function pokazNamiot3D(t) {
  przelacz('3d').then(() => {
    const p = xz(t.lat, t.lng), cel = new THREE.Vector3(p.x, wysXZ(p.x, p.z), p.z), d = Math.max(14, Math.max(+t.w || 3, +t.h || 3) * 2.2);
    lot(cel, new THREE.Vector3(cel.x + d * 0.45, cel.y + d * 0.55, cel.z + d * 0.7));
    const tt = D.tents.find((x) => x.id === t.id); if (tt) info(tt);
  });
}

if (embedded) {
  $('wroc').hidden = false;
  $('wroc').onclick = () => rodzic.postMessage({ typ: 'w3d-zamknij' }, '*');
  addEventListener('message', (e) => {
    if (e.source !== rodzic || !e.data || e.data.typ !== 'w3d-dane') return;
    zaladuj(e.data.dane).catch((err) => { $('ldt').textContent = 'Nie udało się wczytać widoku 3D: ' + err.message; });
  });
  rodzic.postMessage({ typ: 'w3d-gotowy' }, '*');
  setTimeout(() => { if (!D) $('ldt').textContent = 'Czekam na plan z edytora mapy…'; }, 4000);
} else {
  // Samodzielny planer: najpierw plan na mapie, widok 3D na żądanie.
  document.body.classList.add('plan', 'samodzielny'); zaznacz('vpl'); wysokoscPaska();
  $('ladowanie').style.display = 'none';
  $('vpl').onclick = naPlan;
  const demo = await fetch('demo.json').then((r) => r.json()).catch(() => null);
  window.PLAN.init(demo);
  window.PLAN.do3D = pokazNamiot3D;
  wysokoscPaska();
}
