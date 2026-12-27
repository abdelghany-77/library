import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Info,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import type {Book} from '../types/book';
import {
  buildLibraryScene,
  type InteractiveBookRecord,
  type LibrarySceneArtifacts,
  type ShelfRowMetrics,
} from './three/libraryBuilders';

interface Library3DViewProps {
  books: Book[];
  shelves: string[];
  nightMode: boolean;
  onOpenBook: (book: Book) => void;
  onSelectBookDetails: (book: Book) => void;
}

// Reusable pre-allocated math objects (zero GC in animation loop)
const _ndc = new THREE.Vector2();
const _desiredCamPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();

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
  nightMode,
  onOpenBook,
  onSelectBookDetails,
}: Library3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [hoveredBookTitle, setHoveredBookTitle] = useState<string | null>(null);
  const [activeShelfIndex, setActiveShelfIndex] = useState<number | 'all'>('all');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shelfRowsMeta, setShelfRowsMeta] = useState<ShelfRowMetrics[]>([]);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  // Refs bridging React callbacks & mutable 3D scene handles cleanly
  const booksRef = useRef(books);
  booksRef.current = books;
  const shelvesRef = useRef(shelves);
  shelvesRef.current = shelves;
  const nightModeRef = useRef(nightMode);
  nightModeRef.current = nightMode;
  const selectedBookIdRef = useRef<string | null>(selectedBookId);
  selectedBookIdRef.current = selectedBookId;

  const sceneApiRef = useRef<{
    focusOverview: () => void;
    focusShelf: (shelfIdx: number) => void;
    selectBookById: (bookId: string | null) => void;
    applyTheme: (isNight: boolean) => void;
    rebuildLibrary: (nextBooks: Book[], nextShelves: string[]) => void;
    handleResize: () => void;
  } | null>(null);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) || null,
    [books, selectedBookId],
  );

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

    const scene = new THREE.Scene();
    const bgDay = new THREE.Color('#2B211A');
    const bgNight = new THREE.Color('#130F0C');
    scene.background = nightModeRef.current ? bgNight.clone() : bgDay.clone();
    scene.fog = new THREE.FogExp2(
      nightModeRef.current ? '#130F0C' : '#2B211A',
      0.045,
    );

    // Studio PBR Environment reflections on desktop hardware GPUs (skipped on mobile/software WebGL to prevent 2-3s main-thread freeze)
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
    const hemiLight = new THREE.HemisphereLight('#DCE5F5', '#5A3A22', 0.72);
    hemiLight.position.set(0, 12, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFE4BD', 1.85);
    keyLight.position.set(4.5, 6.5, 6.2);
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

    const rimLight = new THREE.DirectionalLight('#9BB6DC', 0.45);
    rimLight.position.set(-5.5, 4.2, 3.0);
    scene.add(rimLight);

    // State for smooth camera glides & book pull-out animations
    let artifacts: LibrarySceneArtifacts | null = null;
    let cameraAnimating = false;
    let hoveredBookId: string | null = null;
    let lastTime = performance.now();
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
      // Pull camera slightly further back on narrow portrait mobile screens so full bookcase width fits gracefully!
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

    function stepAnimations(dt: number): boolean {
      let needsAnotherFrame = false;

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

      if (artifacts) {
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

    const applyTheme = (isNight: boolean) => {
      const targetColor = isNight ? bgNight : bgDay;
      scene.background = targetColor.clone();
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(targetColor);
      }
      keyLight.intensity = isNight ? 1.15 : 2.05;
      keyLight.color.set(isNight ? '#FFD49B' : '#FFF0D6');
      hemiLight.intensity = isNight ? 0.45 : 0.92;
      rimLight.intensity = isNight ? 0.32 : 0.52;
      renderer.toneMappingExposure = isNight ? 1.06 : 1.18;

      if (artifacts) {
        artifacts.warmLights[0].intensity = isNight ? 3.4 : 1.8;
        artifacts.warmLights[1].intensity = isNight ? 2.1 : 1.25;
        artifacts.lampShadeMaterial.emissiveIntensity = isNight ? 0.9 : 0.42;
        artifacts.shelfStripMaterials.forEach((m) => {
          m.emissiveIntensity = isNight ? 1.55 : 0.85;
        });
      }
      requestRender();
    };

    const rebuildLibrary = (nextBooks: Book[], nextShelves: string[]) => {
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
      applyTheme(nightModeRef.current);

      const overview = computeOverviewPose(artifacts.shelfRows);
      camera.position.copy(overview.pos);
      controls.target.copy(overview.target);
      controls.update();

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
      selectBookById,
      applyTheme,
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
    rebuildLibrary(booksRef.current, shelvesRef.current);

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

  // Sync theme changes without recreating WebGLRenderer
  useEffect(() => {
    sceneApiRef.current?.applyTheme(nightMode);
  }, [nightMode]);

  // Rebuild bookcase meshes cleanly only when books list or shelf taxonomy changes
  const librarySignature = useMemo(
    () =>
      `${shelves.join('|')}::${books
        .map((b) => `${b.id}:${b.shelf}:${b.status}:${b.progressPercent}:${b.bookmarks.length}`)
        .join(',')}`,
    [books, shelves],
  );
  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    sceneApiRef.current?.rebuildLibrary(books, shelves);
  }, [librarySignature, books, shelves]);

  // Resize WebGL canvas cleanly when toggling Fullscreen
  useEffect(() => {
    const t = setTimeout(() => sceneApiRef.current?.handleResize(), 40);
    return () => clearTimeout(t);
  }, [isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((v) => !v);
  }, []);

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
          className="pointer-events-auto rounded-xl px-3.5 py-2 border border-[#D4AE6A]/30 text-[#F5EAD8]"
          style={{backgroundColor: 'rgba(24, 17, 13, 0.86)'}}
        >
          <p className="font-arabic-book text-sm font-bold leading-tight">
            {hoveredBookTitle
              ? `كتاب: ${hoveredBookTitle}`
              : 'مكتبتك ثلاثية الأبعاد — المس أي كتاب لسحبه من الرف'}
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
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#D4AE6A]/30 text-[#F5EAD8] hover:border-[#D4AE6A]/70 flex items-center justify-center transition-colors"
            style={{backgroundColor: 'rgba(24, 17, 13, 0.86)'}}
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'تصغير المكتبة ثلاثية الأبعاد' : 'ملء الشاشة للمكتبة ثلاثية الأبعاد'}
            title={isFullscreen ? 'تصغير' : 'ملء الشاشة'}
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#D4AE6A]/30 text-[#F5EAD8] hover:border-[#D4AE6A]/70 flex items-center justify-center transition-colors"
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
        <div className="pointer-events-auto w-full max-w-[780px] flex flex-col items-center">
          {/* Collapse / Expand Handle */}
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1.5 min-h-[30px] px-3.5 rounded-t-xl rounded-b-md border border-[#D4AE6A]/35 text-[11px] font-semibold text-[#EEDBB8] inline-flex items-center gap-1.5 transition-colors hover:border-[#D4AE6A]/75"
            style={{backgroundColor: 'rgba(24, 17, 13, 0.92)'}}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>إظهار أرفف المكتبة</span>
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
            style={{backgroundColor: 'rgba(22, 16, 12, 0.94)'}}
          >
            {/* Selected Book Quick Action Row */}
            {selectedBook && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-[#D4AE6A]/20">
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

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenBook(selectedBook)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#C98A4B] hover:bg-[#D69B5C] text-[#17110C] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>
                      {selectedBook.currentPage > 0
                        ? `أكمل من ص ${Math.min(selectedBook.totalPages, selectedBook.currentPage + 1)}`
                        : 'افتح الكتاب'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectBookDetails(selectedBook)}
                    className="min-h-[40px] px-3 rounded-xl border border-[#D4AE6A]/35 text-[#F2E5CF] hover:bg-white/10 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                  >
                    <Info className="h-3.5 w-3.5" />
                    <span>التفاصيل</span>
                  </button>
                </div>
              </div>
            )}

            {/* Categorized Shelf Camera Navigation Rail */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  sceneApiRef.current?.selectBookById(null);
                  sceneApiRef.current?.focusOverview();
                }}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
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
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                    activeShelfIndex === row.shelfIndex
                      ? 'bg-[#C98A4B] text-[#16100B] font-bold'
                      : 'bg-[#2C2119] text-[#DCCBB4] hover:bg-[#3A2C21]'
                  }`}
                >
                  الرف {row.shelfIndex + 1}: {row.shelfName} ({row.bookCount})
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
