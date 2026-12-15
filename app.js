// Виртуалдык кийип көрүү — MediaPipe Pose менен дене аныктоо жана кийимди денеге тартуу
(function () {
'use strict';
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// ---------- Товарлар (өзүңүздүкү менен алмаштырыңыз) ----------
const products = [
  { name: 'Классикалык футболка', price: '890 сом',   type: 'tee',     color: '#e4572e' },
  { name: 'Тилкелүү футболка',    price: '990 сом',   type: 'tee',     color: '#f4f4f4', stripes: '#1d3557' },
  { name: 'Жылуу свитер',         price: '1 990 сом', type: 'sweater', color: '#2e6f95' },
  { name: 'Жеңил куртка',         price: '3 490 сом', type: 'jacket',  color: '#3b4a3f' },
];
const palette = ['#e4572e', '#f4f4f4', '#1f1f1f', '#2e6f95', '#3b4a3f', '#d9a441', '#8e3b5f'];

let sel = 0, mode = null, facing = 'user', stream = null;
let pose = null, poseReady = false, posePromise = null, busy = false;
let smooth = null, lastRes = null, rafId = 0;
const video = document.createElement('video');
video.playsInline = true; video.muted = true; video.setAttribute('playsinline', '');

function status(t) { $('status').textContent = t; }
function loading(t) { $('load').textContent = t || ''; }
function hint(t) { $('hint').textContent = t || ''; }
function showOverlay(msg, isErr) {
  $('ov').classList.remove('hide');
  const p = $('ovText'); p.textContent = msg; p.className = isErr ? 'err' : '';
}

// ---------- Геометрия ----------
const V = (x, y) => ({ x, y });
const add = (a, b) => V(a.x + b.x, a.y + b.y), sub = (a, b) => V(a.x - b.x, a.y - b.y), mul = (a, k) => V(a.x * k, a.y * k);
const len = a => Math.hypot(a.x, a.y), nrm = a => { const l = len(a) || 1; return V(a.x / l, a.y / l); };
const mid = (a, b) => mul(add(a, b), .5), lerp = (a, b, t) => add(a, mul(sub(b, a), t));
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// Дененин негизги чекиттерин эсептөө (P — пикселдик координаттар, MediaPipe индекстери)
function frame(P, vis) {
  const ls = P[11], rs = P[12], sw = len(sub(rs, ls));
  const ux = nrm(sub(rs, ls)), midS = mid(ls, rs);
  let perp = V(-ux.y, ux.x); if (perp.y < 0) perp = mul(perp, -1);
  let lh = P[23], rh = P[24];
  if (vis[23] < .4 || vis[24] < .4) { lh = add(ls, mul(perp, sw * 1.45)); rh = add(rs, mul(perp, sw * 1.45)); }
  const midH = mid(lh, rh);
  return { ls, rs, sw, ux, midS, perp, lh, rh, midH, down: nrm(sub(midH, midS)), tl: len(sub(midH, midS)) };
}

function drawGarment(c, P, vis, g) {
  const F = frame(P, vis), { ls, rs, sw, ux, midS, lh, rh, midH, down, tl } = F;
  if (sw < 8) return;
  const lso = add(add(ls, mul(sub(ls, midS), .2)), mul(down, -.04 * sw));
  const rso = add(add(rs, mul(sub(rs, midS), .2)), mul(down, -.04 * sw));
  const ext = g.type === 'jacket' ? .2 : .12;
  const lho = add(add(lh, mul(sub(lh, midH), .4)), mul(down, ext * tl));
  const rho = add(add(rh, mul(sub(rh, midH), .4)), mul(down, ext * tl));
  const la = lerp(lso, lho, .3), ra = lerp(rso, rho, .3);
  const nl = add(lerp(midS, ls, .3), mul(down, -.05 * sw)), nr = add(lerp(midS, rs, .3), mul(down, -.05 * sw));
  const dip = add(midS, mul(down, (g.type === 'jacket' ? .35 : .13) * sw));
  const base = g.color;

  // Жеңдер
  for (const [so, a, e, w] of [[lso, la, 13, 15], [rso, ra, 14, 16]]) {
    let el = P[e], wr = P[w];
    const st = lerp(so, a, .45);
    if (vis[e] < .3) { el = add(st, mul(down, .9 * sw)); }
    if (vis[w] < .3) { wr = add(el, mul(nrm(sub(el, st)), .8 * sw)); }
    const pts = [st];
    if (g.type === 'tee') pts.push(lerp(st, el, .5));
    else { pts.push(el); pts.push(lerp(el, wr, .92)); }
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = shade(base, -.12); c.lineWidth = sw * (g.type === 'tee' ? .42 : .36);
    c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
    c.strokeStyle = base; c.lineWidth = sw * (g.type === 'tee' ? .34 : .28); c.stroke();
    const end = pts[pts.length - 1], prev = pts[pts.length - 2], dir = nrm(sub(end, prev));
    c.strokeStyle = shade(base, -.25); c.lineWidth = sw * (g.type === 'tee' ? .36 : .3); c.lineCap = 'butt';
    c.beginPath(); c.moveTo(end.x - dir.x * sw * .06, end.y - dir.y * sw * .06); c.lineTo(end.x, end.y); c.stroke();
    c.restore();
  }

  // Денеси
  const path = new Path2D();
  const ml = lerp(la, lho, .5), mr = lerp(ra, rho, .5);
  path.moveTo(nl.x, nl.y); path.lineTo(lso.x, lso.y); path.lineTo(la.x, la.y);
  path.quadraticCurveTo(ml.x + ux.x * sw * .05, ml.y + ux.y * sw * .05, lho.x, lho.y);
  path.lineTo(rho.x, rho.y);
  path.quadraticCurveTo(mr.x - ux.x * sw * .05, mr.y - ux.y * sw * .05, ra.x, ra.y);
  path.lineTo(rso.x, rso.y); path.lineTo(nr.x, nr.y);
  path.quadraticCurveTo(dip.x, dip.y, nl.x, nl.y); path.closePath();
  const gr = c.createLinearGradient(lso.x, lso.y, rso.x, rso.y);
  gr.addColorStop(0, shade(base, -.28)); gr.addColorStop(.3, base); gr.addColorStop(.5, shade(base, .1));
  gr.addColorStop(.7, base); gr.addColorStop(1, shade(base, -.28));
  c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = sw * .08; c.fillStyle = gr; c.fill(path); c.restore();

  c.save(); c.clip(path);
  if (g.stripes) {
    c.strokeStyle = g.stripes; c.lineWidth = tl * .07;
    for (let t = .18; t < 1.3; t += .18) {
      const p = add(midS, mul(down, t * tl));
      c.beginPath(); c.moveTo(p.x - ux.x * sw * 2, p.y - ux.y * sw * 2); c.lineTo(p.x + ux.x * sw * 2, p.y + ux.y * sw * 2); c.stroke();
    }
  }
  c.strokeStyle = shade(base, -.18); c.lineWidth = tl * (g.type === 'sweater' ? .14 : .05);
  c.beginPath(); c.moveTo(lho.x, lho.y); c.lineTo(rho.x, rho.y); c.stroke();
  c.strokeStyle = 'rgba(0,0,0,.1)'; c.lineWidth = sw * .025;
  for (const s of [-.22, .2]) {
    const a = add(lerp(la, ra, .5 + s), mul(down, .1 * tl)), b = add(a, mul(down, .45 * tl));
    c.beginPath(); c.moveTo(a.x, a.y); c.quadraticCurveTo(a.x + ux.x * sw * s * .2, (a.y + b.y) / 2, b.x, b.y); c.stroke();
  }
  c.restore();

  // Жака
  c.save(); c.lineCap = 'round';
  if (g.type === 'jacket') {
    const bot = lerp(lho, rho, .5);
    c.strokeStyle = shade(base, -.45); c.lineWidth = sw * .025;
    c.beginPath(); c.moveTo(dip.x, dip.y); c.lineTo(bot.x, bot.y); c.stroke();
    c.fillStyle = shade(base, -.2);
    for (const [n, s] of [[nl, lso], [nr, rso]]) {
      const q = new Path2D(), p1 = lerp(n, s, .55), p2 = add(dip, mul(sub(n, dip), .1));
      q.moveTo(n.x, n.y); q.lineTo(p1.x, p1.y); q.lineTo(p2.x, p2.y); q.closePath(); c.fill(q);
    }
  } else {
    c.strokeStyle = shade(base, g.type === 'sweater' ? -.2 : -.15); c.lineWidth = sw * (g.type === 'sweater' ? .07 : .045);
    c.beginPath(); c.moveTo(nl.x, nl.y); c.quadraticCurveTo(dip.x, dip.y, nr.x, nr.y); c.stroke();
  }
  c.restore();
}

// Жүктөлгөн товар сүрөтүн денеге тартуу
function drawImageGarment(c, P, vis, g) {
  const { sw, ux, midS, perp } = frame(P, vis);
  if (sw < 8) return;
  const w = sw * 1.9, h = w * g.img.height / g.img.width, top = add(midS, mul(perp, -.18 * sw));
  c.save(); c.translate(top.x, top.y); c.rotate(Math.atan2(ux.y, ux.x)); c.drawImage(g.img, -w / 2, 0, w, h); c.restore();
}
function paint(c, P, vis, g) { g.type === 'image' ? drawImageGarment(c, P, vis, g) : drawGarment(c, P, vis, g); }

// ---------- Товарлардын тизмеси ----------
function demoPose(W) {
  const P = [], k = W / 120, s = (i, x, y) => P[i] = V(x * k, y * k);
  s(11, 38, 36); s(12, 82, 36); s(13, 27, 70); s(14, 93, 70); s(15, 24, 100); s(16, 96, 100); s(23, 46, 100); s(24, 74, 100);
  return P;
}
const allVisible = new Array(33).fill(1);
function redrawIfPhoto() { if (mode === 'photo' && lastRes) drawResults(lastRes); }
function renderShelf() {
  const grid = $('grid'); grid.innerHTML = '';
  products.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'item' + (i === sel ? ' on' : ''); b.setAttribute('aria-pressed', i === sel);
    const c = document.createElement('canvas'); c.width = 240; c.height = 280;
    const t = document.createElement('b'); t.textContent = p.name;
    const pr = document.createElement('span'); pr.textContent = p.price;
    b.append(c, t, pr);
    paint(c.getContext('2d'), demoPose(240), allVisible, p);
    b.onclick = () => { sel = i; renderShelf(); redrawIfPhoto(); };
    grid.append(b);
  });
  const cs = $('colors'); cs.querySelectorAll('button').forEach(b => b.remove());
  cs.style.display = products[sel].type === 'image' ? 'none' : 'flex';
  palette.forEach(col => {
    const b = document.createElement('button');
    b.style.background = col; b.setAttribute('aria-label', 'Түс ' + col);
    if (col === products[sel].color) b.className = 'on';
    b.onclick = () => { products[sel].color = col; renderShelf(); redrawIfPhoto(); };
    cs.append(b);
  });
}
renderShelf();

// ---------- MediaPipe Pose (файлдар сайттын өзүндө: /mediapipe) ----------
function initPose() {
  if (posePromise) return posePromise;
  posePromise = (async () => {
    if (typeof Pose === 'undefined') throw new Error('mediapipe/pose.js жүктөлгөн жок. mediapipe папкасы сайтка жүктөлгөнүн текшериңиз.');
    loading('Дене аныктоочу модель жүктөлүүдө…');
    pose = new Pose({ locateFile: f => 'mediapipe/' + f });
    pose.setOptions({ modelComplexity: isMobile ? 0 : 1, smoothLandmarks: true, minDetectionConfidence: .5, minTrackingConfidence: .5 });
    pose.onResults(r => { lastRes = r; drawResults(r); });
    await pose.initialize();
    poseReady = true; loading('');
    return pose;
  })().catch(e => { posePromise = null; loading(''); throw e; });
  return posePromise;
}

function drawResults(r) {
  const img = r.image;
  const W = img.width || img.videoWidth, H = img.height || img.videoHeight;
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const mirror = mode === 'cam' && facing === 'user';
  ctx.save(); if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); } ctx.drawImage(img, 0, 0, W, H); ctx.restore();
  const lm = r.poseLandmarks;
  if (!lm) { hint('Денеңиз көрүнбөй жатат, бир аз артка жылыңыз'); smooth = null; return; }
  const raw = lm.map(p => V((mirror ? 1 - p.x : p.x) * W, p.y * H));
  const vis = lm.map(p => p.visibility == null ? 1 : p.visibility);
  smooth = (mode === 'cam' && smooth) ? smooth.map((s, i) => lerp(s, raw[i], .6)) : raw;
  hint(vis[11] < .5 || vis[12] < .5 ? 'Эки ийиниңиз тең көрүнгөндөй туруңуз' : '');
  paint(ctx, smooth, vis, products[sel]);
}

// Модель жүктөлгүчө камераны жөн эле көрсөтөбүз
function drawRawVideo() {
  const W = video.videoWidth, H = video.videoHeight; if (!W) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  ctx.save(); if (facing === 'user') { ctx.translate(W, 0); ctx.scale(-1, 1); } ctx.drawImage(video, 0, 0, W, H); ctx.restore();
}

async function tick() {
  if (mode !== 'cam') return;
  if (video.readyState >= 2) {
    if (poseReady) {
      if (!busy) { busy = true; try { await pose.send({ image: video }); } catch (e) { console.error(e); } busy = false; }
    } else drawRawVideo();
  }
  rafId = requestAnimationFrame(tick);
}

// ---------- Камера ----------
function camError(e) {
  console.error(e);
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError')
    return 'Камерага уруксат берилген жок. Дарек тилкесиндеги 🔒 (же ⓘ) белгисин басып, «Камера → Уруксат берүү» тандаңыз да, баракты жаңылаңыз. Instagram/Telegram ичинде ачылса, шилтемени Chrome же Safari браузеринде ачыңыз.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Бул түзмөктөн камера табылган жок.';
  if (n === 'NotReadableError') return 'Камераны башка программа колдонуп жатат (Zoom, Telegram, Skype ж.б.). Аны жаап, кайра аракет кылыңыз.';
  return 'Камера ачылган жок: ' + (e && e.message ? e.message : e);
}
function stopStream() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; cancelAnimationFrame(rafId); }

async function startCamera() {
  if (!window.isSecureContext) { showOverlay('Камера https:// менен башталган сайтта гана иштейт. Сайтты Vercel шилтемеси аркылуу ачыңыз.', true); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { showOverlay('Бул браузер камераны колдобойт. Chrome же Safari колдонуңуз.', true); return; }
  stopStream(); status('Камера ачылууда…');
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
    } catch (e) {
      if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      else throw e;
    }
    video.srcObject = stream; await video.play();
  } catch (e) { status('Камера ачылган жок'); showOverlay(camError(e), true); return; }

  mode = 'cam'; smooth = null;
  $('ov').classList.add('hide');
  $('stopBtn').hidden = false; $('snapBtn').hidden = false; $('flipBtn').hidden = !isMobile;
  status('Түз эфир'); tick();
  initPose().catch(e => { console.error(e); loading(''); hint(''); status('Модель жүктөлгөн жок'); showOverlay('Дене аныктоочу модель жүктөлгөн жок: ' + e.message, true); stopStream(); mode = null; });
}

$('camBtn').onclick = startCamera;
$('flipBtn').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
$('stopBtn').onclick = () => {
  stopStream(); mode = null; hint(''); loading('');
  $('stopBtn').hidden = $('flipBtn').hidden = $('snapBtn').hidden = true;
  showOverlay('Камерадан 1.5–2 метр алыс туруңуз: ийиниңиз жана белиңиз көрүнүп турсун.'); status('Даяр');
};

// ---------- Сүрөт менен ----------
$('photoIn').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  stopStream(); mode = 'photo'; smooth = null;
  const img = new Image(); img.src = URL.createObjectURL(file);
  try { await img.decode(); } catch { showOverlay('Сүрөт ачылган жок.', true); return; }
  $('ov').classList.add('hide'); $('snapBtn').hidden = false; $('stopBtn').hidden = false; $('flipBtn').hidden = true;
  cv.width = img.naturalWidth; cv.height = img.naturalHeight; ctx.drawImage(img, 0, 0);
  try { await initPose(); } catch (err) { showOverlay('Модель жүктөлгөн жок: ' + err.message, true); return; }
  status('Сүрөт талданууда…'); await pose.send({ image: img }); status('Даяр. Башка товарды тандап көрүңүз');
};

// ---------- Өз товарын кошуу ----------
$('clothIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const img = new Image(); img.src = URL.createObjectURL(f);
  try { await img.decode(); } catch { return; }
  products.push({ name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), price: 'Сиздин товар', type: 'image', img });
  sel = products.length - 1; renderShelf(); redrawIfPhoto();
};

// ---------- Сүрөткө тартуу ----------
$('snapBtn').onclick = () => {
  const url = cv.toDataURL('image/jpeg', .9), o = $('snapOut');
  o.src = url; o.style.display = 'block';
  const a = document.createElement('a'); a.href = url; a.download = 'kiyim.jpg'; document.body.append(a); a.click(); a.remove();
  status('Сүрөт сакталды');
};
})();
