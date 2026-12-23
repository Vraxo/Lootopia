import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export interface WorldAssetEntry {
  url: string;
  /** Optional world position override when placing standalone modular kit pieces. */
  position?: [number, number, number];
  rotationY?: number;
  scale?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Optional baked Cycles GI lightmap (bound to UV2 / `uv1` in Three.js r152+). */
  lightMap?: string;
  lightMapIntensity?: number;
  /** Optional baked ambient occlusion map (bound to UV2 / `uv1`). */
  aoMap?: string;
  aoMapIntensity?: number;
}

export interface WorldAssetManifest {
  version: number;
  ktx2TranscoderPath?: string;
  scene?: WorldAssetEntry;
  props?: WorldAssetEntry[];
}

export interface WorldAssetLoader {
  loadGlb: (entry: WorldAssetEntry) => Promise<THREE.Group>;
  loadManifestIfPresent: (
    manifestUrl: string,
    targetGroup: THREE.Group,
    onObjectLoaded?: (obj: THREE.Object3D) => void,
  ) => Promise<boolean>;
  dispose: () => void;
}

/**
 * Reusable glTF 2.0 + Meshopt + optional KTX2/Basis asset loader with UV2 baked lightmap
 * and AO map support. Allows dropping Blender-authored or CC0 stylized PBR `.glb` packs
 * into `public/assets/world/` without changing engine code.
 */
export function createWorldAssetLoader(
  renderer: THREE.WebGLRenderer,
  ktx2TranscoderPath = './basis/',
): WorldAssetLoader {
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  let ktx2Loader: KTX2Loader | null = null;
  let ktx2Initialized = false;
  const texLoader = new THREE.TextureLoader();

  const ensureKtx2 = (transcoderPath?: string) => {
    if (ktx2Initialized) return;
    ktx2Initialized = true;
    try {
      const loader = new KTX2Loader();
      loader.setTranscoderPath(transcoderPath || ktx2TranscoderPath);
      loader.detectSupport(renderer);
      gltfLoader.setKTX2Loader(loader);
      ktx2Loader = loader;
    } catch {
      // KTX2 transcoder files are optional until compressed `.ktx2` textures are added.
      ktx2Loader = null;
    }
  };

  const loadTexture = (url: string, isColor: boolean): Promise<THREE.Texture> =>
    new Promise((resolve, reject) => {
      texLoader.load(
        url,
        (tex) => {
          tex.flipY = false;
          tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.channel = 1; // UV2 (`uv1` attribute in Three.js r152+)
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject,
      );
    });

  const applyBakedMaps = async (root: THREE.Object3D, entry: WorldAssetEntry) => {
    const [lightMap, aoMap] = await Promise.all([
      entry.lightMap ? loadTexture(entry.lightMap, true).catch(() => null) : Promise.resolve(null),
      entry.aoMap ? loadTexture(entry.aoMap, false).catch(() => null) : Promise.resolve(null),
    ]);
    if (!lightMap && !aoMap) return;

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const geo = obj.geometry;
      // Only attach UV2 maps when the mesh actually ships a second UV channel
      if (!geo.getAttribute('uv1')) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (
          !(mat instanceof THREE.MeshStandardMaterial) &&
          !(mat instanceof THREE.MeshPhysicalMaterial)
        ) {
          continue;
        }
        if (lightMap) {
          mat.lightMap = lightMap;
          mat.lightMapIntensity = entry.lightMapIntensity ?? 1.15;
        }
        if (aoMap) {
          mat.aoMap = aoMap;
          mat.aoMapIntensity = entry.aoMapIntensity ?? 0.85;
        }
        mat.needsUpdate = true;
      }
    });
  };

  const loadGlb = async (entry: WorldAssetEntry): Promise<THREE.Group> => {
    const gltf = await gltfLoader.loadAsync(entry.url);
    const root = gltf.scene;
    if (entry.position) root.position.set(...entry.position);
    if (entry.rotationY !== undefined) root.rotation.y = entry.rotationY;
    if (entry.scale !== undefined) root.scale.setScalar(entry.scale);

    const castShadow = entry.castShadow ?? true;
    const receiveShadow = entry.receiveShadow ?? true;
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = castShadow;
        obj.receiveShadow = receiveShadow;
      }
    });

    await applyBakedMaps(root, entry);
    return root;
  };

  const loadManifestIfPresent = async (
    manifestUrl: string,
    targetGroup: THREE.Group,
    onObjectLoaded?: (obj: THREE.Object3D) => void,
  ): Promise<boolean> => {
    let res: Response;
    try {
      res = await fetch(manifestUrl, { cache: 'no-cache' });
    } catch {
      return false;
    }
    if (!res.ok) return false;

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('json')) return false;

    let manifest: WorldAssetManifest;
    try {
      manifest = (await res.json()) as WorldAssetManifest;
    } catch {
      return false;
    }

    if (manifest.ktx2TranscoderPath) ensureKtx2(manifest.ktx2TranscoderPath);

    const entries: WorldAssetEntry[] = [];
    if (manifest.scene) entries.push(manifest.scene);
    if (Array.isArray(manifest.props)) entries.push(...manifest.props);
    if (entries.length === 0) return false;

    for (const entry of entries) {
      try {
        const obj = await loadGlb(entry);
        targetGroup.add(obj);
        onObjectLoaded?.(obj);
      } catch (err) {
        console.warn(`[Lootopia] Failed to load world asset ${entry.url}:`, err);
      }
    }
    return true;
  };

  return {
    loadGlb,
    loadManifestIfPresent,
    dispose() {
      ktx2Loader?.dispose();
      ktx2Loader = null;
    },
  };
}
