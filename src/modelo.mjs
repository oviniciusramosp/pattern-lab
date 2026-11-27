import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = id => document.getElementById(id);
const MODELS = {
  bust: { file: 'paradigma-bust', name: 'Busto Estilizado', transferName: 'Busto', note: 'Interpretação volumétrica e estilizada do símbolo.' },
  relief: { file: 'paradigma-relief', name: 'Logo em Relevo', transferName: 'Relevo', note: 'Contorno original do logo com espessura e relevo.' },
};
const VIEWS = {
  front: { direction: [0, 0.05, 1], label: 'Vista de Frente' },
  threequarter: { direction: [0.55, 0.14, 1], label: 'Vista em 3/4' },
  profile: { direction: [1, 0.05, 0], label: 'Vista de Perfil' },
  back: { direction: [0, 0.05, -1], label: 'Vista de Costas' },
};
let renderer, scene, camera, controls, ground, observer;
let currentModel = null;
let selectedModel = 'relief';
let selectedView = 'threequarter';
let loadSerial = 0;
let animationId = 0;
let disposed = false;
let rotation = null;
let frameSpan = 4;
let orbitDistance = 9;
let targetCenter = new THREE.Vector3();
let ignoreControlChanges = false;
const loader = new GLTFLoader();
const canvas = $('model-canvas');

function status(message, { error = false, busy = false, visible = true } = {}) {
  $('viewer-message').hidden = !visible;
  $('viewer-status').textContent = message;
  $('loading-spinner').hidden = !busy;
  $('retry').hidden = !error;
  $('viewer').setAttribute('aria-busy', String(busy));
  $('use-view').disabled = busy || visible || !currentModel;
  for (const id of ['download-glb', 'download-obj']) $(id).setAttribute('aria-disabled', String(busy || visible || !currentModel));
}

function notify(message) {
  $('notification').textContent = message;
  $('notification').hidden = false;
}

function disposeModel(model) {
  if (!model) return;
  const geometries = new Set(), materials = new Set(), textures = new Set();
  model.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  textures.forEach(texture => texture.dispose());
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

function requestRender() {
  if (disposed || document.hidden || animationId || !renderer) return;
  animationId = requestAnimationFrame(renderFrame);
}

function renderFrame(timestamp) {
  animationId = 0;
  if (disposed || document.hidden || !renderer) return;
  if (rotation) {
    rotation.startedAt ??= timestamp;
    const progress = Math.min(1, (timestamp - rotation.startedAt) / 8000);
    const phi = rotation.phi;
    const theta = rotation.theta + progress * Math.PI * 2;
    const offset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(rotation.radius, phi, theta));
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
    ignoreControlChanges = true;
    controls.update();
    ignoreControlChanges = false;
    if (progress >= 1) stopRotation();
  } else controls.update();
  renderer.render(scene, camera);
  if (rotation) requestRender();
}

function stopRotation() {
  if (rotation) {
    if (controls) controls.enableDamping = rotation.damping;
    $('view-label').textContent = 'Vista Livre';
  }
  rotation = null;
  $('rotate').setAttribute('aria-pressed', 'false');
  $('rotate').querySelector('span').textContent = 'Girar 360°';
}

function setView(id, { resetZoom = false } = {}) {
  if (!VIEWS[id] || !camera || !controls) return;
  stopRotation();
  selectedView = id;
  if (resetZoom) camera.zoom = 1;
  ignoreControlChanges = true;
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update(); // Consume drag inertia before imposing an exact camera preset.
  camera.position.copy(targetCenter).add(new THREE.Vector3(...VIEWS[id].direction).normalize().multiplyScalar(orbitDistance));
  controls.target.copy(targetCenter);
  camera.lookAt(targetCenter);
  camera.updateProjectionMatrix();
  controls.update();
  controls.enableDamping = damping;
  ignoreControlChanges = false;
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === id)));
  $('view-label').textContent = VIEWS[id].label;
  requestRender();
}

function updateFrustum(width, height) {
  const aspect = Math.max(0.1, width / Math.max(1, height));
  const vertical = frameSpan * (aspect < 1 ? 1 / aspect : 1);
  camera.left = -vertical * aspect / 2;
  camera.right = vertical * aspect / 2;
  camera.top = vertical / 2;
  camera.bottom = -vertical / 2;
  camera.updateProjectionMatrix();
}

function resize() {
  if (!renderer || disposed) return;
  const { width, height } = $('viewer').getBoundingClientRect();
  if (width < 1 || height < 1) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(Math.round(width), Math.round(height), false);
  updateFrustum(width, height);
  requestRender();
}

async function loadModel(id) {
  if (!MODELS[id] || !renderer || disposed) return;
  const serial = ++loadSerial;
  stopRotation();
  selectedModel = id;
  const spec = MODELS[id];
  document.querySelectorAll('[data-model]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.model === id)));
  $('model-subtitle').textContent = spec.name;
  $('model-label').textContent = spec.name;
  $('model-note').textContent = spec.note;
  $('download-glb').href = `./assets/models/${spec.file}.glb`;
  $('download-obj').href = `./assets/models/${spec.file}.obj`;
  status('Carregando Modelo', { busy: true });
  try {
    const gltf = await loader.loadAsync(new URL(`./assets/models/${spec.file}.glb`, import.meta.url).href);
    if (serial !== loadSerial || disposed) { disposeModel(gltf.scene); return; }
    const model = new THREE.Group();
    model.add(gltf.scene);
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) { disposeModel(model); throw new Error('O arquivo não contém uma malha visível.'); }
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    model.position.sub(center);
    model.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = true;
      // Fine relief strokes are thinner than a shadow-map texel at some angles.
      // Direct lighting preserves their volume without serrated self-shadow edges.
      object.receiveShadow = false;
    });
    if (currentModel) { scene.remove(currentModel); disposeModel(currentModel); }
    currentModel = model;
    scene.add(model);
    targetCenter.set(0, 0, 0);
    frameSpan = Math.max(size.y, Math.hypot(size.x, size.z)) * 1.28;
    orbitDistance = Math.max(3, size.length() * 3);
    ground.position.y = -size.y / 2 - 0.012;
    ground.scale.setScalar(Math.max(1, size.length() / 3));
    controls.minDistance = orbitDistance * 0.4;
    controls.maxDistance = orbitDistance * 4;
    resize();
    setView('threequarter', { resetZoom: true });
    status('', { visible: false });
    canvas.setAttribute('aria-label', `${spec.name}, modelo tridimensional da Paradigma`);
    requestRender();
  } catch (error) {
    if (serial !== loadSerial || disposed) return;
    status('O modelo ainda não está disponível. Tente novamente.', { error: true });
    console.error('Falha ao abrir o estudo 3D:', error);
  }
}

function startRotation() {
  if (!currentModel || !renderer) return;
  if (rotation) { stopRotation(); return; }
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  rotation = { theta: spherical.theta, phi: spherical.phi, radius: spherical.radius, startedAt: null, damping };
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', 'false'));
  $('rotate').setAttribute('aria-pressed', 'true');
  $('rotate').querySelector('span').textContent = 'Parar Giro';
  $('view-label').textContent = 'Giro em 360°';
  requestRender();
}

function zoomBy(factor) {
  if (!camera) return;
  camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, 0.5, 3);
  camera.updateProjectionMatrix();
  requestRender();
}

function useModel() {
  if (!currentModel || !renderer || $('use-view').disabled) return;
  stopRotation();
  $('use-view').disabled = true;
  try {
    const direction = camera.position.clone().sub(controls.target).normalize();
    const spherical = new THREE.Spherical().setFromVector3(direction);
    const degrees = radians => THREE.MathUtils.radToDeg(radians);
    const normalize = value => ((value % 360) + 360) % 360;
    // Transfer a model reference and orientation, never a flattened screenshot.
    // Object yaw is opposite camera orbit yaw to preserve the visible side.
    sessionStorage.setItem('materia-model-transfer', JSON.stringify({
      type: 'materia-model-geometry',
      modelId: selectedModel,
      name: `Paradigma 3D · ${MODELS[selectedModel].transferName}`,
      rotationY: normalize(-degrees(spherical.theta)),
      rotationX: degrees(Math.PI / 2 - spherical.phi),
      cameraOrbitY: normalize(degrees(spherical.theta)),
      direction: direction.toArray(),
    }));
    location.href = new URLSearchParams(location.search).has('qa') ? './?qa' : './';
  } catch (error) {
    notify(error.message || 'Não foi possível usar o modelo no laboratório.');
    $('use-view').disabled = false;
  }
}

function init() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 150);
    camera.position.set(4, 1, 8);
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.enablePan = false;
    controls.minZoom = 0.5;
    controls.maxZoom = 3;
    controls.minPolarAngle = Math.PI * .08;
    controls.maxPolarAngle = Math.PI * .88;
    controls.addEventListener('change', () => {
      if (!ignoreControlChanges && !rotation) {
        document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', 'false'));
        $('view-label').textContent = 'Vista Livre';
      }
      requestRender();
    });
    controls.addEventListener('start', stopRotation);
    controls.listenToKeyEvents(canvas);
    const ambient = new THREE.HemisphereLight(0xffffff, 0x777777, 1);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(-4, 6, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: .1, far: 30 });
    key.shadow.normalBias = .025;
    key.shadow.bias = -.0002;
    const fill = new THREE.DirectionalLight(0xffffff, .7);
    fill.position.set(4, 1.5, 3);
    const rim = new THREE.DirectionalLight(0xffffff, 1.8);
    rim.position.set(2, 4, -5);
    scene.add(ambient, key, fill, rim);
    ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: .18 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    observer = new ResizeObserver(resize);
    observer.observe($('viewer'));
    resize();
    loadModel(selectedModel);
  } catch (error) {
    status('A visualização 3D não está disponível neste navegador.', { error: false });
    console.error('Falha ao iniciar o visualizador 3D:', error);
  }
}

document.querySelectorAll('[data-model]').forEach(button => button.addEventListener('click', () => loadModel(button.dataset.model)));
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
$('retry').addEventListener('click', () => loadModel(selectedModel));
$('rotate').addEventListener('click', startRotation);
$('zoom-in').addEventListener('click', () => zoomBy(1.2));
$('zoom-out').addEventListener('click', () => zoomBy(1 / 1.2));
$('reset-view').addEventListener('click', () => setView(selectedView, { resetZoom: true }));
$('use-view').addEventListener('click', useModel);
for (const id of ['download-glb', 'download-obj']) $(id).addEventListener('click', event => {
  if ($(id).getAttribute('aria-disabled') === 'true') event.preventDefault();
});
document.addEventListener('pointerdown', event => {
  const button = event.target.closest('button,.button');
  if (button) button.style.setProperty('--press', String(1 - Math.min(.04, 8 / button.offsetWidth)));
}, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopRotation(); cancelAnimationFrame(animationId); animationId = 0; }
  else requestRender();
});
window.addEventListener('pagehide', event => {
  stopRotation();
  cancelAnimationFrame(animationId);
  animationId = 0;
  if (event.persisted) return;
  disposed = true;
  loadSerial++;
  observer?.disconnect();
  controls?.dispose();
  disposeModel(currentModel);
  ground?.geometry.dispose();
  ground?.material.dispose();
  scene?.traverse(object => object.shadow?.dispose?.());
  renderer?.dispose();
});
window.addEventListener('pageshow', event => { if (event.persisted) { resize(); requestRender(); } });
canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); stopRotation(); status('A visualização foi interrompida. Recarregue esta página.'); });
init();
