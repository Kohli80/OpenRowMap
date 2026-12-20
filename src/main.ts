import * as THREE from 'three';
import './style.css';

// Bootstrap only: a renderer and an empty scene so the toolchain can be checked.
// The world, HUD and rower sources are added by later tasks (see openspec change add-danube-rowing-mvp).

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc7e0);

const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 5000);
camera.position.set(0, 5, 10);
camera.lookAt(0, 0, 0);

function resize(): void {
  const { innerWidth: w, innerHeight: h } = window;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => renderer.render(scene, camera));
