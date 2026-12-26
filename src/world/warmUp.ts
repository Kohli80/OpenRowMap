import * as THREE from 'three';
import { inPieces, type Steps } from '../breathe';

/** The start does not wait longer than this for shaders; what is missing then is compiled when it is first drawn. */
const LONGEST_MS = 20_000;

/**
 * Compiles the shaders of everything in the scene before the first frame. The driver works on many at the same time
 * and the page stays responsive, whereas the first frame would compile them one after the other and stand still.
 * With `mirror`, the mesh that shows the mirror image, also the variants for that image: it has linear colours.
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, mirror: THREE.Object3D | null): Promise<void> {
  if (mirror) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    await inPieces(compile(renderer, mirroredObjects(scene, mirror).children, camera, scene, target));
    target.dispose();
  }
  const all: THREE.Object3D[] = [];
  scene.traverse((o) => void ('material' in o && all.push(o)));
  await inPieces(compile(renderer, all, camera, scene, null));
  // `compileAsync` would only watch the variant each material used last.
  const programs = (renderer.info.programs ?? []) as unknown as Array<{ isReady(): boolean }>;
  const start = performance.now();
  while (!programs.every((p) => p.isReady()) && performance.now() - start < LONGEST_MS) await new Promise((resolve) => setTimeout(resolve, 10));
}

/** Starts the shaders of these objects, one material after the other. */
function* compile(renderer: THREE.WebGLRenderer, objects: THREE.Object3D[], camera: THREE.Camera, scene: THREE.Scene, target: THREE.WebGLRenderTarget | null): Steps<void> {
  const lists = new Map<unknown, THREE.Object3D>();
  for (const o of objects) {
    const { material } = o as THREE.Mesh;
    let list = lists.get(material);
    if (!list) lists.set(material, (list = new THREE.Object3D()));
    list.children.push(o);
  }
  for (const list of lists.values()) {
    renderer.setRenderTarget(target);
    renderer.compile(list, camera, scene);
    renderer.setRenderTarget(null);
    yield;
  }
}

/** Everything the mirror image can show, as a list to compile: `compile` itself looks at neither layers nor visibility. */
export function mirroredObjects(scene: THREE.Scene, mirror: THREE.Object3D): THREE.Object3D {
  const list = new THREE.Object3D();
  scene.traverse((o) => {
    // Not `add`, which would take the objects out of the scene.
    if ('material' in o && o !== mirror && o.layers.isEnabled(0)) list.children.push(o);
  });
  return list;
}
