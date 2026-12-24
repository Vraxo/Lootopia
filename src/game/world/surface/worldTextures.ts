import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * Tiling PBR surface sets authored in scripts/build-world and shipped as KTX2/Basis.
 * Per set: `_a` albedo.rgb + height.a (sRGB), `_n` tangent normal as XXXY (linear),
 * `_r` roughness.rgb + ambient occlusion.a (linear).
 */
export type SurfaceName =
  | 'grass'
  | 'forest'
  | 'dirt'
  | 'gravel'
  | 'rock'
  | 'sand'
  | 'snow'
  | 'asphalt'
  | 'bark_oak'
  | 'bark_birch'
  | 'bark_pine'
  | 'wood'
  | 'paint'
  | 'shingles'
  | 'fieldstone'
  | 'brick'
  | 'foliage';

/** Layer order inside the terrain texture arrays (mirrored in the terrain shader). */
export const TERRAIN_LAYERS: ReadonlyArray<SurfaceName> = [
  'grass',
  'forest',
  'dirt',
  'gravel',
  'rock',
  'sand',
  'snow',
];

export interface SurfaceMaps {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  orm: THREE.Texture;
}

export interface TerrainArrays {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  orm: THREE.Texture;
}

const surfaceListeners = new Map<SurfaceName, Array<(maps: SurfaceMaps) => void>>();
const loadedSurfaces = new Map<SurfaceName, SurfaceMaps>();

/** Runs `apply` as soon as the named surface is available (immediately when already loaded). */
export function onSurface(name: SurfaceName, apply: (maps: SurfaceMaps) => void) {
  const ready = loadedSurfaces.get(name);
  if (ready) {
    apply(ready);
    return;
  }
  const list = surfaceListeners.get(name) ?? [];
  list.push(apply);
  surfaceListeners.set(name, list);
}

/** Uniform slots shared by the terrain shader; filled once the arrays are assembled. */
export const terrainArrayUniforms = {
  uTerrainAlbedo: { value: null as THREE.Texture | null },
  uTerrainNormal: { value: null as THREE.Texture | null },
  uTerrainOrm: { value: null as THREE.Texture | null },
};

export const cloudTexture = { value: null as THREE.Texture | null };

type MipLevel = { data: Uint8Array; width: number; height: number };

/** Packs same-size transcoded textures into one GPU texture array (single sampler). */
function assembleArray(layers: THREE.Texture[], srgb: boolean): THREE.Texture {
  const first = layers[0] as THREE.CompressedTexture;
  const levels = first.mipmaps as unknown as MipLevel[];
  const mipmaps = levels.map((level, m) => {
    const data = new Uint8Array(level.data.byteLength * layers.length);
    layers.forEach((layer, i) => {
      const mip = (layer.mipmaps as unknown as MipLevel[])[m];
      data.set(
        new Uint8Array(mip.data.buffer, mip.data.byteOffset, mip.data.byteLength),
        i * level.data.byteLength,
      );
    });
    return { data, width: level.width, height: level.height };
  });
  const array = new THREE.CompressedArrayTexture(
    mipmaps as unknown as ImageData[],
    levels[0].width,
    levels[0].height,
    layers.length,
    first.format,
    first.type,
  );
  array.wrapS = THREE.RepeatWrapping;
  array.wrapT = THREE.RepeatWrapping;
  array.minFilter = THREE.LinearMipmapLinearFilter;
  array.magFilter = THREE.LinearFilter;
  array.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  array.needsUpdate = true;
  return array;
}

let loading: Promise<void> | null = null;

/** Loads every world surface once and binds it to the materials that asked for it. */
export function loadWorldTextures(
  renderer: THREE.WebGLRenderer,
  basePath = './assets/world/tex/',
  transcoderPath = './basis/',
): Promise<void> {
  if (loading) return loading;
  const loader = new KTX2Loader().setTranscoderPath(transcoderPath).detectSupport(renderer);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const load = async (file: string, srgb: boolean, aniso: number) => {
    const tex = await loader.loadAsync(`${basePath}${file}.ktx2`);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(aniso, maxAniso);
    tex.needsUpdate = true;
    return tex;
  };

  const loadSurface = async (name: SurfaceName) => {
    const [albedo, normal, orm] = await Promise.all([
      load(`${name}_a`, true, 8),
      load(`${name}_n`, false, 4),
      load(`${name}_r`, false, 4),
    ]);
    if (name === 'foliage') {
      for (const t of [albedo, normal, orm]) {
        t.wrapS = THREE.ClampToEdgeWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
      }
    }
    // Painted boards are authored with horizontal grain; geometry expects it along v.
    if (name === 'paint') for (const t of [albedo, normal, orm]) t.rotation = Math.PI / 2;
    const maps = { albedo, normal, orm };
    loadedSurfaces.set(name, maps);
    surfaceListeners.get(name)?.forEach((apply) => apply(maps));
    surfaceListeners.delete(name);
    return maps;
  };

  loading = (async () => {
    const structure: SurfaceName[] = [
      'asphalt',
      'bark_oak',
      'bark_birch',
      'bark_pine',
      'wood',
      'paint',
      'shingles',
      'fieldstone',
      'brick',
      'foliage',
    ];
    const [terrain, clouds] = await Promise.all([
      Promise.all(TERRAIN_LAYERS.map(loadSurface)),
      load('clouds_l', false, 1),
      ...structure.map(loadSurface),
    ]);
    clouds.wrapT = THREE.ClampToEdgeWrapping;
    cloudTexture.value = clouds;
    const arrays: TerrainArrays = {
      albedo: assembleArray(
        terrain.map((t) => t.albedo),
        true,
      ),
      normal: assembleArray(
        terrain.map((t) => t.normal),
        false,
      ),
      orm: assembleArray(
        terrain.map((t) => t.orm),
        false,
      ),
    };
    arrays.albedo.anisotropy = Math.min(8, maxAniso);
    arrays.normal.anisotropy = Math.min(4, maxAniso);
    terrainArrayUniforms.uTerrainAlbedo.value = arrays.albedo;
    terrainArrayUniforms.uTerrainNormal.value = arrays.normal;
    terrainArrayUniforms.uTerrainOrm.value = arrays.orm;
    loader.dispose();
  })();
  return loading;
}
