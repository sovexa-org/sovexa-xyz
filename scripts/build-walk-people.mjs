// Rebuilds public/walk/models/people/sam.glb from Innerscene's CC0
// "Locomotion Collection – Sam" GLB. Not part of the site build; needs
// (outside package.json): npm i @gltf-transform/core @gltf-transform/extensions
//   @gltf-transform/functions meshoptimizer sharp
// Usage: node scripts/build-walk-people.mjs <source.glb> <out.glb> [lodOut]
// Optimise Sam (Innerscene, CC0) for the lane: drop unseen parts, merge by
// material, cull skin under clothes, add a simplified LOD, webp textures, quantize.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, resample, textureCompress, joinPrimitives, simplifyPrimitive, weldPrimitive, compactPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

const [src, out, lodOut] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'sharp': sharp });
const doc = await io.read(src);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const nodeByMesh = (name) => root.listNodes().find((n) => n.getMesh()?.getName() === name);

// ---- drop the teeth, the held phone, unused clips
for (const name of ['teeth_base', 'Original held accessory']) { const n = nodeByMesh(name); n.getMesh().dispose(); n.dispose(); }
const KEEP = ['Idle_Standing', 'Walk_Relaxed', 'Walk_Brisk', 'Walk_Carry'];
for (const a of root.listAnimations()) if (!KEEP.includes(a.getName())) a.dispose();

const acc = (arr, type, normalized = false) => doc.createAccessor().setArray(arr).setType(type).setNormalized(normalized).setBuffer(buffer);
const fill = (prim, name, type, values) => {
  const n = prim.getAttribute('POSITION').getCount();
  const k = values.length;
  const Arr = name === '_PART' ? Uint8Array : Float32Array;
  const a = new Arr(n * k);
  for (let i = 0; i < n; i++) a.set(values, i * k);
  prim.setAttribute(name, acc(a, type, name === '_PART'));
};

// ---- clothes: top, bottom, ankle linings and the scalp roots in one draw, a
// part mask (_PART: r top, g bottom, b lining, a scalp) picks the colour.
const suit = nodeByMesh('male_casualsuit02');
const [top, bottom] = suit.getMesh().listPrimitives();
const clothMat = top.getMaterial();
clothMat.setName('clothes');
fill(top, '_PART', 'VEC4', [255, 0, 0, 0]);
fill(bottom, '_PART', 'VEC4', [0, 255, 0, 0]);
const extra = [];
for (const name of ['Ankle lining l', 'Ankle lining r', 'Hairline | fine scalp roots']) {
  const n = nodeByMesh(name);
  const p = n.getMesh().listPrimitives()[0];
  if (p.getAttribute('TEXCOORD_0')) p.getAttribute('TEXCOORD_0').dispose();
  fill(p, 'TEXCOORD_0', 'VEC2', [0.002, 0.002]);
  fill(p, '_PART', 'VEC4', name.startsWith('Ankle') ? [0, 0, 255, 0] : [0, 0, 0, 255]);
  extra.push([n, p]);
}
for (const q of [bottom, ...extra.map((e) => e[1])]) q.setMaterial(clothMat);
const clothes = joinPrimitives([top, bottom, ...extra.map((e) => e[1])]);
clothes.setMaterial(clothMat);
const clothMesh = doc.createMesh('clothes').addPrimitive(clothes);
suit.setMesh(clothMesh).setName('clothes');
for (const [n] of extra) { n.getMesh().dispose(); n.dispose(); }

// ---- eyebrows and eyelashes on one atlas (brows left half, lashes right half)
const brows = nodeByMesh('eyebrow001');
const lashes = nodeByMesh('eyelashes01');
const bp = brows.getMesh().listPrimitives()[0];
const lp = lashes.getMesh().listPrimitives()[0];
const remapU = (p, off) => {
  const uv = p.getAttribute('TEXCOORD_0').clone();
  const a = uv.getArray();
  for (let i = 0; i < a.length; i += 2) a[i] = off + Math.min(Math.max(a[i], 0), 1) * 0.5;
  p.setAttribute('TEXCOORD_0', uv);
};
remapU(bp, 0); remapU(lp, 0.5);
const browMat = bp.getMaterial();
const lashImg = lp.getMaterial().getBaseColorTexture().getImage();
const browTex = browMat.getBaseColorTexture();
const atlas = await sharp({ create: { width: 1024, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: Buffer.from(browTex.getImage()), left: 0, top: 0 }, { input: Buffer.from(lashImg), left: 512, top: 0 }]).png().toBuffer();
browTex.setImage(new Uint8Array(atlas)).setName('brows_lashes');
browMat.setName('brows');
lp.setMaterial(browMat);
const bl = joinPrimitives([bp, lp]);
bl.setMaterial(browMat);
brows.setMesh(doc.createMesh('brows').addPrimitive(bl)).setName('brows');
lashes.getMesh().dispose(); lashes.dispose();

// ---- cull skin hidden under clothes and shoes (rays along the vertex normal)
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const toThree = (prim) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(prim.getAttribute('POSITION').getArray()), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(prim.getIndices().getArray()), 1));
  return g;
};
const shoesNode = nodeByMesh('shoes01');
const coverGeo = [clothes, shoesNode.getMesh().listPrimitives()[0]].map(toThree);
const merged = new THREE.BufferGeometry();
{
  let n = 0, t = 0;
  for (const g of coverGeo) { n += g.attributes.position.count; t += g.index.count; }
  const pos = new Float32Array(n * 3); const idx = new Uint32Array(t);
  let vo = 0, io2 = 0;
  for (const g of coverGeo) { pos.set(g.attributes.position.array, vo * 3); for (let i = 0; i < g.index.count; i++) idx[io2 + i] = g.index.array[i] + vo; vo += g.attributes.position.count; io2 += g.index.count; }
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3)); merged.setIndex(new THREE.BufferAttribute(idx, 1));
}
merged.boundsTree = new MeshBVH(merged);
const cover = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const bodyNode = nodeByMesh('base');
bodyNode.setName('body');
const body = bodyNode.getMesh().listPrimitives()[0];
bodyNode.getMesh().setName('body');
{
  const P = body.getAttribute('POSITION').getArray();
  const N = body.getAttribute('NORMAL').getArray();
  const nv = P.length / 3;
  const covered = new Uint8Array(nv);
  const ray = new THREE.Raycaster();
  ray.firstHitOnly = true;
  const o = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < nv; i++) {
    if (P[i * 3 + 1] > 1.47) continue; // keep neck, head
    d.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).normalize();
    o.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).addScaledVector(d, -0.004);
    ray.set(o, d); ray.far = 0.075;
    const hit = ray.intersectObject(cover).length > 0;
    // and sideways rays too: a skin vertex counts as covered only if it is enclosed
    if (!hit) continue;
    covered[i] = 1;
  }
  // erode once: keep a ring of skin next to any visible skin (cuffs, collar)
  const I = body.getIndices().getArray();
  const keep = [];
  const visibleNear = new Uint8Array(nv);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!covered[a] || !covered[b] || !covered[c]) { visibleNear[a] = visibleNear[b] = visibleNear[c] = 1; }
  }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const hidden = covered[a] && covered[b] && covered[c] && !visibleNear[a] && !visibleNear[b] && !visibleNear[c];
    if (!hidden) keep.push(a, b, c);
  }
  console.log('body tris', I.length / 3, '->', keep.length / 3);
  body.setIndices(acc(new Uint32Array(keep), 'SCALAR'));
  compactPrimitive(body);
}

// ---- LOD0: the head and hands are densely subdivided; thin them where it does not show.
await MeshoptSimplifier.ready;
for (const [prim, ratio] of [[body, 0.4], [clothes, 0.62]]) {
  weldPrimitive(prim);
  simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.0012, lockBorder: false });
}

// ---- LOD1: simplified copies on the same skin
const parent = bodyNode.getParentNode();
const skin = bodyNode.getSkin();
const RENAME = { 'low-poly': ['eyes', 'eyes'], short01: ['hair', 'hair'], shoes01: ['shoes', 'shoes'], body: ['body', 'skin'] };
for (const n of root.listNodes()) {
  const r = RENAME[n.getMesh()?.getName()];
  if (!r) continue;
  n.setName(r[0]); n.getMesh().setName(r[0]);
  n.getMesh().listPrimitives()[0].getMaterial().setName(r[1]);
}
const lodSpec = { body: 0.38, clothes: 0.45, hair: 0.5, shoes: 0.4 };
for (const n of [...root.listNodes()]) {
  const mesh = n.getMesh();
  if (!mesh) continue;
  const name = mesh.getName();
  n.setName(name);
  if (!lodSpec[name]) continue;
  const lodMesh = doc.createMesh(name + '_lod1');
  for (const p of mesh.listPrimitives()) {
    const q = p.clone();
    const ratio = lodSpec[name];
    if (ratio) {
      weldPrimitive(q);
      simplifyPrimitive(q, { simplifier: MeshoptSimplifier, ratio, error: 0.006, lockBorder: false });
    }
    lodMesh.addPrimitive(q);
  }
  const ln = doc.createNode(name + '_lod1').setMesh(lodMesh).setSkin(skin);
  parent.addChild(ln);
}
await MeshoptSimplifier.ready;

await doc.transform(
  resample({ tolerance: 1e-4 }),
  prune({ keepAttributes: true }),
  dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', pattern: /middleage|short01_diffuse/, resize: [1024, 1024], quality: 88 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', pattern: /casualsuit02_normal/, resize: [1024, 1024], quality: 90 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', pattern: /shoes01/, resize: [512, 512], quality: 85 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', pattern: /brows_lashes/, resize: [512, 256], quality: 90 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', pattern: /brown_eye|7db66/, resize: [256, 256], quality: 85 }),
  quantize({ pattern: /^(NORMAL|TEXCOORD_0|JOINTS_0|WEIGHTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }),
);
for (const n of root.listNodes()) if (n.getMesh()) {
  const t = n.getMesh().listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  console.log('mesh', n.getName(), t, n.getMesh().listPrimitives().map((p) => p.getMaterial()?.getName()));
}
for (const t of root.listTextures()) console.log('tex', t.getName(), t.getMimeType(), t.getSize(), t.getImage().byteLength);
await io.write(out, doc);
