// First-person walk through one design: walk.html?design=d. The light is calculated beforehand (scripts/web_export.py), so nothing here casts shadows.
// Plan metres are used throughout: x to the right, y down the plan; three.js sees them as x, z.
import * as T from 'three';
import {GLTFLoader} from './vendor/three/loaders/GLTFLoader.js';
import {DRACOLoader} from './vendor/three/loaders/DRACOLoader.js';
import {Reflector} from './vendor/three/objects/Reflector.js';

const NAMES = {a: 'The Hallway', b: 'The Quiet Room', c: 'The Wide Desks', d: 'The Foyer', e: 'The Open Studio', f: 'The Round Room'};
const $ = s => document.querySelector(s), asked = new URLSearchParams(location.search).get('design'), K = Object.hasOwn(NAMES, asked) ? asked : 'd', DIR = `designs/${K}/`;
const EYE = 1.62, BODY = .17, PACE = 1.6, touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = $('#view'), load = $('#load'), hint = $('#hint'), map = $('#map');

document.title = `${K.toUpperCase()}. ${NAMES[K]}`;
document.documentElement.classList.toggle('touch', touch);
$('.name').textContent = document.title;
$('#others').innerHTML = Object.keys(NAMES).map(k => `<a href="walk.html?design=${k}" aria-label="Design ${k.toUpperCase()}, ${NAMES[k]}"${k === K ? ' aria-current="page"' : ''}>${k.toUpperCase()}</a>`).join('');
load.classList.add(K); load.querySelector('img').src = DIR + 'card.webp'; load.querySelector('p').textContent = `Opening ${NAMES[K]}`;
hint.innerHTML = touch ? 'Walk with the circle, drag anywhere else to look around' : 'Click, then look with the mouse and walk with W A S D or the arrow keys. Shift is faster, Esc frees the mouse.';

// the calculated light already holds the daylight and lamps; the room picture may only add reflections
T.ShaderChunk.lights_fragment_maps = T.ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', '')
  .replace('radiance += iblRadiance;', '#ifdef USE_LIGHTMAP\niblRadiance *= min( 1.0, dot( lightMapIrradiance, vec3( 0.28 ) ) );\n#endif\nradiance += iblRadiance;');      // and none in dark corners
// same contrast as the pictures from Blender: 'AgX - Medium High Contrast' is 1.2 around middle grey, 0.606 in the logarithmic step
T.ShaderChunk.tonemapping_pars_fragment = T.ShaderChunk.tonemapping_pars_fragment.replace('color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );', '$&\ncolor = ( color - 0.606 ) * 1.2 + 0.606;');

const fail = text => { load.classList.remove('off'); load.querySelector('p').textContent = text; load.querySelector('progress').remove(); };
const json = async f => { const r = await fetch(f); if (!r.ok) throw Error(f); return r.json(); };

async function start() {
  let gl;
  try { gl = new T.WebGLRenderer({canvas: view, antialias: true, powerPreference: 'high-performance'}); }
  catch { return fail('This browser cannot show 3D. Try a current version of Chrome, Edge, Firefox or Safari.'); }
  gl.toneMapping = T.AgXToneMapping; gl.toneMappingExposure = 1.46;
  let ratio = Math.min(devicePixelRatio, touch ? 1.5 : 2);

  const manager = new T.LoadingManager(), tex = new T.TextureLoader(manager), share = {}, tell = () => load.querySelector('progress').value = Object.values(share).reduce((a, b) => a + b, 0);
  const picture = (f, part) => tex.loadAsync(f).then(t => { share[f] = part; tell(); return t; });
  const small = touch || gl.capabilities.maxTextureSize < 4096;
  const draco = new DRACOLoader(manager).setDecoderPath('vendor/three/draco/');
  const [meta, model, light, room, wood, planks, cloth, walk] = await Promise.all([
    json(DIR + 'meta.json'),
    new GLTFLoader(manager).setDRACOLoader(draco).loadAsync(DIR + 'model.glb', e => { if (e.total) { share.model = .5 * e.loaded / e.total; tell(); } }),
    picture(DIR + (small ? 'light-small.webp' : 'light.webp'), .25), picture(DIR + 'room.webp', .05),
    picture('textures/wood.webp', .05), picture('textures/planks.webp', .05), picture('textures/cloth.webp', .05), picture(DIR + 'walk.png', .05)]);
  draco.dispose();

  const scene = new T.Scene(), cam = new T.PerspectiveCamera(60, 1, .04, 60); cam.rotation.order = 'YXZ';
  scene.background = new T.Color(0xd3dde4);
  room.mapping = T.EquirectangularReflectionMapping; room.colorSpace = T.SRGBColorSpace;
  scene.environment = room; scene.environmentIntensity = meta.room * .4;
  light.flipY = false; light.channel = 1; light.colorSpace = T.SRGBColorSpace; light.anisotropy = 4;
  for (const [t, w, h] of [[wood, 2, 1], [planks, 4.2, 1.9], [cloth, .5, .5]]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / w, 1 / h); t.colorSpace = T.SRGBColorSpace; t.anisotropy = gl.capabilities.getMaxAnisotropy(); }
  const done = new Set();
  model.scene.traverse(o => {
    const m = o.material; if (!m || done.has(m)) return; done.add(m);
    m.lightMap = light; m.lightMapIntensity = Math.PI * (small ? meta.lightSmall : meta.light);
    if (/Oak|Table top|Door leaf/.test(m.name)) m.map = wood;
    else if (/Plank/.test(m.name)) m.map = planks;
    else if (/felt|fabric|Carpet|Coat |Accent/.test(m.name)) m.map = cloth;
    if (m.transparent) m.depthWrite = false;
  });
  scene.add(model.scene);
  for (const {lo, hi, n} of meta.mirrors) {       // real mirrors, a hair in front of the modelled ones. lo, hi, n are Blender metres: y points up the plan
    const flat = Math.abs(n[0]) > .5, mirror = new Reflector(new T.PlaneGeometry(flat ? hi[1] - lo[1] : hi[0] - lo[0], hi[2] - lo[2]), {textureWidth: small ? 512 : 1024, textureHeight: small ? 512 : 1024, clipBias: .002, multisample: 4});
    mirror.position.set((lo[0] + hi[0]) / 2 + n[0] * .003, (lo[2] + hi[2]) / 2, -(lo[1] + hi[1]) / 2 - n[1] * .003); mirror.rotation.y = Math.atan2(n[0], -n[1]); scene.add(mirror);
  }
  const door = model.scene.getObjectByName('door');

  // where a person can stand: every pixel holds the distance to the nearest obstacle
  const [X0, Y0, cell] = meta.walk, W = walk.image.width, H = walk.image.height, c2 = Object.assign(document.createElement('canvas'), {width: W, height: H}).getContext('2d', {willReadFrequently: true});
  c2.drawImage(walk.image, 0, 0); const raw = c2.getImageData(0, 0, W, H).data, far = new Float32Array(W * H); for (let i = 0; i < W * H; i++) far[i] = raw[i * 4] / 200;
  const gapAt = (x, y) => { const u = Math.min(Math.max((x - X0) / cell - .5, 0), W - 1.001), v = Math.min(Math.max((y - Y0) / cell - .5, 0), H - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * W + i; return (far[k] * (1 - a) + far[k + 1] * a) * (1 - b) + (far[k + W] * (1 - a) + far[k + W + 1] * a) * b; };
  const push = p => {                             // slide along walls and furniture instead of stopping dead
    for (let i = 0; i < 6; i++) { const d = gapAt(p.x, p.y); if (d >= BODY) return true; const e = .03, gx = gapAt(p.x + e, p.y) - gapAt(p.x - e, p.y), gy = gapAt(p.x, p.y + e) - gapAt(p.x, p.y - e), l = Math.hypot(gx, gy); if (l < 1e-5) return false; p.x += gx / l * (BODY - d + .002); p.y += gy / l * (BODY - d + .002); }
    return gapAt(p.x, p.y) > BODY - .03;
  };
  const me = {x: meta.start[0], y: meta.start[1]}, speed = {x: 0, y: 0}; let yaw = -meta.start[2] * Math.PI / 180 - Math.PI / 2, tilt = -.06, swing = 0, floor = 0, step = 0, moved = 0, dirty = true;
  const advance = (dx, dy) => { const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / .05)); for (let i = 0; i < n; i++) { const p = {x: me.x + dx / n, y: me.y + dy / n}; if (!push(p)) break; me.x = p.x; me.y = p.y; } };
  const jump = (x, y) => { let best = null; for (let r = 0; r < 1.2 && !best; r += .05) for (let a = 0; a < 6.28; a += .4) { const p = {x: x + r * Math.cos(a), y: y + r * Math.sin(a)}; if (gapAt(p.x, p.y) >= BODY) { best = p; break; } } if (best) { me.x = best.x; me.y = best.y; speed.x = speed.y = 0; dirty = true; } return !!best; };

  // looking and walking
  const keys = new Set(), stick = {x: 0, y: 0}, CODES = {KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', ShiftLeft: 'fast', ShiftRight: 'fast'};
  const look = (dx, dy, k) => { yaw -= dx * k; tilt = Math.min(1.35, Math.max(-1.35, tilt - dy * k)); dirty = true; };
  addEventListener('keydown', e => { const c = CODES[e.code]; if (!c || e.ctrlKey || e.metaKey || e.altKey) return; keys.add(c); if (e.code.startsWith('Arrow')) e.preventDefault(); });
  addEventListener('keyup', e => keys.delete(CODES[e.code])); addEventListener('blur', () => keys.clear());
  const held = new Map();
  view.addEventListener('pointerdown', e => { view.focus({preventScroll: true}); held.set(e.pointerId, [e.clientX, e.clientY]); try { view.setPointerCapture(e.pointerId); } catch {} view.classList.add('drag'); });
  view.addEventListener('pointermove', e => { const h = held.get(e.pointerId); if (document.pointerLockElement === view) return look(e.movementX, e.movementY, .0022); if (h) { look(h[0] - e.clientX, h[1] - e.clientY, touch ? .0052 : .0036); h[0] = e.clientX; h[1] = e.clientY; } });
  const free = e => { held.delete(e.pointerId); if (!held.size) view.classList.remove('drag'); };
  view.addEventListener('pointerup', free); view.addEventListener('pointercancel', free);
  view.addEventListener('click', e => { if (e.pointerType !== 'touch' && !document.pointerLockElement) view.requestPointerLock?.()?.catch?.(() => {}); });
  document.addEventListener('pointerlockerror', () => { hint.textContent = 'Drag to look around, walk with W A S D or the arrow keys. Shift is faster.'; });
  const pad = $('#stick'), knob = pad.firstElementChild, drive = e => { const b = pad.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 2 - 1, y = (e.clientY - b.top) / b.height * 2 - 1, l = Math.max(1, Math.hypot(x, y)); stick.x = x / l; stick.y = y / l; knob.style.transform = `translate(${stick.x * 38}px,${stick.y * 38}px)`; };
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); drive(e); }); pad.addEventListener('pointermove', e => pad.hasPointerCapture(e.pointerId) && drive(e));
  for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => { stick.x = stick.y = 0; knob.style.transform = ''; });

  // plan: 14 m wide, middle at 6.3, 2.95
  const arrow = $('#me'), mapkey = $('#mapkey'), sizes = innerWidth < 640 ? ['none', 'small', 'big'] : ['small', 'big', 'none']; let size = 0;
  const showMap = () => { map.hidden = sizes[size] === 'none'; map.style.display = map.hidden ? 'none' : ''; const big = sizes[size] === 'big', img = map.querySelector('img'), src = DIR + (big ? 'plan-large.webp' : 'plan.webp'); map.classList.toggle('big', big); if (!map.hidden && img.getAttribute('src') !== src) img.src = src; mapkey.setAttribute('aria-expanded', !map.hidden); mapkey.textContent = {small: 'Larger plan', big: 'Hide plan', none: 'Show plan'}[sizes[size]]; dirty = true; };
  mapkey.onclick = () => { size = (size + 1) % 3; showMap(); }; showMap(); map.addEventListener('transitionend', () => dirty = true);
  map.onclick = e => { if (!e.detail) return; const b = map.getBoundingClientRect(); if (jump(6.3 + ((e.clientX - b.left) / b.width - .5) * 14, 2.95 + ((e.clientY - b.top) - b.height / 2) / b.width * 14) && sizes[size] === 'big') { size = sizes.indexOf('small'); showMap(); } view.focus({preventScroll: true}); };

  const fit = () => { const w = innerWidth, h = innerHeight; gl.setPixelRatio(ratio); gl.setSize(w, h, false); cam.aspect = w / h; cam.fov = w > h ? 62 : 76; cam.updateProjectionMatrix(); dirty = true; };
  addEventListener('resize', fit); fit();
  let last = performance.now(), slow = 0;
  const frame = now => {
    const gap = (now - last) / 1000, dt = Math.min(gap, .05); last = now;
    if (keys.has('tl') || keys.has('tr')) look((keys.has('tr') - keys.has('tl')) * dt, 0, 1.9);
    let f = keys.has('f') - keys.has('b') - stick.y, s = keys.has('r') - keys.has('l') + stick.x; const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
    const v = PACE * (keys.has('fast') ? 1.9 : 1), sn = Math.sin(yaw), cs = Math.cos(yaw), q = 1 - Math.exp(-dt * 11);
    speed.x += ((-sn * f + cs * s) * v - speed.x) * q; speed.y += ((-cs * f - sn * s) * v - speed.y) * q;
    if (Math.hypot(speed.x, speed.y) > .01) { const x = me.x, y = me.y; advance(speed.x * dt, speed.y * dt); const go = Math.hypot(me.x - x, me.y - y); step += go; moved += go; if (go > 1e-5) dirty = true; if (moved > 1.5) hint.classList.add('off'); }
    const near = Math.hypot(me.x - 5.75, me.y + .05) < 1.15 && me.y < .95 || me.y < 0, want = near ? 1.62 : 0, wc = me.y < -.02 ? .05 : 0;      // the WC door opens by itself; the WC floor is 5 cm higher
    if (Math.abs(want - swing) > .001) { swing += (want - swing) * (1 - Math.exp(-dt * 5)); door.rotation.y = swing; dirty = true; }
    if (Math.abs(wc - floor) > .0005) { floor += (wc - floor) * (1 - Math.exp(-dt * 9)); dirty = true; }
    if (dirty) {                                  // nothing moves: nothing is drawn, which saves the battery
      cam.position.set(me.x, EYE + floor + (calm ? 0 : Math.sin(step * 8.2) * .009), me.y); cam.rotation.set(tilt, yaw, 0); gl.render(scene, cam); dirty = false;
      if (!map.hidden) { const w = map.clientWidth, h = map.clientHeight; arrow.style.transform = `translate(${((me.x - 6.3) / 14 + .5) * w}px,${(me.y - 2.95) / 14 * w + h / 2}px) rotate(${-(yaw + Math.PI / 2)}rad)`; }
      slow = gap > .04 && gap < .5 ? slow + 1 : Math.max(0, slow - .5); if (slow > 24 && ratio > .8) { ratio = Math.max(.75, ratio * .8); slow = 0; fit(); }       // weak graphics: fewer pixels
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  load.classList.add('off'); view.focus({preventScroll: true});
  window.office = {scene, go: (x, y, deg = null, up = 0) => { jump(x, y); if (deg !== null) yaw = -deg * Math.PI / 180 - Math.PI / 2; tilt = up * Math.PI / 180; dirty = true; }, me, gl, free: gapAt};      // for trying things in the console
}
start().catch(e => { console.error(e); fail('The design could not be loaded. Reload the page to try again.'); });
