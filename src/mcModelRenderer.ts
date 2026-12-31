export interface ModelRotation { origin: [number, number, number]; axis: string; angle: number; }
export interface ModelFace { uv?: [number, number, number, number]; texture: string; rotation?: number; tintindex?: number | null; }
export interface ModelElement { from: [number, number, number]; to: [number, number, number]; rotation?: ModelRotation | null; faces: Record<string, ModelFace>; }
export interface ResolvedBlockModel { textures: Record<string, string>; elements: ModelElement[]; }
export interface McIconAssetsPayload { available: boolean; source_version: string | null; models: Record<string, ResolvedBlockModel>; textures: Record<string, string>; }
export interface DecodedTex { w: number; h: number; data: Uint8ClampedArray; }

type V3 = [number, number, number];

export async function decodeTexturePixels(dataUrl: string, fullAtlas = false): Promise<DecodedTex> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const el = new window.Image();
    el.onload = () => res(el); el.onerror = () => rej(new Error("img")); el.src = dataUrl;
  });
  const w = img.width || 16;
  const h = !fullAtlas && img.height > w && img.height % w === 0 ? w : (img.height || 16);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d")!; ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

function rotAxis(v: V3, axis: string, deg: number, org: V3): V3 {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const x = v[0] - org[0], y = v[1] - org[1], z = v[2] - org[2];
  if (axis === "x") return [x + org[0], y * c - z * s + org[1], y * s + z * c + org[2]];
  if (axis === "y") return [x * c + z * s + org[0], y + org[1], -x * s + z * c + org[2]];
  return [x * c - y * s + org[0], x * s + y * c + org[1], z + org[2]];
}
const YAW_RAD = (135 * Math.PI) / 180, CY = Math.cos(YAW_RAD), SY = Math.sin(YAW_RAD);
const PITCH_RAD = (30 * Math.PI) / 180, CP = Math.cos(PITCH_RAD), SP = Math.sin(PITCH_RAD);

function toCam(v: V3): V3 {
  const x = v[0] - 8, y = v[1] - 8, z = v[2] - 8;
  const x1 = x * CY + z * SY, z1 = -x * SY + z * CY;
  return [x1, y * CP - z1 * SP, y * SP + z1 * CP];
}
function rotNorm(n: V3, rot?: ModelRotation | null): V3 {
  if (!rot) return n;
  return rotAxis(n, rot.axis, rot.angle, [0, 0, 0]);
}
function defaultUv(dir: string, f: V3, t: V3): [number, number, number, number] {
  if (dir === "north" || dir === "south") return [f[0], 16 - t[1], t[0], 16 - f[1]];
  if (dir === "west" || dir === "east") return [f[2], 16 - t[1], t[2], 16 - f[1]];
  return [f[0], f[2], t[0], t[2]];
}
function faceCorners(dir: string, f: V3, t: V3): { verts: [V3, V3, V3, V3]; norm: V3 } {
  const [fx, fy, fz] = f, [tx, ty, tz] = t;
  switch (dir) {
    case "north": return { verts: [[tx,ty,fz],[fx,ty,fz],[fx,fy,fz],[tx,fy,fz]], norm: [0,0,-1] };
    case "south": return { verts: [[fx,ty,tz],[tx,ty,tz],[tx,fy,tz],[fx,fy,tz]], norm: [0,0,1] };
    case "west": return { verts: [[fx,ty,fz],[fx,ty,tz],[fx,fy,tz],[fx,fy,fz]], norm: [-1,0,0] };
    case "east": return { verts: [[tx,ty,tz],[tx,ty,fz],[tx,fy,fz],[tx,fy,tz]], norm: [1,0,0] };
    case "up": return { verts: [[fx,ty,fz],[tx,ty,fz],[tx,ty,tz],[fx,ty,tz]], norm: [0,1,0] };
    default: return { verts: [[fx,fy,tz],[tx,fy,tz],[tx,fy,fz],[fx,fy,fz]], norm: [0,-1,0] };
  }
}

export function renderBlockModelIso(model: ResolvedBlockModel, texMap: Record<string, DecodedTex>, tint: [number, number, number] = [121, 192, 90]): string {
  const S = 64, SCALE = 2.15, CX = 32, CY_OFF = 32;
  const out = new Uint8ClampedArray(S * S * 4);
  const zbuf = new Float32Array(S * S).fill(-Infinity);

  const drawTri = (p0: V3, p1: V3, p2: V3, uv0: [number, number], uv1: [number, number], uv2: [number, number], tex: DecodedTex, shade: number, tinted: boolean) => {
    const sx0 = p0[0] * SCALE + CX, sy0 = -p0[1] * SCALE + CY_OFF;
    const sx1 = p1[0] * SCALE + CX, sy1 = -p1[1] * SCALE + CY_OFF;
    const sx2 = p2[0] * SCALE + CX, sy2 = -p2[1] * SCALE + CY_OFF;
    const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area) < 1e-4) return;
    const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
    const maxX = Math.min(S - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
    const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
    const maxY = Math.min(S - 1, Math.ceil(Math.max(sy0, sy1, sy2)));
    const tr = tinted ? tint[0] / 255 : 1, tg = tinted ? tint[1] / 255 : 1, tb = tinted ? tint[2] / 255 : 1;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((sx1 - px) * (sy2 - py) - (sy1 - py) * (sx2 - px)) / area;
        const w1 = ((sx2 - px) * (sy0 - py) - (sy2 - py) * (sx0 - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
        const idx = y * S + x;
        if (z <= zbuf[idx]) continue;
        const u = w0 * uv0[0] + w1 * uv1[0] + w2 * uv2[0];
        const v = w0 * uv0[1] + w1 * uv1[1] + w2 * uv2[1];
        const tx = Math.max(0, Math.min(tex.w - 1, Math.floor((u / 16) * tex.w)));
        const ty = Math.max(0, Math.min(tex.h - 1, Math.floor((v / 16) * tex.h)));
        const ti = (ty * tex.w + tx) * 4;
        const a = tex.data[ti + 3];
        if (a < 16) continue;
        zbuf[idx] = z;
        const oi = idx * 4;
        out[oi] = Math.round(tex.data[ti] * tr * shade);
        out[oi + 1] = Math.round(tex.data[ti + 1] * tg * shade);
        out[oi + 2] = Math.round(tex.data[ti + 2] * tb * shade);
        out[oi + 3] = a;
      }
    }
  };

  for (const el of model.elements) {
    for (const [dir, face] of Object.entries(el.faces)) {
      const tex = texMap[face.texture];
      if (!tex) continue;
      const { verts, norm } = faceCorners(dir, el.from, el.to);
      const wn = rotNorm(norm, el.rotation);
      const cn = toCam([wn[0] + 8, wn[1] + 8, wn[2] + 8]);
      if (cn[2] <= 0.001) continue;
      const yawX = wn[0] * CY + wn[2] * SY;
      const shade = wn[1] >= 0.55 ? 1.0 : wn[1] <= -0.55 ? 0.5 : (yawX < 0 ? 0.8 : 0.6);
      const camVerts = verts.map(v => toCam(el.rotation ? rotAxis(v, el.rotation.axis, el.rotation.angle, el.rotation.origin) : v)) as [V3, V3, V3, V3];
      const [u0, v0, u1, v1] = face.uv ?? defaultUv(dir, el.from, el.to);
      let uvs: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const steps = (((face.rotation ?? 0) / 90) % 4 + 4) % 4;
      for (let s = 0; s < steps; s++) uvs = [uvs[3], uvs[0], uvs[1], uvs[2]];
      const tinted = face.tintindex != null;
      drawTri(camVerts[0], camVerts[1], camVerts[2], uvs[0], uvs[1], uvs[2], tex, shade, tinted);
      drawTri(camVerts[0], camVerts[2], camVerts[3], uvs[0], uvs[2], uvs[3], tex, shade, tinted);
    }
  }

  const canvas = document.createElement("canvas"); canvas.width = S; canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(out, S, S), 0, 0);
  return canvas.toDataURL("image/png");
}

export function renderItemIcon(tex: DecodedTex): string {
  const c = document.createElement("canvas"); c.width = tex.w; c.height = tex.h;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(tex.data), tex.w, tex.h), 0, 0);
  const out = document.createElement("canvas"); out.width = 64; out.height = 64;
  const ctx = out.getContext("2d")!; ctx.imageSmoothingEnabled = false;
  const s = Math.min(tex.w, tex.h);
  ctx.drawImage(c, 0, 0, s, s, 6, 6, 52, 52);
  return out.toDataURL("image/png");
}

export function buildCreeperModel(): ResolvedBlockModel {
  const t = "entity/creeper/creeper";
  return { textures: {}, elements: [{ from: [0,0,0], to: [16,16,16], faces: { up: { uv: [2,0,4,4], texture: t }, north: { uv: [2,4,4,8], texture: t }, west: { uv: [0,4,2,8], texture: t } } }] };
}
export function buildChestModel(): ResolvedBlockModel {
  const t = "entity/chest/normal";
  return { textures: {}, elements: [
    { from: [1,0,1], to: [15,10,15], faces: { north: { uv: [3.5,8.25,7,10.75], texture: t }, west: { uv: [0,8.25,3.5,10.75], texture: t } } },
    { from: [1,9,1], to: [15,14,15], faces: { up: { uv: [3.5,0,7,3.5], texture: t }, north: { uv: [3.5,3.5,7,4.75], texture: t }, west: { uv: [0,3.5,3.5,4.75], texture: t } } },
    { from: [7,7,0], to: [9,11,1], faces: { up: { uv: [0.25,0,0.75,0.25], texture: t }, north: { uv: [0.25,0.25,0.75,1.25], texture: t }, west: { uv: [0,0.25,0.25,1.25], texture: t } } }
  ] };
}

export function makeFallbackSvgDataUrl(topHex: string, leftHex: string, rightHex: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><polygon points="32,8 54,19 32,30 10,19" fill="${topHex}"/><polygon points="10,19 32,30 32,56 10,45" fill="${leftHex}"/><polygon points="54,19 54,45 32,56 32,30" fill="${rightHex}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
