import * as THREE from 'three';
import { MindARThree } from 'mind-ar/dist/mindar-image-three.prod.js';

const $ = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const LINES = [
  '細人，你看，這塊就是新丁粄。',
  '家裡添了男丁，就做粄去伯公或廟裡還願。',
  '再分給左鄰右舍，大家就知道：這家有喜事了！'
];
const state = { mode: 'home', ar: null, view: null, run: 0, blob: null, url: null, timers: [] };
const stats = { opened: 0, found: 0, first: null, lost: 0, frames: 0, fps: 0, tick: performance.now() };

function show(mode) { state.mode = mode; document.body.dataset.mode = mode; }
function clearTimers() { state.timers.forEach(clearTimeout); state.timers = []; }
const later = (fn, ms) => state.timers.push(setTimeout(fn, ms));
const loadImage = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const texture = async (src) => { const t = await new THREE.TextureLoader().loadAsync(src); t.colorSpace = THREE.SRGBColorSpace; return t; };

/* ---------- 3D 新丁粄：由花紋圖產生高度，壓出立體紋路 ---------- */
async function buildCake() {
  const N = 256, icon = await loadImage('assets/icon-turtle.webp');
  const c = Object.assign(document.createElement('canvas'), { width: N, height: N });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(icon, 0, 0, N, N);
  let a = Float32Array.from({ length: N * N }, (_, i) => 0);
  const d = g.getImageData(0, 0, N, N).data;
  for (let i = 0; i < N * N; i++) a[i] = d[i * 4 + 3] / 255;
  for (let pass = 0; pass < 2; pass++) { // 柔化邊緣，像壓出來的米糰
    const b = new Float32Array(N * N);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      let s = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) s += a[(y + v) * N + x + u];
      b[y * N + x] = s / 9;
    }
    a = b;
  }
  const relief = (x, y) => { // x,y in -1..1，圖案佔中央 72%
    const u = (x / 0.72 + 1) / 2 * (N - 1), v = (1 - y / 0.72) / 2 * (N - 1);
    if (u < 0 || v < 0 || u >= N - 1 || v >= N - 1) return 0;
    const i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * N + i;
    return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + N] * (1 - p) + a[k + N + 1] * p) * q;
  };
  const RINGS = 150, SEG = 300, R = 0.235, pos = [], col = [], idx = [];
  const base = new THREE.Color('#cf3a30'), deep = new THREE.Color('#8f1c1c'), tint = new THREE.Color();
  for (let r = 0; r <= RINGS; r++) for (let s = 0; s <= SEG; s++) {
    const t = r / RINGS, th = s / SEG * Math.PI * 2;
    const wobble = 1 + 0.018 * Math.sin(th * 3 + 0.6) + 0.012 * Math.sin(th * 5);
    const x = t * Math.cos(th), y = t * Math.sin(th), h = relief(x, y);
    const dome = 0.115 * Math.pow(1 - Math.pow(t, 4.2), 0.5);
    const scallop = t > 0.76 && t < 0.97 ? 0.006 * Math.abs(Math.sin(th * 14)) * Math.sin((t - 0.76) / 0.21 * Math.PI) : 0;
    pos.push(x * R * wobble, y * R * wobble * 0.95, dome - h * 0.013 + scallop);
    tint.copy(base).lerp(deep, h * 0.75); col.push(tint.r, tint.g, tint.b);
    if (r < RINGS && s < SEG) { const k = r * (SEG + 1) + s, m = k + SEG + 1; idx.push(k, m, k + 1, k + 1, m, m + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const cake = new THREE.Group();
  cake.add(new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, side: THREE.DoubleSide })));
  // 墊在下面的葉子
  const sh = new THREE.Shape(); sh.moveTo(-0.4, 0); sh.bezierCurveTo(-0.24, 0.27, 0.2, 0.29, 0.42, 0.02); sh.bezierCurveTo(0.2, -0.26, -0.22, -0.27, -0.4, 0);
  const lg = new THREE.ShapeGeometry(sh, 32);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#2f7d45', roughness: 0.65, side: THREE.DoubleSide });
  const leaf = new THREE.Mesh(lg, leafMat); leaf.rotation.z = 0.5; leaf.position.z = -0.006; leaf.scale.setScalar(0.87); cake.add(leaf);
  const vein = new THREE.LineBasicMaterial({ color: '#9ccf8c' }), vp = [[-0.39, 0], [0.4, 0.02]];
  for (let i = -3; i <= 3; i++) for (const s of [1, -1]) vp.push([i * 0.1, 0.01], [i * 0.1 + 0.09, s * (0.2 - Math.abs(i) * 0.035)]);
  const vl = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vp.map(([x, y]) => new THREE.Vector3(x, y, 0.003))), vein); leaf.add(vl);
  return cake;
}

async function buildContent() {
  const [cake, gm] = await Promise.all([buildCake(), texture('assets/grandma.webp')]);
  const root = new THREE.Group();
  const sg = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), x = sg.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 8, 64, 64, 64); gr.addColorStop(0, 'rgba(10,15,35,.55)'); gr.addColorStop(1, 'rgba(10,15,35,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.75), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sg), transparent: true, depthWrite: false }));
  shadow.position.z = 0.002;
  const granny = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.66).translate(0, 0.33, 0), new THREE.MeshBasicMaterial({ map: gm, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide }));
  granny.position.set(0.32, 0.1, 0.03); granny.rotation.x = 0.7;
  root.add(shadow, cake, granny);
  const clock = { t: 0, spin: 0, spinTo: 0 };
  return {
    root, cake,
    restart() { clock.t = 0; }, spin() { clock.spinTo += Math.PI * 2; },
    update(dt) {
      clock.t += dt; const t = clock.t;
      const pop = (d) => { const p = Math.min(1, Math.max(0, (t - d) / 0.7)); return p === 0 ? 0.001 : 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2); };
      clock.spin += (clock.spinTo - clock.spin) * Math.min(1, dt * 4);
      const s = Math.max(0.001, pop(0)); cake.scale.setScalar(s); shadow.scale.setScalar(s);
      cake.position.z = 0.09 + Math.sin(t * 1.7) * 0.014;
      cake.rotation.set(Math.sin(t * 1.1) * 0.05, Math.cos(t * 0.9) * 0.05, clock.spin);
      granny.scale.setScalar(Math.max(0.001, pop(0.35)));
    }
  };
}
function light(scene) {
  scene.add(new THREE.HemisphereLight('#fff6e6', '#6b5a58', 2.0));
  const k = new THREE.DirectionalLight('#fff1da', 2.6); k.position.set(-0.8, 1.1, 1.0); scene.add(k);
}

/* ---------- 相機：沿用 MindAR 追蹤，自行管理開鏡頭與錯誤 ---------- */
class CardAR extends MindARThree {
  async _startVideo() {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: window.isSecureContext ? 'Unsupported' : 'Insecure' });
    const low = Q.get('cam') === 'low';
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: low ? 640 : 1280 }, height: { ideal: low ? 480 : 720 } } });
    if (this.cancelled) { stream.getTracks().forEach((t) => t.stop()); throw Object.assign(new Error(), { name: 'Cancelled' }); }
    this.stream = stream;
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
    Object.assign(v.style, { position: 'absolute', zIndex: '-2' });
    this.container.appendChild(v); v.srcObject = stream;
    if (!v.videoWidth) await new Promise((ok) => v.addEventListener('loadedmetadata', ok, { once: true }));
    await v.play(); v.width = v.videoWidth; v.height = v.videoHeight;
  }
  dispose() {
    this.cancelled = true; this.renderer.setAnimationLoop(null);
    try { this.controller?.stopProcessVideo(); this.controller?.dispose?.(); } catch (e) { console.warn(e); }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.renderer.dispose(); this.renderer.forceContextLoss?.(); this.container.replaceChildren();
  }
}
const ERRORS = {
  NotAllowedError: '沒有取得相機權限。請到瀏覽器的網站設定允許相機，再試一次。',
  NotFoundError: '找不到相機。',
  NotReadableError: '相機正被其他程式使用，請關掉後再試一次。',
  Insecure: '這個網址不是 HTTPS，瀏覽器不會開放相機。',
  Unsupported: '這個瀏覽器不能開相機。請改用 Safari 或 Chrome 開啟。'
};

function teardown() {
  state.run++; clearTimers();
  state.ar?.dispose(); state.ar = null;
  if (state.view) { state.view.stop(); state.view = null; }
}
function meter(now) { stats.frames++; if (now - stats.tick > 1000) { stats.fps = Math.round(stats.frames * 1000 / (now - stats.tick)); stats.frames = 0; stats.tick = now; drawStats(); } }

async function openCamera() {
  teardown(); const run = state.run;
  show('loading'); Object.assign(stats, { opened: 0, found: 0, first: null, lost: 0 });
  const ar = state.ar = new CardAR({ container: $('#stage'), imageTargetSrc: 'assets/target.mind', maxTrack: 1, uiLoading: 'no', uiScanning: 'no', uiError: 'no', warmupTolerance: 3, missTolerance: 5, filterMinCF: 0.001, filterBeta: 10 });
  ar.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  try {
    light(ar.scene);
    const contentReady = buildContent(); contentReady.catch(() => {});
    const anchor = ar.addAnchor(0);
    anchor.onTargetFound = () => {
      if (state.run !== run || !state.content || state.mode === 'result') return;
      stats.found++; stats.first ??= (performance.now() - stats.opened) / 1000;
      state.content.restart(); clearTimers(); show('found'); speak(); drawStats();
    };
    anchor.onTargetLost = () => { if (state.run === run && state.mode === 'found') { stats.lost++; scanning(); drawStats(); } };
    state.content = await contentReady; state.content.root.scale.setScalar(0.8); anchor.group.add(state.content.root);
    if (state.run !== run) return;
    stats.opened = performance.now();
    await ar.start();
    if (state.run !== run) return;
    stats.opened = performance.now();
    if (!anchor.visible) scanning();
    let last = performance.now();
    ar.renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now; state.content.update(dt); ar.renderer.render(ar.scene, ar.camera); meter(now); });
  } catch (e) {
    if (state.run !== run) return;
    console.error(e?.name, e?.message || e); teardown(); show('home');
    $('#error').textContent = (ERRORS[e?.name] || '相機或辨識資料載入失敗，請重新整理再試。') + '也可以不開相機，直接看成品。';
  }
}
function scanning() {
  clearTimers(); show('scan'); $('#tip').textContent = '鏡頭對準整張花布圖';
  later(() => { if (state.mode === 'scan') $('#tip').textContent = '靠近一點，讓花布圖佔滿半個畫面，並避開反光'; }, 9000);
}

async function openPreview() {
  teardown(); const run = state.run; show('loading');
  Object.assign(stats, { opened: 0, found: 0, first: null, lost: 0 });
  const stage = $('#stage'); let renderer;
  try {
    const content = await buildContent(); if (state.run !== run) return;
    const scene = new THREE.Scene(); light(scene); scene.add(content.root); scene.rotation.x = -0.75;
    content.root.position.set(-0.1, -0.02, 0);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    const fit = () => { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.position.set(0, 0.12, Math.max(2.35, 1.72 / camera.aspect)); camera.lookAt(0, 0.1, 0); camera.updateProjectionMatrix(); };
    stage.appendChild(renderer.domElement); fit(); addEventListener('resize', fit);
    let last = performance.now();
    renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now; content.update(dt); renderer.render(scene, camera); meter(now); });
    state.content = content;
    state.view = { renderer, scene, camera, stop() { removeEventListener('resize', fit); renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss?.(); stage.replaceChildren(); } };
    show('found'); speak();
  } catch (e) { console.error(e); teardown(); show('home'); $('#error').textContent = '這台裝置無法顯示 3D 畫面。'; }
}

let line = 0;
function speak() { line = 0; $('#speech').textContent = LINES[0]; const next = () => { if (state.mode !== 'found') return; line++; if (line < LINES.length) { $('#speech').textContent = LINES[line]; later(next, 4200); } }; later(next, 3600); }

/* ---------- 拍照與祝福卡 ---------- */
function snapshot() {
  const src = state.ar || state.view, stage = $('#stage'), W = stage.clientWidth, H = stage.clientHeight, k = Math.min(2, 1600 / Math.max(W, H));
  const c = Object.assign(document.createElement('canvas'), { width: W * k, height: H * k }), g = c.getContext('2d');
  if (state.ar) {
    const v = src.video, r = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * r * k, h = v.videoHeight * r * k;
    g.drawImage(v, (W * k - w) / 2, (H * k - h) / 2, w, h);
  } else { g.fillStyle = '#1f4f86'; g.fillRect(0, 0, c.width, c.height); }
  src.renderer.render(src.scene, src.camera); // 同一個 tick 內讀取，不需 preserveDrawingBuffer
  g.drawImage(src.renderer.domElement, 0, 0, c.width, c.height);
  // 以紅粄為中心裁切
  const p = new THREE.Vector3(0.1, 0.1, 0.15); state.content.root.localToWorld(p); p.project(src.camera);
  return { c, fx: (p.x + 1) / 2, fy: (1 - p.y) / 2 };
}
async function makeCard({ c, fx, fy }) {
  await Promise.race([Promise.all([document.fonts.load('900 60px HakkaSerif', '新丁粄'), document.fonts.load('500 60px HakkaSerif', '新丁粄')]), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  const o = Object.assign(document.createElement('canvas'), { width: 1080, height: 1350 }), g = o.getContext('2d');
  g.fillStyle = '#f6ead0'; g.fillRect(0, 0, 1080, 1350);
  const X = 50, Y = 50, W = 980, H = 880, r = Math.max(W / c.width, H / c.height), sw = W / r, sh = H / r;
  const sx = Math.min(c.width - sw, Math.max(0, fx * c.width - sw / 2)), sy = Math.min(c.height - sh, Math.max(0, fy * c.height - sh / 2));
  g.drawImage(c, sx, sy, sw, sh, X, Y, W, H);
  g.textAlign = 'left'; g.fillStyle = '#b3263d'; g.font = '900 108px HakkaSerif, serif'; g.fillText('新丁粄', 50, 1062);
  g.fillStyle = '#14233f'; g.font = '500 44px HakkaSerif, serif';
  g.fillText('家裡添丁，做粄還願，', 50, 1150); g.fillText('分給左鄰右舍，一起歡喜。', 50, 1212);
  g.font = '500 30px HakkaSerif, serif'; g.fillText('美濃客家文物館　AR 示範版', 50, 1300);
  return new Promise((ok, no) => o.toBlob((b) => b ? ok(b) : no(new Error('toBlob')), 'image/jpeg', 0.92));
}
async function shoot() {
  if (state.mode !== 'found') return;
  try {
    const shot = snapshot(); show('result'); clearTimers(); $('#share-msg').textContent = '';
    $('#card').removeAttribute('src'); $('#share').disabled = $('#save').disabled = true;
    state.blob = await makeCard(shot);
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(state.blob); $('#card').src = state.url; $('#share').disabled = $('#save').disabled = false;
  } catch (e) { console.error(e); $('#share-msg').textContent = '照片沒有存成功，請再拍一次。'; }
}
function save() { const a = document.createElement('a'); a.href = state.url; a.download = '新丁粄祝福卡.jpg'; a.click(); $('#share-msg').textContent = '如果沒有下載，長按卡片也能儲存。'; }
async function share() {
  const file = new File([state.blob], 'xindingban.jpg', { type: 'image/jpeg' });
  if (!navigator.canShare?.({ files: [file] })) return save();
  try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') save(); }
}
function again() { if (state.ar) { const v = state.ar.anchors[0].visible; if (v) { show('found'); speak(); } else scanning(); } else { show('found'); speak(); } }

function drawStats() {
  const v = state.ar?.video;
  $('#stats').textContent = [v ? `相機 ${v.videoWidth}×${v.videoHeight}` : '相機 未開', `畫面 ${stats.fps} fps`, `首次辨識 ${stats.first == null ? '—' : stats.first.toFixed(1) + ' 秒'}`, `辨識 ${stats.found} 次，中斷 ${stats.lost} 次`].join('　');
}
$('#open').onclick = openCamera; $('#preview').onclick = $('#skip').onclick = openPreview;
$('#shoot').onclick = shoot; $('#share').onclick = share; $('#save').onclick = save; $('#again').onclick = again;
$('#home').onclick = () => { teardown(); $('#error').textContent = ''; show('home'); };
$('#data').onclick = () => { const s = $('#stats'); s.hidden = !s.hidden; $('#data').setAttribute('aria-expanded', !s.hidden); drawStats(); };
$('#stage').onclick = () => { if (state.mode === 'found') state.content?.spin(); };
// 手機轉向後，相機長寬會對調，重新啟動才能維持正確比例
let portrait = innerHeight > innerWidth;
addEventListener('resize', () => setTimeout(() => { const p = innerHeight > innerWidth; if (p !== portrait) { portrait = p; if (state.ar && ['scan', 'found', 'loading'].includes(state.mode)) openCamera(); } }, 300));
addEventListener('pagehide', teardown);
addEventListener('pageshow', (e) => { if (e.persisted) show('home'); });
window.__ar = { state, stats };
