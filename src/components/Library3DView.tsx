import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Info,
  LampDesk,
  Maximize2,
  Minimize2,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
} from 'lucide-react';
import type {Book} from '../types/book';
import {ARCHIVAL_COVER_SWATCHES} from '../utils/coverPalette';
import {
  buildLibraryScene,
  type InteractiveBookRecord,
  type LibrarySceneArtifacts,
  type ShelfRowMetrics,
} from './three/libraryBuilders';

export type LibraryLightingMode = 'auto' | 'day' | 'sunset' | 'night';
type ResolvedMood = 'day' | 'sunset' | 'night';

interface Library3DViewProps {
  books: Book[];
  shelves: string[];
  allShelves?: string[];
  nightMode: boolean;
  onOpenBook: (book: Book) => void;
  onSelectBookDetails: (book: Book) => void;
  onUpdateBook?: (bookId: string, patch: Partial<Book>) => Promise<void>;
  onMoveBookInShelf?: (bookId: string, direction: 'left' | 'right') => Promise<void>;
}

interface MoodPreset {
  bg: string;
  keyColor: string;
  keyIntensity: number;
  keyPos: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  lampIntensity: number;
  galleryIntensity: number;
  lampShadeEmissive: number;
  lampGlowOpacity: number;
  stripEmissive: number;
  dustOpacity: number;
  exposure: number;
}

const MOOD_PRESETS: Record<ResolvedMood, MoodPreset> = {
  day: {
    bg: '#33271F',
    keyColor: '#FFF4DF',
    keyIntensity: 2.35,
    keyPos: [4.8, 7.2, 6.2],
    hemiSky: '#DCE8F8',
    hemiGround: '#6E4C30',
    hemiIntensity: 1.05,
    rimColor: '#B3CCE8',
    rimIntensity: 0.56,
    lampIntensity: 0.9,
    galleryIntensity: 1.1,
    lampShadeEmissive: 0.22,
    lampGlowOpacity: 0.02,
    stripEmissive: 0.55,
    dustOpacity: 0.22,
    exposure: 1.2,
  },
  sunset: {
    bg: '#281C15',
    keyColor: '#FFBD73',
    keyIntensity: 1.95,
    keyPos: [6.4, 3.8, 5.2],
    hemiSky: '#F3C294',
    hemiGround: '#4A2B18',
    hemiIntensity: 0.72,
    rimColor: '#C58A63',
    rimIntensity: 0.42,
    lampIntensity: 2.85,
    galleryIntensity: 1.75,
    lampShadeEmissive: 0.78,
    lampGlowOpacity: 0.11,
    stripEmissive: 1.2,
    dustOpacity: 0.34,
    exposure: 1.12,
  },
  night: {
    bg: '#110D0A',
    keyColor: '#FFD396',
    keyIntensity: 0.88,
    keyPos: [3.8, 5.6, 5.4],
    hemiSky: '#637696',
    hemiGround: '#2C1B10',
    hemiIntensity: 0.36,
    rimColor: '#7A97BE',
    rimIntensity: 0.28,
    lampIntensity: 4.5,
    galleryIntensity: 2.35,
    lampShadeEmissive: 1.18,
    lampGlowOpacity: 0.2,
    stripEmissive: 1.75,
    dustOpacity: 0.4,
    exposure: 1.06,
  },
};

const LIGHTING_OPTIONS: Array<{id: LibraryLightingMode; label: string}> = [
  {id: 'auto', label: 'تلقائي'},
  {id: 'day', label: 'نهاري'},
  {id: 'sunset', label: 'غروب'},
  {id: 'night', label: 'مصباح ليلي'},
];

function resolveLightingMood(mode: LibraryLightingMode, nightMode: boolean): ResolvedMood {
  if (mode !== 'auto') return mode;
  if (nightMode) return 'night';
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'sunset';
  return 'night';
}

// Reusable pre-allocated math objects (zero GC in animation loop)
const _ndc = new THREE.Vector2();
const _desiredCamPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _targetBg = new THREE.Color();
const _targetKeyColor = new THREE.Color();
const _targetHemiSky = new THREE.Color();
const _targetHemiGround = new THREE.Color();
const _targetRimColor = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function Library3DView({
  books,
  shelves,
  allShelves,
  nightMode,
  onOpenBook,
  onSelectBookDetails,
  onUpdateBook,
  onMoveBookInShelf,
}: Library3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [hoveredBookTitle, setHoveredBookTitle] = useState<string | null>(null);
  const [activeShelfIndex, setActiveShelfIndex] = useState<number | 'all'>('all');
  const [lightingMode, setLightingMode] = useState<LibraryLightingMode>('auto');
  const [showCustomizeBar, setShowCustomizeBar] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shelfRowsMeta, setShelfRowsMeta] = useState<ShelfRowMetrics[]>([]);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const resolvedMood = useMemo(
    () => resolveLightingMood(lightingMode, nightMode),
    [lightingMode, nightMode],
  );

  // Refs bridging React callbacks & mutable 3D scene handles cleanly
  const booksRef = useRef(books);
  booksRef.current = books;
  const shelvesRef = useRef(shelves);
  shelvesRef.current = shelves;
  const resolvedMoodRef = useRef<ResolvedMood>(resolvedMood);
  resolvedMoodRef.current = resolvedMood;
  const selectedBookIdRef = useRef<string | null>(selectedBookId);
  selectedBookIdRef.current = selectedBookId;

  const sceneApiRef = useRef<{
    focusOverview: () => void;
    focusShelf: (shelfIdx: number) => void;
    focusShelfByName: (shelfName: string) => void;
    selectBookById: (bookId: string | null) => void;
    applyMood: (mood: ResolvedMood, instant?: boolean) => void;
    rebuildLibrary: (nextBooks: Book[], nextShelves: string[], preserveCamera?: boolean) => void;
    handleResize: () => void;
  } | null>(null);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) || null,
    [books, selectedBookId],
  );

  const selectableShelves = allShelves && allShelves.length > 0 ? allShelves : shelves;

  // Close customize sub-bar whenever selection clears
  useEffect(() => {
    if (!selectedBookId) {
      setShowCustomizeBar(false);
    }
  }, [selectedBookId]);

  // Initialize Three.js WebGL scene ONCE inside dedicated empty mountRef container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const isCompactViewport = window.innerWidth < 768;
    const enableShadows = !isSoftwareGl && !isCompactViewport;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isCompactViewport ? 1.5 : 2),
    );
    renderer.shadowMap.enabled = enableShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialW = Math.max(1, container.clientWidth);
    const initialH = Math.max(1, container.clientHeight);
    renderer.setSize(initialW, initialH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const initialPreset = MOOD_PRESETS[resolvedMoodRef.current];
    const scene = new THREE.Scene();
    const currentBg = new THREE.Color(initialPreset.bg);
    scene.background = currentBg;
    scene.fog = new THREE.FogExp2(initialPreset.bg, 0.044);

    // Studio PBR Environment reflections on desktop hardware GPUs (skipped on mobile/software WebGL to prevent startup freeze)
    let envTex: THREE.Texture | null = null;
    if (!isSoftwareGl && !isCompactViewport) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmremGenerator.dispose();
    }

    const camera = new THREE.PerspectiveCamera(42, initialW / initialH, 0.1, 45);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.minDistance = 2.0;
    controls.maxDistance = 9.2;
    controls.minPolarAngle = Math.PI * 0.24;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minAzimuthAngle = -Math.PI * 0.34;
    controls.maxAzimuthAngle = Math.PI * 0.34;

    // Warm/Cool 3-point architectural study lighting (<= 1 shadow caster)
    const hemiLight = new THREE.HemisphereLight(
      initialPreset.hemiSky,
      initialPreset.hemiGround,
      initialPreset.hemiIntensity,
    );
    hemiLight.position.set(0, 12, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialPreset.keyColor, initialPreset.keyIntensity);
    keyLight.position.set(...initialPreset.keyPos);
    keyLight.castShadow = enableShadows;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -1.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initialPreset.rimColor, initialPreset.rimIntensity);
    rimLight.position.set(-5.5, 4.2, 3.0);
    scene.add(rimLight);

    // State for smooth camera glides, lighting transitions & book pull-out animations
    let artifacts: LibrarySceneArtifacts | null = null;
    let cameraAnimating = false;
    let lightingAnimating = false;
    let targetMood: ResolvedMood = resolvedMoodRef.current;
    let hoveredBookId: string | null = null;
    let lastTime = performance.now();
    let elapsedTime = 0;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    const computeOverviewPose = (rows: ShelfRowMetrics[]) => {
      const topY = rows.length > 0 ? rows[0].centerY : 2.8;
      const botY = rows.length > 0 ? rows[rows.length - 1].centerY : 0.7;
      const midY = (topY + botY) * 0.5;
      const aspect = camera.aspect;
      const distZ = aspect < 0.85 ? 7.6 : aspect < 1.2 ? 6.4 : 5.6;
      return {
        pos: new THREE.Vector3(0.18, midY + 0.12, distZ),
        target: new THREE.Vector3(0, midY - 0.04, 0),
      };
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const applyMoodInstant = (mood: ResolvedMood) => {
      const p = MOOD_PRESETS[mood];
      currentBg.set(p.bg);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(currentBg);
      }
      keyLight.color.set(p.keyColor);
      keyLight.intensity = p.keyIntensity;
      keyLight.position.set(...p.keyPos);
      hemiLight.color.set(p.hemiSky);
      hemiLight.groundColor.set(p.hemiGround);
      hemiLight.intensity = p.hemiIntensity;
      rimLight.color.set(p.rimColor);
      rimLight.intensity = p.rimIntensity;
      renderer.toneMappingExposure = p.exposure;

      if (artifacts) {
        artifacts.warmLights[0].intensity = p.lampIntensity;
        artifacts.warmLights[1].intensity = p.galleryIntensity;
        artifacts.lampShadeMaterial.emissiveIntensity = p.lampShadeEmissive;
        artifacts.lampGlowMaterial.opacity = p.lampGlowOpacity;
        artifacts.dustMaterial.opacity = p.dustOpacity;
        artifacts.shelfStripMaterials.forEach((m) => {
          m.emissiveIntensity = p.stripEmissive;
        });
      }
    };

    function stepAnimations(dt: number): boolean {
      let needsAnotherFrame = false;
      elapsedTime += dt;

      if (cameraAnimating) {
        const lambda = isSoftwareGl ? 14 : 6.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredCamPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredCamPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredCamPos.z, lambda, dt);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, _desiredTarget.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _desiredTarget.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _desiredTarget.z, lambda, dt);

        const posDist = camera.position.distanceToSquared(_desiredCamPos);
        const tgtDist = controls.target.distanceToSquared(_desiredTarget);
        if (posDist < 0.0004 && tgtDist < 0.0004) {
          camera.position.copy(_desiredCamPos);
          controls.target.copy(_desiredTarget);
          cameraAnimating = false;
        } else {
          needsAnotherFrame = true;
        }
      }

      if (lightingAnimating) {
        const p = MOOD_PRESETS[targetMood];
        const lightLambda = isSoftwareGl ? 16 : 5.5;
        const alpha = 1 - Math.exp(-lightLambda * dt);

        _targetBg.set(p.bg);
        currentBg.lerp(_targetBg, alpha);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(currentBg);
        }

        _targetKeyColor.set(p.keyColor);
        keyLight.color.lerp(_targetKeyColor, alpha);
        keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, p.keyIntensity, lightLambda, dt);
        keyLight.position.x = THREE.MathUtils.damp(keyLight.position.x, p.keyPos[0], lightLambda, dt);
        keyLight.position.y = THREE.MathUtils.damp(keyLight.position.y, p.keyPos[1], lightLambda, dt);
        keyLight.position.z = THREE.MathUtils.damp(keyLight.position.z, p.keyPos[2], lightLambda, dt);

        _targetHemiSky.set(p.hemiSky);
        _targetHemiGround.set(p.hemiGround);
        hemiLight.color.lerp(_targetHemiSky, alpha);
        hemiLight.groundColor.lerp(_targetHemiGround, alpha);
        hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, p.hemiIntensity, lightLambda, dt);

        _targetRimColor.set(p.rimColor);
        rimLight.color.lerp(_targetRimColor, alpha);
        rimLight.intensity = THREE.MathUtils.damp(rimLight.intensity, p.rimIntensity, lightLambda, dt);

        renderer.toneMappingExposure = THREE.MathUtils.damp(
          renderer.toneMappingExposure,
          p.exposure,
          lightLambda,
          dt,
        );

        let lightDiff =
          Math.abs(keyLight.intensity - p.keyIntensity) +
          Math.abs(hemiLight.intensity - p.hemiIntensity) +
          Math.abs(currentBg.r - _targetBg.r);

        if (artifacts) {
          artifacts.warmLights[0].intensity = THREE.MathUtils.damp(
            artifacts.warmLights[0].intensity,
            p.lampIntensity,
            lightLambda,
            dt,
          );
          artifacts.warmLights[1].intensity = THREE.MathUtils.damp(
            artifacts.warmLights[1].intensity,
            p.galleryIntensity,
            lightLambda,
            dt,
          );
          artifacts.lampShadeMaterial.emissiveIntensity = THREE.MathUtils.damp(
            artifacts.lampShadeMaterial.emissiveIntensity,
            p.lampShadeEmissive,
            lightLambda,
            dt,
          );
          artifacts.lampGlowMaterial.opacity = THREE.MathUtils.damp(
            artifacts.lampGlowMaterial.opacity,
            p.lampGlowOpacity,
            lightLambda,
            dt,
          );
          artifacts.dustMaterial.opacity = THREE.MathUtils.damp(
            artifacts.dustMaterial.opacity,
            p.dustOpacity,
            lightLambda,
            dt,
          );
          artifacts.shelfStripMaterials.forEach((m) => {
            m.emissiveIntensity = THREE.MathUtils.damp(
              m.emissiveIntensity,
              p.stripEmissive,
              lightLambda,
              dt,
            );
          });
          lightDiff += Math.abs(artifacts.warmLights[0].intensity - p.lampIntensity);
        }

        if (lightDiff < 0.01) {
          applyMoodInstant(targetMood);
          lightingAnimating = false;
        } else {
          needsAnotherFrame = true;
        }
      }

      if (artifacts) {
        // Gentle slow drift on floating dust motes whenever rendering active frames
        artifacts.dustPoints.position.y = Math.sin(elapsedTime * 0.35) * 0.04;
        artifacts.dustPoints.position.x = Math.cos(elapsedTime * 0.22) * 0.03;

        const bookLambda = isSoftwareGl ? 18 : 9.5;
        for (const rec of artifacts.interactiveBooks) {
          const isSelected = rec.book.id === selectedBookIdRef.current;
          const isHovered = rec.book.id === hoveredBookId;
          rec.targetPull = isSelected ? 0.34 : isHovered ? 0.14 : 0;
          rec.targetTurn = isSelected ? -0.78 : isHovered ? -0.18 : 0;

          if (
            Math.abs(rec.currentPull - rec.targetPull) > 0.001 ||
            Math.abs(rec.currentTurn - rec.targetTurn) > 0.001
          ) {
            rec.currentPull = THREE.MathUtils.damp(rec.currentPull, rec.targetPull, bookLambda, dt);
            rec.currentTurn = THREE.MathUtils.damp(rec.currentTurn, rec.targetTurn, bookLambda, dt);
            rec.group.position.z = rec.basePosition.z + rec.currentPull;
            rec.group.rotation.y = rec.baseRotationY + rec.currentTurn;
            needsAnotherFrame = true;
          }
        }
      }

      return needsAnotherFrame;
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.06, Math.max(0.004, (now - lastTime) / 1000));
        lastTime = now;

        const animActive = stepAnimations(dt);
        const controlsMoved = controls.update();
        renderer.render(scene, camera);

        const finish = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || animActive || (!isSoftwareGl && controlsMoved))) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(finish);
        else finish();
      });
    }

    const applyMood = (mood: ResolvedMood, instant = false) => {
      targetMood = mood;
      if (instant) {
        lightingAnimating = false;
        applyMoodInstant(mood);
      } else {
        lightingAnimating = true;
      }
      requestRender();
    };

    const rebuildLibrary = (
      nextBooks: Book[],
      nextShelves: string[],
      preserveCamera = false,
    ) => {
      if (artifacts) {
        scene.remove(artifacts.rootGroup);
        artifacts.dispose();
      }
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      artifacts = buildLibraryScene(nextBooks, nextShelves, maxAniso, () => {
        requestRender();
      });
      scene.add(artifacts.rootGroup);
      setShelfRowsMeta(artifacts.shelfRows);
      applyMood(resolvedMoodRef.current, true);

      if (!preserveCamera) {
        const overview = computeOverviewPose(artifacts.shelfRows);
        camera.position.copy(overview.pos);
        controls.target.copy(overview.target);
        controls.update();
      } else if (selectedBookIdRef.current) {
        const rec = artifacts.interactiveBooks.find((b) => b.book.id === selectedBookIdRef.current);
        if (rec) {
          focusBookRecord(rec);
        }
      }

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();
    };

    const focusOverview = () => {
      if (!artifacts) return;
      const pose = computeOverviewPose(artifacts.shelfRows);
      _desiredCamPos.copy(pose.pos);
      _desiredTarget.copy(pose.target);
      cameraAnimating = true;
      setActiveShelfIndex('all');
      requestRender();
    };

    const focusShelf = (shelfIdx: number) => {
      if (!artifacts) return;
      const row = artifacts.shelfRows.find((r) => r.shelfIndex === shelfIdx);
      if (!row) return;
      const distZ = camera.aspect < 0.85 ? 4.35 : 3.3;
      _desiredCamPos.set(0, row.centerY + 0.08, distZ);
      _desiredTarget.set(0, row.centerY - 0.02, 0.05);
      cameraAnimating = true;
      setActiveShelfIndex(shelfIdx);
      requestRender();
    };

    const focusShelfByName = (shelfName: string) => {
      if (!artifacts) return;
      const row = artifacts.shelfRows.find((r) => r.shelfName === shelfName);
      if (row) focusShelf(row.shelfIndex);
    };

    const focusBookRecord = (rec: InteractiveBookRecord) => {
      const distZ = camera.aspect < 0.85 ? 2.85 : 2.35;
      _desiredCamPos.set(
        THREE.MathUtils.clamp(rec.basePosition.x + 0.45, -2.1, 2.1),
        rec.basePosition.y + 0.38,
        distZ,
      );
      _desiredTarget.set(rec.basePosition.x, rec.basePosition.y + 0.32, rec.basePosition.z + 0.25);
      cameraAnimating = true;
      setActiveShelfIndex(rec.shelfIndex);
      requestRender();
    };

    const selectBookById = (bookId: string | null) => {
      selectedBookIdRef.current = bookId;
      setSelectedBookId(bookId);
      if (bookId && artifacts) {
        const rec = artifacts.interactiveBooks.find((b) => b.book.id === bookId);
        if (rec) focusBookRecord(rec);
      }
      requestRender();
    };

    const handleResize = () => {
      if (!mountRef.current || disposed) return;
      const w = mountRef.current.clientWidth;
      const h = mountRef.current.clientHeight;
      if (w < 10 || h < 10) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    sceneApiRef.current = {
      focusOverview,
      focusShelf,
      focusShelfByName,
      selectBookById,
      applyMood,
      rebuildLibrary,
      handleResize,
    };

    // Cancel scripted camera transition the instant user grabs OrbitControls
    const onControlStart = () => {
      cameraAnimating = false;
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Raycast tap/click picking + throttled hover slide-out
    let downX = 0;
    let downY = 0;
    let lastHoverCheck = 0;

    const getHitBookId = (clientX: number, clientY: number): string | null => {
      if (!artifacts || artifacts.hitMeshes.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(artifacts.hitMeshes, false);
      if (hits.length > 0) {
        return (hits[0].object.userData.bookId as string) || null;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 8) return; // User orbited/dragged, not a book tap
      const hitId = getHitBookId(e.clientX, e.clientY);
      if (hitId) {
        selectBookById(hitId === selectedBookIdRef.current ? null : hitId);
      } else if (selectedBookIdRef.current) {
        selectBookById(null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const now = performance.now();
      if (now - lastHoverCheck < 55) return;
      lastHoverCheck = now;

      const hitId = getHitBookId(e.clientX, e.clientY);
      if (hitId !== hoveredBookId) {
        hoveredBookId = hitId;
        renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
        const matched = hitId
          ? booksRef.current.find((b) => b.id === hitId)?.title || null
          : null;
        setHoveredBookTitle(matched);
        requestRender();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(container);

    // Build initial library scene
    rebuildLibrary(booksRef.current, shelvesRef.current, false);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      if (artifacts) {
        scene.remove(artifacts.rootGroup);
        artifacts.dispose();
      }
      envTex?.dispose();
      renderer.dispose();
      sceneApiRef.current = null;
    };
  }, []);

  // Smoothly transition lighting mood without recreating WebGLRenderer
  useEffect(() => {
    sceneApiRef.current?.applyMood(resolvedMood, false);
  }, [resolvedMood]);

  // Rebuild bookcase meshes cleanly when books list, colors, shelf order, or shelf taxonomy changes
  const librarySignature = useMemo(
    () =>
      `${shelves.join('|')}::${books
        .map(
          (b) =>
            `${b.id}:${b.shelf}:${b.shelfOrder ?? ''}:${b.coverAccent}:${b.status}:${b.progressPercent}:${b.bookmarks.length}`,
        )
        .join(',')}`,
    [books, shelves],
  );
  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    sceneApiRef.current?.rebuildLibrary(books, shelves, true);
  }, [librarySignature, books, shelves]);

  // Resize WebGL canvas cleanly when toggling Fullscreen
  useEffect(() => {
    const t = setTimeout(() => sceneApiRef.current?.handleResize(), 40);
    return () => clearTimeout(t);
  }, [isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((v) => !v);
  }, []);

  const renderLightIcon = (id: LibraryLightingMode) => {
    if (id === 'day') return <Sun className="h-3.5 w-3.5" />;
    if (id === 'sunset') return <Sunrise className="h-3.5 w-3.5" />;
    if (id === 'night') return <LampDesk className="h-3.5 w-3.5" />;
    return <Sparkles className="h-3.5 w-3.5" />;
  };

  if (webglUnavailable) {
    return (
      <div className="rounded-2xl border border-[#DDD1BC] dark:border-[#2E2924] bg-[#EDE4D3] dark:bg-[#1E1B18] p-8 text-center space-y-2">
        <p className="font-arabic-book text-lg font-bold">
          العرض ثلاثي الأبعاد يتطلب دعم WebGL على المتصفح
        </p>
        <p className="text-xs text-[#6C5D4E] dark:text-[#9E9282]">
          يمكنك التبديل إلى عرض الأرفف الخشبية الكلاسيكية أو القائمة من الأعلى.
        </p>
      </div>
    );
  }

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#140F0C] overflow-hidden'
          : 'relative w-full h-[540px] sm:h-[600px] lg:h-[650px] rounded-2xl overflow-hidden border border-[#CFC0A8] dark:border-[#322B24] shadow-xl bg-[#1A130E]'
      }
    >
      {/* Dedicated Empty WebGL Mount Container (Zero sibling React nodes inside!) */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Minimal Top Bar Overlay (Zero viewport center occlusion, NO backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3 inset-x-3 z-10 flex items-center justify-between gap-2">
        <div
          className="pointer-events-auto rounded-xl px-3.5 py-2 border border-[#D4AE6A]/30 text-[#F5EAD8] max-w-[65%] truncate"
          style={{backgroundColor: 'rgba(24, 17, 13, 0.86)'}}
        >
          <p className="font-arabic-book text-sm font-bold leading-tight truncate">
            {hoveredBookTitle
              ? `كتاب: ${hoveredBookTitle}`
              : 'مكتبتك ثلاثية الأبعاد — المس أي كتاب لسحبه وتخصيصه'}
          </p>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              sceneApiRef.current?.selectBookById(null);
              sceneApiRef.current?.focusOverview();
            }}
            aria-label="إعادة ضبط الكاميرا"
            title="إعادة ضبط الكاميرا"
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#D4AE6A]/30 text-[#F5EAD8] hover:border-[#D4AE6A]/70 flex items-center justify-center transition-colors cursor-pointer"
            style={{backgroundColor: 'rgba(24, 17, 13, 0.86)'}}
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'تصغير المكتبة ثلاثية الأبعاد' : 'ملء الشاشة للمكتبة ثلاثية الأبعاد'}
            title={isFullscreen ? 'تصغير' : 'ملء الشاشة'}
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#D4AE6A]/30 text-[#F5EAD8] hover:border-[#D4AE6A]/70 flex items-center justify-center transition-colors cursor-pointer"
            style={{backgroundColor: 'rgba(24, 17, 13, 0.86)'}}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Perfectly Centered, Zero Side-Panel Clutter) */}
      <div
        className="pointer-events-none absolute bottom-3 inset-x-3 z-10 flex justify-center transition-transform duration-300"
        style={{
          transform: dockCollapsed ? 'translateY(calc(100% - 34px))' : 'translateY(0)',
        }}
      >
        <div className="pointer-events-auto w-full max-w-[820px] flex flex-col items-center">
          {/* Collapse / Expand Handle */}
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1.5 min-h-[30px] px-3.5 rounded-t-xl rounded-b-md border border-[#D4AE6A]/35 text-[11px] font-semibold text-[#EEDBB8] inline-flex items-center gap-1.5 transition-colors hover:border-[#D4AE6A]/75 cursor-pointer"
            style={{backgroundColor: 'rgba(24, 17, 13, 0.92)'}}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>إظهار أرفف وإضاءة المكتبة</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>إخفاء الشريط</span>
              </>
            )}
          </button>

          {/* Unified Dock Surface */}
          <div
            className="w-full rounded-2xl border border-[#D4AE6A]/35 p-3 space-y-2.5 text-[#F6ECE0] shadow-2xl"
            style={{backgroundColor: 'rgba(22, 16, 12, 0.95)'}}
          >
            {/* Selected Book Quick Action Row + Live Spine Color & Shelf Reordering */}
            {selectedBook && (
              <div className="space-y-2.5 pb-2.5 border-b border-[#D4AE6A]/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <p
                      dir={selectedBook.direction}
                      className="font-arabic-book text-base font-bold text-[#FAF2E4] truncate"
                    >
                      {selectedBook.title}
                    </p>
                    <p className="text-[11px] text-[#C8B8A2] truncate tabular-nums">
                      {selectedBook.author} · رف {selectedBook.shelf} · الصفحة{' '}
                      {Math.min(selectedBook.totalPages, selectedBook.currentPage + 1)} من{' '}
                      {selectedBook.totalPages} ({selectedBook.progressPercent}%)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenBook(selectedBook)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#C98A4B] hover:bg-[#D69B5C] text-[#17110C] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>
                        {selectedBook.currentPage > 0
                          ? `أكمل من ص ${Math.min(selectedBook.totalPages, selectedBook.currentPage + 1)}`
                          : 'افتح الكتاب'}
                      </span>
                    </button>
                    {onUpdateBook && (
                      <button
                        type="button"
                        aria-pressed={showCustomizeBar}
                        onClick={() => setShowCustomizeBar((v) => !v)}
                        className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                          showCustomizeBar
                            ? 'border-[#C98A4B] bg-[#C98A4B]/20 text-[#F7DFB9]'
                            : 'border-[#D4AE6A]/35 text-[#F2E5CF] hover:bg-white/10'
                        }`}
                      >
                        <Palette className="h-3.5 w-3.5" />
                        <span>تخصيص وترتيب</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectBookDetails(selectedBook)}
                      className="min-h-[38px] px-3 rounded-xl border border-[#D4AE6A]/35 text-[#F2E5CF] hover:bg-white/10 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Info className="h-3.5 w-3.5" />
                      <span>التفاصيل</span>
                    </button>
                  </div>
                </div>

                {/* Live Book Spine Color & Shelf Arrangement Panel */}
                {showCustomizeBar && onUpdateBook && (
                  <div className="rounded-xl bg-[#2B2018] border border-[#D4AE6A]/20 p-2.5 space-y-2.5">
                    {/* Spine & Cover Color Swatches */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#D9C7AE] shrink-0">
                        لون الغلاف:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ARCHIVAL_COVER_SWATCHES.map((swatch) => {
                          const active =
                            selectedBook.coverAccent?.toLowerCase() === swatch.color.toLowerCase();
                          return (
                            <button
                              key={swatch.color}
                              type="button"
                              title={swatch.label}
                              aria-label={`تغيير لون الغلاف إلى ${swatch.label}`}
                              aria-pressed={active}
                              onClick={() =>
                                void onUpdateBook(selectedBook.id, {coverAccent: swatch.color})
                              }
                              className={`h-6 w-6 rounded-full transition-transform cursor-pointer ${
                                active
                                  ? 'ring-2 ring-[#E8B872] ring-offset-2 ring-offset-[#2B2018] scale-110'
                                  : 'ring-1 ring-white/25 hover:scale-110'
                              }`}
                              style={{backgroundColor: swatch.color}}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Shelf Transfer + Left/Right Reordering */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#D4AE6A]/15">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        <span className="text-[11px] font-semibold text-[#D9C7AE] shrink-0">
                          الرف:
                        </span>
                        {selectableShelves.map((shelfName) => {
                          const isCurrent = selectedBook.shelf === shelfName;
                          return (
                            <button
                              key={shelfName}
                              type="button"
                              onClick={() => {
                                if (isCurrent) return;
                                void onUpdateBook(selectedBook.id, {
                                  shelf: shelfName,
                                  shelfOrder: undefined,
                                }).then(() => {
                                  sceneApiRef.current?.focusShelfByName(shelfName);
                                });
                              }}
                              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#C98A4B] text-[#17110C]'
                                  : 'bg-[#1F1711] text-[#D8C7AE] hover:bg-[#3A2C21]'
                              }`}
                            >
                              {shelfName}
                            </button>
                          );
                        })}
                      </div>

                      {onMoveBookInShelf && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-[#C8B8A2]">ترتيب:</span>
                          <button
                            type="button"
                            onClick={() => void onMoveBookInShelf(selectedBook.id, 'right')}
                            aria-label="تحريك الكتاب يميناً على الرف"
                            title="تحريك يميناً"
                            className="min-h-[30px] px-2 rounded-lg bg-[#1F1711] hover:bg-[#3A2C21] border border-[#D4AE6A]/25 text-[11px] text-[#F2E5CF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRight className="h-3 w-3" />
                            <span>يمين</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onMoveBookInShelf(selectedBook.id, 'left')}
                            aria-label="تحريك الكتاب يساراً على الرف"
                            title="تحريك يساراً"
                            className="min-h-[30px] px-2 rounded-lg bg-[#1F1711] hover:bg-[#3A2C21] border border-[#D4AE6A]/25 text-[11px] text-[#F2E5CF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>يسار</span>
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Categorized Shelf Camera Navigation Rail + Interactive Atmosphere Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => {
                    sceneApiRef.current?.selectBookById(null);
                    sceneApiRef.current?.focusOverview();
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeShelfIndex === 'all'
                      ? 'bg-[#C98A4B] text-[#16100B]'
                      : 'bg-[#2C2119] text-[#DCCBB4] hover:bg-[#3A2C21]'
                  }`}
                >
                  المكتبة كاملة
                </button>

                {shelfRowsMeta.map((row) => (
                  <button
                    key={row.shelfName}
                    type="button"
                    onClick={() => sceneApiRef.current?.focusShelf(row.shelfIndex)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors cursor-pointer ${
                      activeShelfIndex === row.shelfIndex
                        ? 'bg-[#C98A4B] text-[#16100B] font-bold'
                        : 'bg-[#2C2119] text-[#DCCBB4] hover:bg-[#3A2C21]'
                    }`}
                  >
                    الرف {row.shelfIndex + 1}: {row.shelfName} ({row.bookCount})
                  </button>
                ))}
              </div>

              {/* Interactive Room Lighting Atmosphere Bar */}
              <div
                role="group"
                aria-label="إضاءة وأجواء المكتبة"
                className="flex items-center gap-1 rounded-xl bg-[#1A120D] p-1 border border-[#D4AE6A]/20 shrink-0 overflow-x-auto no-scrollbar"
              >
                {LIGHTING_OPTIONS.map((opt) => {
                  const active = lightingMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLightingMode(opt.id)}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#C98A4B] text-[#17110C]'
                          : 'text-[#D6C4AB] hover:bg-[#2C2119]'
                      }`}
                    >
                      {renderLightIcon(opt.id)}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

