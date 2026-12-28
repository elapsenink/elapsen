/* ELAPSEN · the world behind the page: a mossy stone arch on green hills, a pool under it, an ore crystal floating inside.
   Real-time three.js with scanned CC0 assets (Poly Haven), image-based light and a depth-of-field pass.
   The camera follows the sections marked data-shot; a canvas with data-scene="still" renders a few frames and stops. */
import * as THREE from "/vendor/three.module.min.js";
import { Reflector } from "/vendor/Reflector.js";
import { GLTFLoader } from "/vendor/GLTFLoader.js";
import { RGBELoader } from "/vendor/RGBELoader.js";

const cv = document.getElementById("world");
const root = document.documentElement;
const flat = () => { root.classList.remove("world-on"); root.classList.add("no-webgl"); };
// a phone that runs out of GPU memory kills the tab and reloads it; the mark left here before loading
// (and cleared once the world has run a few seconds) sends that reload straight to the still picture
const KEY = "elapsen-world", store = (() => { try { return sessionStorage; } catch (e) { return null; } })();
if (cv && store?.getItem(KEY) === "loading") { store.setItem(KEY, "off"); flat(); }
else if (cv && store?.getItem(KEY) === "off") flat();
else if (cv) start(cv).catch(flat);

async function start(cv) {
  const still = cv.dataset.scene === "still";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = Math.min(innerWidth, innerHeight) < 700;
  // phones, tablets and modest laptops get half-size textures and no multisampling: about a quarter of the GPU memory
  const lite = small || matchMedia("(pointer: coarse)").matches || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  const Q = { dpr: Math.min(devicePixelRatio || 1, 2), ao: small ? 8 : 16, grass: small ? 10000 : 34000, clumps: small ? 500 : 1000, shrubs: small ? 100 : 160, flowers: small ? 200 : 380, shadow: small ? 1024 : 2048, taps: small ? 12 : 16 };

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: "high-performance" }); }
  catch (e) { document.documentElement.classList.add("no-webgl"); return; }
  if (!renderer.capabilities.isWebGL2) { document.documentElement.classList.add("no-webgl"); return; }
  store?.setItem(KEY, "loading");
  // leaving the page on purpose before the world is up is not a crash
  addEventListener("pagehide", () => { if (store?.getItem(KEY) === "loading") store.removeItem(KEY); });
  let lost = false;
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; flat(); });
  // the world gets a pixel budget, not a pixel ratio: a big retina screen would otherwise ask the GPU for 8–15 million
  // pixels a frame. Most of the frame sits under depth of field anyway; what stays in focus is sharpened in the last pass.
  const BUDGET = small ? 1.4e6 : 2.4e6;
  const fit = () => Math.max(0.9, Math.min(Q.dpr, Math.sqrt(BUDGET / (innerWidth * innerHeight))));
  let base = fit(), scale = base;
  renderer.setPixelRatio(scale);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  /* ---------- assets ---------- */
  const A = "/assets/world/";
  const manager = new THREE.LoadingManager();
  if (lite) manager.setURLModifier((u) => u.replace(/\/textures\/(.+)_[12]k\.jpg$/, "/textures/$1_m.jpg"));
  const gltf = new GLTFLoader(manager), tex = new THREE.TextureLoader();
  const groundTex = (n, srgb) => tex.loadAsync(`${A}ground/grass_ground_${n}_1k.jpg`).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
  const mossTex = (n, srgb) => tex.loadAsync(`${A}moss/moss_${n}_1k.jpg`).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
  const [hdr, rockA, rockB, grassSet, shrubSet, gDiff, gNor, gRough, celSet, fernSet, periSet, mDiff, mNor] = await Promise.all([
    new RGBELoader().loadAsync(`${A}sky/belfast_open_field_1k.hdr`),
    gltf.loadAsync(`${A}rock_moss_set_01/rock_moss_set_01.gltf`),
    gltf.loadAsync(`${A}rock_moss_set_02/rock_moss_set_02.gltf`),
    gltf.loadAsync(`${A}grass_medium_02/grass_medium_02.gltf`),
    gltf.loadAsync(`${A}shrub_03/shrub_03.gltf`),
    groundTex("diff", true), groundTex("nor"), groundTex("rough"),
    gltf.loadAsync(`${A}celandine_01/celandine_01.gltf`),
    gltf.loadAsync(`${A}fern_02/fern_02.gltf`),
    gltf.loadAsync(`${A}periwinkle_plant/periwinkle_plant.gltf`),
    mossTex("diff", true), mossTex("nor"),
  ]);
  // every mesh of a set, centred on its own origin
  const parts = (set, minSide = 0.05) => {
    const out = [];
    set.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry; g.computeBoundingBox();
      const s = g.boundingBox.getSize(new THREE.Vector3());
      if (Math.min(s.x, s.y, s.z) < minSide) return;
      out.push({ g, mat: o.material, size: s, box: g.boundingBox.clone() });
    });
    return out;
  };

  const scene = new THREE.Scene();
  const HAZE = new THREE.Color("#d4dbd4");
  scene.fog = new THREE.Fog(HAZE, 55, 320);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 600);

  /* ---------- noise and a seeded random ---------- */
  const hash = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const fade = (t) => t * t * (3 - 2 * t);
  function noise(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
    const l = (a, b, t) => a + (b - a) * t, c = (i, j, k) => hash(xi + i, yi + j, zi + k);
    return l(l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf), l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf), zf) * 2 - 1;
  }
  const fbm = (x, y, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * noise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
  let seed = 11;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  /* ---------- sky; light from a photographed open field ---------- */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color("#b3bcc0") }, mid: { value: new THREE.Color("#e1e5e1") }, low: { value: HAZE.clone() } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: "uniform vec3 top, mid, low; varying vec3 vP;\nvoid main(){ float h = vP.y; vec3 c = mix(mid, top, smoothstep(0.04, 0.75, h)); c = mix(low, c, smoothstep(-0.04, 0.14, h)); gl_FragColor = vec4(c,1.);\n#include <colorspace_fragment>\n}",
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat));
  {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = 0.85;
    hdr.dispose(); pm.dispose();
  }
  scene.add(new THREE.HemisphereLight("#e9eef0", "#4a5a35", 0.35));
  const sun = new THREE.DirectionalLight("#fff0da", 2.6);
  sun.position.set(-30, 24, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -13, near: 10, far: 90 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 4;
  scene.add(sun);

  /* ---------- the hills: scanned turf, tinted by noise so the tiles never line up ---------- */
  const POOL = { x: 0, z: 1.6, rx: 5.4, rz: 4.1, y: -0.08 };
  const archR = 4.9, legH = 4.4, archZ = -2;
  function height(x, z) {
    let h = fbm(x * 0.016, 3.1, z * 0.016) * 15 + fbm(x * 0.06, 9.7, z * 0.06, 3) * 1.4;
    h += smooth(-18, -110, z) * 15 * (0.6 + 0.4 * noise(x * 0.02, 1, z * 0.02));     // the far ridge
    h += smooth(16, 60, Math.abs(x)) * 7;                                              // the sides climb
    h += Math.max(0, fbm(x * 0.035, 5.5, z * 0.035, 3)) * 9 * smooth(10, 30, Math.hypot(x, z));   // rolling mounds close behind
    const r = Math.hypot(x, z * 0.9), k = smooth(8, 26, r);
    h = h * k + (1 - k) * 0.22 * fbm(x * 0.25, 0, z * 0.25, 2);
    const d = Math.hypot((x - POOL.x) / POOL.rx, (z - POOL.z) / POOL.rz);
    h -= (1 - smooth(0.85, 1.35, d)) * 0.5;                                            // the pool's bowl
    return h;
  }
  {
    const g = new THREE.PlaneGeometry(340, 340, 320, 320);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), uv = g.attributes.uv;
    const c = new THREE.Color(), base = new THREE.Color(0.8, 1.12, 0.55), lush = new THREE.Color(0.66, 1.15, 0.45), dry = new THREE.Color(0.98, 1.1, 0.6), deep = new THREE.Color(0.5, 0.78, 0.38), bank = new THREE.Color(1.1, 1.08, 0.95);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = height(x, z);
      p.setY(i, y);
      uv.setXY(i, x / 3.2, z / 3.2);
      const n = fbm(x * 0.09, 4.2, z * 0.09, 3), m = fbm(x * 0.022, 8.8, z * 0.022, 2);
      c.copy(base).lerp(lush, smooth(-0.2, 0.5, n)).lerp(dry, smooth(0.15, 0.6, m) * 0.6).lerp(deep, smooth(0.1, 0.5, -n - m * 0.6) * 0.6);
      const d = Math.hypot((x - POOL.x) / POOL.rx, (z - POOL.z) / POOL.rz);
      c.lerp(bank, 1 - smooth(0.95, 1.15, d));
      c.toArray(col, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: gDiff, normalMap: gNor, roughnessMap: gRough, normalScale: new THREE.Vector2(0.8, 0.8), vertexColors: true, envMapIntensity: 0.6 }));
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  /* ---------- the arch: scanned mossy rocks laid along a round arch ---------- */
  const rocks = [...parts(rockA), ...parts(rockB)];
  // the scans are brown granite; the arch wants pale limestone, so the stone is bleached and the moss kept
  // the scans are brown granite; the arch wants pale limestone. The scan's own light and dark is kept (it holds the
  // crevices), its colour is bleached, and a real moss texture grows over every face that looks up.
  const rockMat = (m) => {
    if (m.userData.pale) return m;
    m.userData.pale = true; m.envMapIntensity = 0.85;
    const an = renderer.capabilities.getMaxAnisotropy();
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = Math.min(8, an);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tMoss = { value: mDiff }; sh.uniforms.tMossN = { value: mNor };
      sh.vertexShader = "varying vec3 vWP; varying vec3 vWN;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
        vec4 wq = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wq = instanceMatrix * wq;
        vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
        vWN = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vWP = (modelMatrix * wq).xyz;`);
      sh.fragmentShader = "uniform sampler2D tMoss, tMossN; varying vec3 vWP; varying vec3 vWN;\n" + sh.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>
        vec3 rc = diffuseColor.rgb; float rl = dot(rc, vec3(0.299, 0.587, 0.114));
        vec3 lime = vec3(1.0, 0.975, 0.93) * (0.13 + pow(rl, 0.8) * 2.15);
        // moss: triplanar so it never stretches across a face
        float mn = texture2D(tMoss, vWP.xz * 0.11 + 0.37).g;
        float mossK = smoothstep(0.12, 0.42, vWN.y + (mn - 0.25) * 2.6 + (0.08 - rl) * 2.5);
        diffuseColor.rgb = lime;
        if (mossK > 0.002) {
          vec3 bw = pow(abs(vWN), vec3(4.)); bw /= dot(bw, vec3(1.));
          vec3 q = vWP * 0.55;
          vec3 mt = texture2D(tMoss, q.zy).rgb * bw.x + texture2D(tMoss, q.xz).rgb * bw.y + texture2D(tMoss, q.xy).rgb * bw.z;
          diffuseColor.rgb = mix(lime, mt * vec3(0.55, 1.1, 0.32) * 1.35, mossK);
        }`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.95, mossK);`);
    };
    m.customProgramCacheKey = () => "elapsen-limestone";
    return m;
  };
  const placed = rocks.map(() => []);           // matrices per rock shape
  const tops = [];                              // points on the arch's upper faces, for greenery
  const M = new THREE.Matrix4(), T = new THREE.Vector3(), R = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3();
  const spin = new THREE.Matrix4(), S = new THREE.Matrix4();
  function lay(pos, tangent, radial, w, h, d, jitter = 0.35) {
    const i = Math.floor(rnd() * rocks.length), sz = rocks[i].size;
    // a rock keeps most of its own proportions: half fitted, half uniform
    const fit = [w / sz.x, h / sz.y, d / sz.z], u = Math.cbrt(fit[0] * fit[1] * fit[2]);
    const k = fit.map((f) => Math.sqrt(f * u));
    R.copy(radial).normalize(); T.copy(tangent).addScaledVector(R, -tangent.dot(R)).normalize(); Z.crossVectors(T, R).normalize();
    M.makeBasis(T, R, Z);
    spin.makeRotationY((rnd() - 0.5) * jitter * 2 + (rnd() < 0.5 ? Math.PI : 0));   // turn about the rock's own up
    S.makeScale(k[0], k[1], k[2]);
    M.multiply(spin).multiply(S).setPosition(pos);
    placed[i].push(M.clone());
    return k[1] * sz.y;
  }
  {
    const up = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1]) {
      let y = 0.5;
      while (y < legH) {
        const h = 1.25 + rnd() * 0.4;
        const at = new THREE.Vector3(side * archR + (rnd() - 0.5) * 0.25, y + h / 2 - 0.45, archZ + (rnd() - 0.5) * 0.3);
        lay(at, up, new THREE.Vector3(side, 0, 0), h * 1.15, 2.0 + rnd() * 0.5, 2.4 + rnd() * 0.5);
        y += h * 0.82;
      }
    }
    const steps = 15;
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI * (i / steps), rad = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
      const at = new THREE.Vector3(rad.x * archR, legH + rad.y * archR, archZ).add(new THREE.Vector3((rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.15, (rnd() - 0.5) * 0.3));
      const w = 1.9 + rnd() * 0.5;
      lay(at, new THREE.Vector3(-rad.y, rad.x, 0), rad, 1.6 + rnd() * 0.3, w, 2.4 + rnd() * 0.5);
      if (rad.y > 0.35) for (let j = 0; j < 3; j++) tops.push({ p: at.clone().addScaledVector(rad, w * 0.42).add(new THREE.Vector3(0, 0, (rnd() - 0.5) * 1.6)), n: rad.clone() });
    }
    // small stones wedged on the faces
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 1.4 - 0.2, onLeg = rnd() < 0.4, side = rnd() < 0.5 ? -1 : 1;
      const at = onLeg ? new THREE.Vector3(side * archR, 0.6 + rnd() * (legH - 0.6), archZ) : new THREE.Vector3(Math.cos(a) * archR, legH + Math.sin(a) * archR, archZ);
      at.z += (rnd() < 0.5 ? -1 : 1) * (1.15 + rnd() * 0.15);
      const s = 0.55 + rnd() * 0.4;
      lay(at, new THREE.Vector3(rnd() - 0.5, 0, 1), new THREE.Vector3(rnd() - 0.5, 1, rnd() - 0.5), s * 1.3, s, s * 1.1, 3);
    }
    // footings and loose rocks in the grass
    for (const side of [-1, 1]) lay(new THREE.Vector3(side * archR, 0.1, archZ), new THREE.Vector3(1, 0, rnd() - 0.5), up, 2.8, 1.1, 2.7, 3);
    for (let i = 0; i < 10; i++) {
      const a = rnd() * Math.PI * 2, r = 7.5 + rnd() * 7, s = 0.45 + rnd() * 0.8;
      const x = Math.cos(a) * r, z = archZ + Math.sin(a) * r * 0.8;
      lay(new THREE.Vector3(x, height(x, z) + s * 0.18, z), new THREE.Vector3(Math.cos(rnd() * 6), 0, Math.sin(rnd() * 6)), up, s * 1.5, s, s * 1.2, 3);
    }
    rocks.forEach((r, i) => {
      if (!placed[i].length) return;
      const mesh = new THREE.InstancedMesh(r.g, rockMat(r.mat), placed[i].length);
      placed[i].forEach((m, j) => mesh.setMatrixAt(j, m));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    });
  }

  /* ---------- the pool: a real reflection, rippled; pale pebbles on its rim ---------- */
  const time = { value: 0 };
  let pool;
  {
    const W = Math.round(innerWidth * base * 0.36), H = Math.round(innerHeight * base * 0.36);
    const shader = {
      name: "Pool",
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 } }]),
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; varying vec2 vL;
        #include <common>
        #include <fog_pars_vertex>
        void main(){ vUv = textureMatrix * vec4(position, 1.); vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
          vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; varying vec4 vUv; varying vec3 vW; varying vec2 vL;
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          vec2 r = vec2(sin(vW.x * 2.1 + uTime * 0.9) + sin(vW.z * 3.3 - uTime * 1.3), cos(vW.z * 2.6 + uTime * 0.7) + sin(vW.x * 1.7 + vW.z * 1.1 + uTime)) * 0.0018;
          vec4 uv = vUv; uv.xy += r * uv.w;
          vec3 refl = texture2DProj(tDiffuse, uv).rgb;
          vec3 v = normalize(cameraPosition - vW);
          float fr = 0.25 + 0.75 * pow(1. - clamp(v.y, 0., 1.), 4.);
          vec3 c = mix(color, refl * 0.96, fr);
          c = mix(c, color * 1.05, smoothstep(0.88, 1.0, length(vL)) * 0.5);
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    };
    pool = new Reflector(new THREE.CircleGeometry(1, 96), { textureWidth: W, textureHeight: H, color: "#5d6b63", shader, multisample: 0 });
    pool.material.fog = true; pool.material.uniforms.uTime = time;
    pool.rotation.x = -Math.PI / 2; pool.scale.set(POOL.rx, POOL.rz, 1); pool.position.set(POOL.x, POOL.y, POOL.z);
    scene.add(pool);

    // the rim: small scanned rocks half sunk in the bank
    const N = 40, small = rocks.filter((r) => r.size.y < 1.3);
    const byShape = small.map(() => []);
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), at = new THREE.Vector3(), e = new THREE.Euler();
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2, r = 0.95 + rnd() * 0.22, k = 0.12 + rnd() * rnd() * 0.5;
      at.set(POOL.x + Math.cos(a) * POOL.rx * r, POOL.y + k * 0.05, POOL.z + Math.sin(a) * POOL.rz * r);
      byShape[i % small.length].push(new THREE.Matrix4().compose(at, q.setFromEuler(e.set(0, rnd() * 6, 0)), s.set(k * (1 + rnd() * 0.5), k * 0.7, k)));
    }
    small.forEach((r, i) => {
      if (!byShape[i].length) return;
      const mesh = new THREE.InstancedMesh(r.g, rockMat(r.mat), byShape[i].length);
      byShape[i].forEach((m, j) => mesh.setMatrixAt(j, m));
      mesh.receiveShadow = true; mesh.computeBoundingSphere();
      scene.add(mesh);
    });
  }

  /* ---------- the ore: a jack of rounded white cylinders in smooth cast plaster ---------- */
  const ore = new THREE.Group();
  {
    // smooth cast plaster: matte, with a soft sheen at the rim; no bump map, so nothing streaks along the lathe's seams
    const plaster = new THREE.MeshPhysicalMaterial({ color: "#efeee9", roughness: 0.62, sheen: 0.35, sheenRoughness: 0.7, sheenColor: new THREE.Color("#ffffff"), clearcoat: 0.15, clearcoatRoughness: 0.6, envMapIntensity: 1.05 });
    // a cylinder whose ends are rounded over, turned on a lathe
    const R = 0.46, L = 1.55, e = 0.16, prof = [new THREE.Vector2(0, -L)];
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; prof.push(new THREE.Vector2(R - e + Math.sin(a) * e, -L + e - Math.cos(a) * e)); }
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; prof.push(new THREE.Vector2(R - e + Math.cos(a) * e, L - e + Math.sin(a) * e)); }
    prof.push(new THREE.Vector2(0, L));
    const arm = new THREE.LatheGeometry(prof, 96);
    for (const [ax, rot] of [["y", 0], ["x", Math.PI / 2], ["z", Math.PI / 2]]) {
      const m = new THREE.Mesh(arm, plaster);
      if (ax === "x") m.rotation.z = rot; if (ax === "z") m.rotation.x = rot;
      m.castShadow = m.receiveShadow = true;
      ore.add(m);
    }
    ore.rotation.set(0.5, 0.6, 0.2); ore.scale.setScalar(1.25);
    ore.position.set(0, 5.1, archZ);
    scene.add(ore);
  }

  /* ---------- glass spheres resting in the grass ---------- */
  const spheres = [];
  {
    // thin blown glass without a transmission pass (that pass re-renders the whole world every frame):
    // clear in the middle, the sky's reflection thickening toward the rim
    const mat = new THREE.MeshPhysicalMaterial({ color: "#f4f8f5", roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, transparent: true, depthWrite: false });
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>", `#include <dithering_fragment>
        float gF = pow(1. - clamp(dot(normalize(normal), normalize(vViewPosition)), 0., 1.), 2.2);
        gl_FragColor.a = mix(0.07, 0.92, gF);`);
    };
    for (const [x, z, r] of [[-8.2, 8.4, 1.0], [6.9, 4.6, 0.55], [3.4, 10.5, 0.3]]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 40), mat);
      s.position.set(x, height(x, z) + r + 0.06, z); s.userData = { y: s.position.y, p: rnd() * 6 };
      s.castShadow = true;
      spheres.push(s); scene.add(s);
    }
  }

  /* ---------- greenery: a lawn of blades, scanned clumps and shrubs on top, all in the wind ---------- */
  const keepOut = (x, z) => Math.hypot((x - POOL.x) / POOL.rx, (z - POOL.z) / POOL.rz) < 1.1 || (Math.abs(Math.abs(x) - archR) < 1.6 && Math.abs(z - archZ) < 1.5);
  const windGLSL = `
    vec3 wIp = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
    float wS = sin(uTime * 1.2 + wIp.x * 0.31 + wIp.z * 0.17) * 0.6 + sin(uTime * 2.1 + wIp.x * 0.8 - wIp.z * 0.5) * 0.25;`;
  const grass = (() => {
    const H = 0.5, g = new THREE.PlaneGeometry(0.05, H, 1, 4); g.translate(0, H / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) / H; p.setX(i, p.getX(i) * (1 - t * 0.94)); p.setZ(i, t * t * 0.08); }
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: `uniform float uTime; varying vec3 vCol; varying float vH;
        #include <common>
        #include <fog_pars_vertex>
        void main(){
          vec3 p = position; float h = clamp(p.y / ${H.toFixed(2)}, 0., 1.);
          ${windGLSL}
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.);
          wp.x += wS * h * h * 0.13; wp.z += wS * h * h * 0.06;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          vCol = instanceColor; vH = h;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec3 vCol; varying float vH;
        #include <common>
        #include <fog_pars_fragment>
        void main(){
          vec3 c = vCol * mix(0.32, 1.1, vH) + vec3(0.07, 0.06, 0.02) * vH * vH * vH;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    mat.uniforms.uTime = time;
    const N = Q.grass, mesh = new THREE.InstancedMesh(g, mat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), at = new THREE.Vector3(), c = new THREE.Color(), e = new THREE.Euler();
    let k = 0;
    while (k < N) {
      const x = (rnd() - 0.5) * 74, z = -18 + Math.pow(rnd(), 0.75) * 48;
      if (keepOut(x, z)) continue;
      const n = fbm(x * 0.12, 2, z * 0.12, 2);
      at.set(x, height(x, z) - 0.03, z);
      const sc = 0.55 + rnd() * 0.7 + n * 0.4;
      m.compose(at, q.setFromEuler(e.set(0, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.35)), s.set(1, sc, 1));
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c.setHSL(0.24 + n * 0.03 + rnd() * 0.035, 0.42 + rnd() * 0.16, 0.22 + rnd() * 0.12 + n * 0.04));
      k++;
    }
    mesh.frustumCulled = false;
    return mesh;
  })();
  scene.add(grass);

  // scanned plants share the blades' wind; tint nudges a set toward the meadow's green, sway is per set
  const leafy = (m, tint, sway) => {
    if (m.userData.leafy) return m;
    m.userData.leafy = true;
    if (tint) m.color.setRGB(...tint);
    m.transparent = false; m.depthWrite = true; m.alphaTest = 0.5; m.alphaToCoverage = true; m.side = THREE.DoubleSide; m.envMapIntensity = 0.7;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        ${windGLSL}
        float wH = max(position.y, 0.);
        transformed.x += wS * wH * wH * ${sway.toFixed(2)}; transformed.z += wS * wH * wH * ${(sway / 2).toFixed(2)};`);
    };
    m.customProgramCacheKey = () => "elapsen-leafy-" + sway;
    return m;
  };
  const scatter = (set, n, place, { tint = null, sway = 1.6, maxTris = 1e9, shadow = false } = {}) => {
    const list = parts(set, 0.001).filter((r) => (r.g.index ? r.g.index.count : r.g.attributes.position.count) / 3 <= maxTris), mats = list.map(() => []);
    for (let i = 0; i < n; i++) { const j = Math.floor(rnd() * list.length), m = place(list[j]); if (m) mats[j].push(m); }
    const out = [];
    list.forEach((r, j) => {
      if (!mats[j].length) return;
      const mesh = new THREE.InstancedMesh(r.g, leafy(r.mat, tint, sway), mats[j].length);
      mats[j].forEach((m, k) => mesh.setMatrixAt(k, m));
      mesh.receiveShadow = true; mesh.castShadow = shadow; mesh.computeBoundingSphere();
      scene.add(mesh); out.push(mesh);
    });
    return out;
  };
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler(), yUp = new THREE.Vector3(0, 1, 0);
  const onGround = (x, z, k, sink = 0.02) => { if (keepOut(x, z)) return null; return new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z) - sink, z), q.setFromEuler(e.set((rnd() - 0.5) * 0.2, rnd() * 6.28, (rnd() - 0.5) * 0.2)), s.setScalar(k)); };
  const onArch = (k, lift = 0.5) => {
    const t = tops[Math.floor(rnd() * tops.length)];
    q.setFromUnitVectors(yUp, P.copy(t.n).lerp(yUp, lift).normalize());
    q.multiply(new THREE.Quaternion().setFromAxisAngle(yUp, rnd() * 6.28));
    return new THREE.Matrix4().compose(P.copy(t.p).addScaledVector(t.n, -0.12), q, s.setScalar(k));
  };
  // cushions of leafy ground cover sit on the arch like moss, and spill down its legs
  // clustered, not a crown: a few seeds along the arch, cushions grow around them
  const seeds = Array.from({ length: 9 }, () => Math.floor(rnd() * tops.length));
  const onSeed = (k) => { const i = Math.min(tops.length - 1, Math.max(0, seeds[Math.floor(rnd() * seeds.length)] + Math.round((rnd() - 0.5) * 4))); const t = tops[i]; q.setFromUnitVectors(yUp, P.copy(t.n).lerp(yUp, 0.35).normalize()); q.multiply(new THREE.Quaternion().setFromAxisAngle(yUp, rnd() * 6.28)); return new THREE.Matrix4().compose(P.copy(t.p).addScaledVector(t.n, -0.15).add(new THREE.Vector3(0, 0, (rnd() - 0.5) * 0.6)), q, s.setScalar(k)); };
  const cushions = scatter(celSet, small ? 80 : 120, () => onSeed(5.5 + rnd() * 4.5), { tint: [1.05, 1.3, 0.85], sway: 0.5, shadow: true });
  const clumps = scatter(grassSet, Q.clumps, () => {
    if (rnd() < 0.06) return onArch(1.6 + rnd() * 1.2);
    // denser near the camera and around the rocks
    const a = rnd() * 6.28, r = 2 + Math.pow(rnd(), 0.6) * 22, x = Math.cos(a) * r * 1.4, z = archZ + 3 + Math.sin(a) * r * 0.9;
    return onGround(x, z, 1.8 + rnd() * 1.6);
  }, { tint: [0.85, 1.12, 0.72], maxTris: 1800 });
  const shrubs = scatter(shrubSet, Q.shrubs, () => {
    const side = rnd() < 0.5 ? -1 : 1, a = rnd() * 6.28, r = 1.2 + rnd() * 2.6;   // around the feet of the arch
    if (rnd() < 0.5) return onGround(side * archR + Math.cos(a) * r, archZ + Math.sin(a) * r * 0.8, 2.4 + rnd() * 1.8);
    const x = (rnd() - 0.5) * 50, z = -14 + rnd() * 34;
    return onGround(x, z, 2 + rnd() * 2);
  }, { tint: [0.85, 1.12, 0.72] });
  const ferns = scatter(fernSet, small ? 40 : 80, () => {
    const side = rnd() < 0.5 ? -1 : 1, a = rnd() * 6.28, r = 1.4 + rnd() * 2.2;
    return onGround(side * archR + Math.cos(a) * r, archZ + Math.sin(a) * r * 0.9, 2.2 + rnd() * 1.6, 0.05);
  }, { sway: 0.6, shadow: true });
  // lavender-coloured periwinkle in drifts across the meadow
  const patches = [[-12, 9, 4], [11, 7, 3.5], [-4, 14, 3], [16, 2, 3], [-18, 3, 4], [6, 15, 2.6], [-9, -6, 3], [9, -7, 3], [-7, 4, 2], [7.5, 9, 2.2]];
  const flowers = scatter(periSet, Q.flowers, () => {
    const [px, pz, pr] = patches[Math.floor(rnd() * patches.length)], a = rnd() * 6.283, r = Math.sqrt(rnd()) * pr;
    return onGround(px + Math.cos(a) * r, pz + Math.sin(a) * r, 1.4 + rnd() * 1.1);
  }, { sway: 1.2, maxTris: 1600 });

  /* ---------- the lens: render into a buffer, then depth of field ---------- */
  // on a 2x screen the pixels are already fine enough that two samples smooth every edge; 1x screens get four
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: lite ? 0 : base >= 1.5 ? 2 : 4 });
  rt.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
  // ambient occlusion from the depth buffer, at half size: the dark seams between stones and under every clump
  const aoOpts = { type: THREE.HalfFloatType, depthBuffer: false }, aoA = new THREE.WebGLRenderTarget(1, 1, aoOpts), aoB = new THREE.WebGLRenderTarget(1, 1, aoOpts);
  const KERNEL = Array.from({ length: 16 }, (_, i) => { const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, 0.15 + rnd() * 0.85).normalize(), t = i / 16; return v.multiplyScalar((0.12 + 0.88 * t * t) * (0.5 + rnd() * 0.5)); });
  const aoMat = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: rt.depthTexture }, uProj: { value: new THREE.Matrix4() }, uInv: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uRadius: { value: 0.75 }, uK: { value: KERNEL } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: `uniform sampler2D tDepth; uniform mat4 uProj, uInv; uniform vec2 uPx; uniform float uRadius; uniform vec3 uK[16]; varying vec2 vUv;
      vec3 vp(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInv * vec4(uv * 2. - 1., d * 2. - 1., 1.); return p.xyz / p.w; }
      void main(){
        if (texture2D(tDepth, vUv).x >= 0.99999) { gl_FragColor = vec4(1., 1., 1., 1.); return; }
        vec3 P = vp(vUv);
        vec3 r = vp(vUv + vec2(uPx.x, 0.)) - P, l = P - vp(vUv - vec2(uPx.x, 0.));
        vec3 u = vp(vUv + vec2(0., uPx.y)) - P, d = P - vp(vUv - vec2(0., uPx.y));
        vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        if (N.z < 0.) N = -N;
        float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        vec3 rv = vec3(cos(a), sin(a), 0.), T = normalize(rv - N * dot(rv, N)), B = cross(N, T);
        mat3 TBN = mat3(T, B, N);
        float rad = uRadius * clamp(-P.z / 14., 0.6, 2.2), occ = 0.;
        for (int i = 0; i < ${Q.ao}; i++) {
          vec3 sp = P + TBN * uK[i] * rad;
          vec4 o = uProj * vec4(sp, 1.); vec2 su = o.xy / o.w * 0.5 + 0.5;
          float sz = vp(su).z;
          // the depth buffer coarsens with distance; the bias grows with it so slopes never shade themselves into stripes
          occ += step(sp.z + (0.025 + 0.08 * (1. - abs(N.z))) * rad - 0.004 * P.z, sz) * smoothstep(0., 1., rad / abs(P.z - sz));
        }
        float ao = mix(pow(1. - occ / ${Q.ao}., 1.6), 1., smoothstep(28., 55., -P.z));   // contact shadow is a near-field thing
        gl_FragColor = vec4(ao, -P.z / 600., 0., 1.);
      }`,
    depthTest: false, depthWrite: false,
  });
  const aoBlur = new THREE.ShaderMaterial({
    uniforms: { tAO: { value: aoA.texture }, uPx: { value: new THREE.Vector2() } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    // bilateral: only neighbours at the same depth count, so a rock's shadow never leaks onto the sky behind it
    fragmentShader: `uniform sampler2D tAO; uniform vec2 uPx; varying vec2 vUv;
      void main(){
        vec2 c = texture2D(tAO, vUv).rg; float s = 0., w = 0.;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 o = texture2D(tAO, vUv + vec2(x, y) * uPx).rg;
          float k = exp(-abs(o.g - c.g) / max(c.g, 1e-4) * 40.);
          s += o.r * k; w += k;
        }
        gl_FragColor = vec4(s / w, c.g, 0., 1.);
      }`,
    depthTest: false, depthWrite: false,
  });
  const post = new THREE.ShaderMaterial({
    uniforms: { uSharp: { value: 0.3 }, tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, tAO: { value: aoB.texture }, uAO: { value: 0.9 }, uAOPx: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() }, uNear: { value: camera.near }, uFar: { value: camera.far }, uFocus: { value: 20 }, uAperture: { value: 1.6 }, uMaxR: { value: 9 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: `uniform sampler2D tColor, tDepth, tAO; uniform float uAO; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uMaxR; varying vec2 vUv;
      #include <common>
      #include <packing>
      float dist(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
      uniform vec2 uAOPx;
      float aoAt(vec2 uv, float z){
        // the four half-res texels around this pixel, weighted bilinearly and by how close their depth is: smooth, no blocks
        vec2 f = uv / uAOPx - 0.5, b0 = floor(f), t = f - b0;
        float s = 0., w = 0.;
        for (int i = 0; i < 4; i++) {
          vec2 c = vec2(i & 1, i >> 1);
          vec2 o = texture2D(tAO, (b0 + c + 0.5) * uAOPx).rg;
          vec2 bw = mix(1. - t, t, c);
          float k = bw.x * bw.y * exp(-abs(o.g * 600. - z) / max(z, 0.1) * 30.) + 1e-5;
          s += o.r * k; w += k;
        }
        return s / w;
      }
      uniform float uSharp;
      float coc(float z){ float c = (z - uFocus) / z; return c > 0. ? clamp(c * uAperture, 0., 1.) : clamp(-c * uAperture * 0.7, 0., 1.); }
      void main(){
        float z0 = dist(vUv); vec2 hp = 0.75 / uRes;
        // the depth buffer has no antialiasing; averaging the blur size over the pixel's corners keeps silhouettes from stepping
        float c0 = (coc(z0) * 2. + coc(dist(vUv + hp)) + coc(dist(vUv - hp)) + coc(dist(vUv + vec2(hp.x, -hp.y))) + coc(dist(vUv - vec2(hp.x, -hp.y)))) / 6.;
        // a blurred thing in front spills over what is behind it, as through a real lens: borrow its blur size
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398 + 0.39;
          float z = dist(vUv + vec2(cos(a), sin(a)) * uMaxR * 0.55 / uRes);
          if (z < z0 - 0.2) c0 = max(c0, coc(z) * 0.8);
        }
        vec3 acc = texture2D(tColor, vUv).rgb; float wsum = 1.;
        for (int i = 0; i < ${Q.taps}; i++) {
          float fi = float(i) + 0.5, r = sqrt(fi / ${Q.taps}.), a = fi * 2.39996;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r * c0 * uMaxR / uRes;
          float w = mix(0.08, 1., smoothstep(0., 1., coc(dist(uv)) * 2.5));
          acc += texture2D(tColor, uv).rgb * w; wsum += w;
        }
        // occlusion once per pixel: under the blur it is already as soft as the blur itself
        // and it fades where the lens blurs: a sharp contact shadow laid over a soft image is what draws stairs
        float occl = mix(1., aoAt(vUv, z0), uAO * (1. - smoothstep(0.08, 0.4, c0)));
        vec3 col = acc / wsum;
        // sharpen what is in focus: a small unsharp mask, faded out wherever the lens blurs
        vec2 px = 1. / uRes; vec3 c = texture2D(tColor, vUv).rgb;
        vec3 n4 = texture2D(tColor, vUv + vec2(px.x, 0.)).rgb + texture2D(tColor, vUv - vec2(px.x, 0.)).rgb + texture2D(tColor, vUv + vec2(0., px.y)).rgb + texture2D(tColor, vUv - vec2(0., px.y)).rgb;
        col = max(col + (c - n4 * 0.25) * uSharp * (1. - smoothstep(0.02, 0.12, c0)), 0.) * occl;
        vec2 q = vUv - 0.5; col *= mix(1., 0.9, smoothstep(0.35, 0.95, length(q * vec2(1.1, 1.3))));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // a whisper of noise after the 8-bit conversion point, so the soft sky never steps into bands
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.;
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post); quad.frustumCulled = false;
  const postScene = new THREE.Scene(); postScene.add(quad);
  const runPass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(postScene, postCam); };
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /* ---------- the camera: one shot per section ---------- */
  const SHOTS = [
    { p: [-3.4, 2.5, 21.5], t: [-3.8, 4.8, -2], fov: 34 },        // 0 hero: the arch, the ore inside it
    { p: [11, 3.3, 13], t: [-2.4, 4.7, -2], fov: 34 },         // 1 swing right, the arch moves left
    { p: [2.5, 5.6, 4.4], t: [2.55, 5.05, -2], fov: 36 },      // 2 close on the ore, left of frame
    { p: [-0.5, 1.0, 15.5], t: [0, 6.4, -4], fov: 38 },        // 3 low, looking up through the arch
    { p: [-8, 4.3, 27], t: [0, 4.1, -2], fov: 32 },            // 4 wide
  ];
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // smootherstep between shots so the camera eases out of one and into the next with no corner
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function shotAt(x) {
    const i = Math.max(0, Math.min(SHOTS.length - 2, Math.floor(x))), t = ease(Math.max(0, Math.min(1, x - i)));
    const a = SHOTS[i], b = SHOTS[i + 1];
    return { p: lerp3(a.p, b.p, t), t: lerp3(a.t, b.t, t), fov: a.fov + (b.fov - a.fov) * t };
  }
  let anchors = [];
  function measure() {
    anchors = [...document.querySelectorAll("[data-shot]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { at: r.top + scrollY + r.height / 2 - innerHeight / 2, shot: Number(el.dataset.shot) };
    }).sort((a, b) => a.at - b.at);
  }
  function target() {
    if (!anchors.length) return 0;
    const y = scrollY;
    if (y <= anchors[0].at) return anchors[0].shot;
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1], b = anchors[i];
      if (y <= b.at) return a.shot + (b.shot - a.shot) * ((y - a.at) / Math.max(1, b.at - a.at));
    }
    return anchors[anchors.length - 1].shot;
  }
  const covers = [...document.querySelectorAll("[data-cover]")];
  const covered = () => covers.some((el) => { const r = el.getBoundingClientRect(); return r.top <= 0 && r.bottom >= innerHeight; });

  let shot = still ? Number(cv.dataset.shot || 0) : target(), vel = 0, mx = 0, my = 0, px = 0, py = 0, intro = still || reduce ? 1 : 0;
  addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });

  const look = new THREE.Vector3();
  function place(dt) {
    // a critically damped spring follows the scroll: no overshoot, no step when the wheel stops
    if (!still) { const w = 4.2, x = target() - shot; vel += (w * w * x - 2 * w * vel) * dt; shot += vel * dt; }
    px += (mx - px) * (1 - Math.exp(-dt * 2)); py += (my - py) * (1 - Math.exp(-dt * 2));
    const s = shotAt(shot), k = Math.pow(1 - intro, 3);
    const aspect = camera.aspect, back = aspect < 1 ? 1 + (1 - aspect) * 1.1 : 1;   // portrait screens step back
    const sx = aspect < 1 ? 0.15 : 1;                                                // and keep the subject centred
    s.p[0] *= sx; s.t[0] *= sx;
    camera.position.set(
      s.t[0] + (s.p[0] - s.t[0]) * back + px * 0.9 - k * 3,
      s.t[1] + (s.p[1] - s.t[1]) * back - py * 0.45 + k * 6,
      s.t[2] + (s.p[2] - s.t[2]) * back + k * 26);
    look.set(s.t[0] + px * 0.3, s.t[1] + k * 2, s.t[2]);
    camera.lookAt(look);
    camera.fov = s.fov + (aspect < 1 ? 6 : 0) + k * 6;
    camera.updateProjectionMatrix();
    post.uniforms.uFocus.value = camera.position.distanceTo(ore.position);
  }

  function resize() {
    const w = cv.clientWidth, h = cv.clientHeight, d = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    rt.setSize(Math.round(w * d), Math.round(h * d));
    const hw = Math.round(w * d / 2), hh = Math.round(h * d / 2);
    aoA.setSize(hw, hh); aoB.setSize(hw, hh);
    aoMat.uniforms.uPx.value.set(1 / (w * d), 1 / (h * d)); aoBlur.uniforms.uPx.value.set(1 / hw, 1 / hh); post.uniforms.uAOPx.value.set(1 / hw, 1 / hh);
    post.uniforms.uRes.value.set(w * d, h * d);
    post.uniforms.uMaxR.value = 9 * d;
    post.uniforms.uSharp.value = d < (devicePixelRatio || 1) - 0.05 ? 0.45 : 0.25;   // a little more when the browser will upscale; too much draws stairs on edges
    camera.aspect = w / h; camera.updateProjectionMatrix();
    measure();
  }

  // the mirror pass skips the small greenery
  const skip = [grass, ...clumps, ...shrubs, ...flowers, ...ferns];
  const before = pool.onBeforeRender;
  // and runs every other frame: a ripple-blurred reflection one frame old is invisible
  let mirror = 0;
  pool.onBeforeRender = function (...a) { if ((mirror++ & 1) && !still) return; for (const m of skip) m.visible = false; before.apply(this, a); for (const m of skip) m.visible = true; };

  let tick = 0;
  function draw(dt) {
    time.value += dt;
    if ((tick++ & 3) === 0 || dt === 0) renderer.shadowMap.needsUpdate = true;   // only the ore and the spheres move, slowly
    if (!reduce) {
      ore.rotation.y += dt * 0.22;
      ore.rotation.x = 0.5 + Math.sin(time.value * 0.31) * 0.12 + shot * 0.3;
      ore.position.y = 5.1 + Math.sin(time.value * 0.8) * 0.16;
      for (const s of spheres) s.position.y = s.userData.y + Math.sin(time.value * 0.9 + s.userData.p) * 0.1;
    }
    place(dt);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    aoMat.uniforms.uProj.value.copy(camera.projectionMatrix); aoMat.uniforms.uInv.value.copy(camera.projectionMatrixInverse);
    runPass(aoMat, aoA); runPass(aoBlur, aoB); runPass(post, null);
  }

  let last = performance.now(), visible = !document.hidden, ema = 16.7, changed = performance.now(), thinned = false;
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; last = performance.now(); });
  addEventListener("resize", () => { base = fit(); scale = Math.min(scale, base); renderer.setPixelRatio(scale); resize(); if (still) draw(0); });
  addEventListener("load", measure);
  new ResizeObserver(measure).observe(document.body);
  resize();

  // while nothing is being scrolled or pointed at, only the wind and the ore move: half rate is enough for that
  const busy = () => intro < 1 || Math.abs(vel) > 0.003 || Math.abs(target() - shot) > 0.002 || Math.abs(mx - px) > 0.004 || Math.abs(my - py) > 0.004;
  let skipped = false, slot = 0;
  function loop(now) {
    if (lost) return;
    requestAnimationFrame(loop);
    if (!visible) { last = now; return; }
    // the world draws at most 60 times a second: on a 120 Hz screen the page still scrolls at 120,
    // but asking the GPU for every one of those frames backs it up and the whole page stutters
    if (now - slot < 15) return;
    slot = now;
    const active = busy();
    if (!active && !skipped) { skipped = true; return; }
    skipped = false;
    const raw = now - last, dt = Math.min(0.05, raw / 1000); last = now;
    if (intro < 1) intro = Math.min(1, intro + dt / 2.8);
    if (covered()) return;
    draw(dt);
    if (active) govern(now, raw); else changed = Math.max(changed, now - 2000);
  }

  // a governor keeps the frame near 60: a slow stretch first thins the meadow, then lowers the buffer in small steps
  // (never below 70% of the budget); a long calm stretch steps it back up. Changes are rare, a resize costs a frame.
  function govern(now, raw) {
    if (raw > 0 && raw < 200) ema += (raw - ema) * 0.06;
    if (now - changed < 2500) return;
    if (ema > 20.5) {
      if (!thinned) { thinned = true; grass.count = Math.floor(grass.count / 2); for (const m of [...clumps, ...shrubs, ...flowers]) m.count = Math.floor(m.count / 2); }
      else if (scale > base * 0.72) { scale = Math.max(base * 0.7, scale * 0.86); renderer.setPixelRatio(scale); resize(); }
      changed = now; ema = 16.7;
    } else if (ema < 17.4 && scale < base - 0.01 && now - changed > 9000) {
      scale = Math.min(base, scale * 1.1); renderer.setPixelRatio(scale); resize(); changed = now;
    }
  }

  await renderer.compileAsync(scene, camera);
  if (still) {
    draw(0);
    requestAnimationFrame(() => { draw(0); document.documentElement.classList.add("world-on"); store?.setItem(KEY, "ok"); });
  } else {
    requestAnimationFrame((t) => { last = t; document.documentElement.classList.add("world-on"); loop(t); });
    setTimeout(() => { if (!lost) store?.setItem(KEY, "ok"); }, 4000);
  }
  window.ELAPSEN_WORLD = { measure };
}
