import * as THREE from 'three';
import type {Book} from '../../types/book';
import {
  createBookFrontCoverTexture,
  createBookSpineTexture,
  createOakFloorTexture,
  createPageBlockTexture,
  createShelfPlaqueTexture,
  createStudyRugTexture,
  createWalnutWoodTexture,
} from './libraryTextures';

export interface ShelfRowMetrics {
  shelfName: string;
  shelfIndex: number;
  y: number; // Top surface Y of shelf board
  centerY: number; // Ideal camera lookAt Y for this shelf
  bookCount: number;
}

export interface InteractiveBookRecord {
  book: Book;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  basePosition: THREE.Vector3;
  baseRotationY: number;
  currentPull: number;
  targetPull: number;
  currentTurn: number;
  targetTurn: number;
  shelfIndex: number;
}

export interface LibrarySceneArtifacts {
  rootGroup: THREE.Group;
  shelfRows: ShelfRowMetrics[];
  interactiveBooks: InteractiveBookRecord[];
  hitMeshes: THREE.Mesh[];
  warmLights: THREE.PointLight[];
  lampShadeMaterial: THREE.MeshStandardMaterial;
  lampGlowMaterial: THREE.MeshBasicMaterial;
  dustMaterial: THREE.PointsMaterial;
  dustPoints: THREE.Points;
  shelfStripMaterials: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

const BOOKCASE_WIDTH = 5.4;
const BOOKCASE_DEPTH = 0.72;
const SHELF_SPACING = 0.86;
const BASE_PLINTH_H = 0.34;
const SHELF_THICKNESS = 0.055;

const FILLER_PALETTE = [
  '#2F221C',
  '#26312A',
  '#3A2624',
  '#262B38',
  '#3F3122',
  '#332934',
];

/**
 * Deterministic pseudo-random helper so book heights/thicknesses stay stable across renders.
 */
function seededUnit(seed: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * Composite 6-part physical hardcover book (front cover, back cover, curved spine
 * with raised ribs, cream page block, optional crimson bookmark ribbon, and raycast hitbox).
 * Pivot is bottom-center so the book sits flush on the shelf top surface (y = 0).
 */
function buildBookMeshGroup(
  book: Book,
  pageBlockMat: THREE.MeshStandardMaterial,
  ribbonMat: THREE.MeshStandardMaterial,
  brassMat: THREE.MeshStandardMaterial,
  maxAnisotropy: number,
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  },
  onCoverLoaded?: () => void,
): {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  thickness: number;
  height: number;
  depth: number;
} {
  const r1 = seededUnit(book.id, 11);
  const r2 = seededUnit(book.id, 37);

  // Realistic book proportions driven subtly by page count
  const pageScale = Math.min(1, Math.max(0, (book.totalPages - 4) / 220));
  const thickness = 0.085 + pageScale * 0.06 + r1 * 0.025;
  const height = 0.56 + r2 * 0.11;
  const depth = 0.42 + r1 * 0.06;

  const group = new THREE.Group();

  const spineTex = createBookSpineTexture(book, maxAnisotropy);
  const coverTex = createBookFrontCoverTexture(book, maxAnisotropy, onCoverLoaded);
  disposables.textures.push(spineTex, coverTex);

  const spineMat = new THREE.MeshStandardMaterial({
    map: spineTex,
    roughness: 0.62,
    metalness: 0.08,
  });
  const frontCoverMat = new THREE.MeshStandardMaterial({
    map: coverTex,
    roughness: 0.58,
    metalness: 0.06,
  });
  const boardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(book.coverAccent || '#46281B'),
    roughness: 0.72,
    metalness: 0.05,
  });
  disposables.materials.push(spineMat, frontCoverMat, boardMat);

  const boardThick = 0.011;

  // 1. Cream cotton page block (inset slightly inside boards)
  const pageGeo = new THREE.BoxGeometry(
    thickness - boardThick * 2.1,
    height - 0.024,
    depth - 0.022,
  );
  disposables.geometries.push(pageGeo);
  const pageMesh = new THREE.Mesh(pageGeo, pageBlockMat);
  pageMesh.position.set(0, height / 2, -0.004);
  pageMesh.castShadow = true;
  pageMesh.receiveShadow = true;
  group.add(pageMesh);

  // 2. Front cover board (faces right/+X or left/-X depending on RTL/LTR, showing full artwork when pulled/angled!)
  const coverGeo = new THREE.BoxGeometry(boardThick, height, depth);
  disposables.geometries.push(coverGeo);
  const rightBoardMats = [
    frontCoverMat, // +X outer face
    boardMat,
    boardMat,
    boardMat,
    boardMat,
    boardMat,
  ];
  const rightBoard = new THREE.Mesh(coverGeo, rightBoardMats);
  rightBoard.position.set(thickness / 2 - boardThick / 2, height / 2, 0);
  rightBoard.castShadow = true;
  rightBoard.receiveShadow = true;
  group.add(rightBoard);

  // 3. Back cover board
  const leftBoard = new THREE.Mesh(coverGeo, boardMat);
  leftBoard.position.set(-thickness / 2 + boardThick / 2, height / 2, 0);
  leftBoard.castShadow = true;
  leftBoard.receiveShadow = true;
  group.add(leftBoard);

  // 4. Spine facing +Z (toward the reader standing in front of the bookcase!)
  const spineGeo = new THREE.BoxGeometry(thickness, height, 0.018);
  disposables.geometries.push(spineGeo);
  const spineMesh = new THREE.Mesh(spineGeo, [
    boardMat,
    boardMat,
    boardMat,
    boardMat,
    spineMat, // +Z face
    boardMat,
  ]);
  spineMesh.position.set(0, height / 2, depth / 2 - 0.006);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  group.add(spineMesh);

  // 5. Raised antique spine binding ribs (2 gilded accent ridges)
  const ribGeo = new THREE.BoxGeometry(thickness + 0.005, 0.012, 0.014);
  disposables.geometries.push(ribGeo);
  for (const ribFactor of [0.16, 0.84]) {
    const rib = new THREE.Mesh(ribGeo, brassMat);
    rib.position.set(0, height * ribFactor, depth / 2 + 0.003);
    group.add(rib);
  }

  // 6. Crimson silk bookmark ribbon on books currently being read or bookmarked
  if (book.status === 'reading' || book.bookmarks.length > 0) {
    const ribbonTopGeo = new THREE.BoxGeometry(0.016, 0.008, 0.07);
    const ribbonTailGeo = new THREE.BoxGeometry(0.018, 0.14, 0.004);
    disposables.geometries.push(ribbonTopGeo, ribbonTailGeo);

    const ribbonTop = new THREE.Mesh(ribbonTopGeo, ribbonMat);
    ribbonTop.position.set(0, height - 0.008, depth / 2 - 0.03);
    group.add(ribbonTop);

    const ribbonTail = new THREE.Mesh(ribbonTailGeo, ribbonMat);
    ribbonTail.position.set(0, height - 0.072, depth / 2 + 0.008);
    ribbonTail.rotation.x = -0.05;
    group.add(ribbonTail);
  }

  // 7. Invisible simplified raycast proxy box on Layer 1 for fast, forgiving click/tap selection
  const hitGeo = new THREE.BoxGeometry(
    Math.max(0.14, thickness + 0.03),
    height + 0.03,
    depth + 0.05,
  );
  const hitMat = new THREE.MeshBasicMaterial({visible: false});
  disposables.geometries.push(hitGeo);
  disposables.materials.push(hitMat);
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, height / 2, 0);
  hitMesh.layers.set(1);
  hitMesh.userData.bookId = book.id;
  group.add(hitMesh);

  return {group, hitMesh, thickness, height, depth};
}

/**
 * Composite multi-part classical Banker's Brass Reading Lamp (base, fluted stem,
 * brass swivel arms, warm glowing emerald/amber glass shade, inner filament bulb).
 */
function buildBankerLamp(
  brassMat: THREE.MeshStandardMaterial,
  darkWoodMat: THREE.MeshStandardMaterial,
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  },
): {group: THREE.Group; shadeMaterial: THREE.MeshStandardMaterial} {
  const group = new THREE.Group();

  // Weighted stepped brass base (LatheGeometry)
  const baseProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.19, 0.0),
    new THREE.Vector2(0.19, 0.025),
    new THREE.Vector2(0.15, 0.05),
    new THREE.Vector2(0.08, 0.07),
    new THREE.Vector2(0.04, 0.09),
  ];
  const baseGeo = new THREE.LatheGeometry(baseProfile, 24);
  disposables.geometries.push(baseGeo);
  const baseMesh = new THREE.Mesh(baseGeo, brassMat);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  // Turned walnut accent collar
  const collarGeo = new THREE.CylinderGeometry(0.034, 0.04, 0.07, 16);
  disposables.geometries.push(collarGeo);
  const collar = new THREE.Mesh(collarGeo, darkWoodMat);
  collar.position.y = 0.12;
  group.add(collar);

  // Vertical brass stem
  const stemGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.34, 16);
  disposables.geometries.push(stemGeo);
  const stem = new THREE.Mesh(stemGeo, brassMat);
  stem.position.y = 0.31;
  stem.castShadow = true;
  group.add(stem);

  // Brass top crossbar holding shade
  const barGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.28, 12);
  barGeo.rotateZ(Math.PI / 2);
  disposables.geometries.push(barGeo);
  const bar = new THREE.Mesh(barGeo, brassMat);
  bar.position.set(0, 0.48, 0.04);
  group.add(bar);

  // Classic curved emerald-amber glowing banker's glass shade
  const shadeGeo = new THREE.CylinderGeometry(
    0.11,
    0.11,
    0.34,
    20,
    1,
    true,
    -Math.PI * 0.15,
    Math.PI * 1.15,
  );
  shadeGeo.rotateZ(Math.PI / 2);
  const shadeMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#235E42'),
    emissive: new THREE.Color('#F3A847'),
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  disposables.geometries.push(shadeGeo);
  disposables.materials.push(shadeMaterial);
  const shade = new THREE.Mesh(shadeGeo, shadeMaterial);
  shade.position.set(0, 0.48, 0.05);
  shade.rotation.x = 0.28;
  shade.castShadow = true;
  group.add(shade);

  // Warm inner bulb glow
  const bulbGeo = new THREE.SphereGeometry(0.036, 12, 12);
  const bulbMat = new THREE.MeshBasicMaterial({color: '#FFE5B4'});
  disposables.geometries.push(bulbGeo);
  disposables.materials.push(bulbMat);
  const bulb = new THREE.Mesh(bulbGeo, bulbMat);
  bulb.position.set(0, 0.45, 0.05);
  group.add(bulb);

  return {group, shadeMaterial};
}

/**
 * Composite 4-part antique brass & walnut desktop globe placed on a shelf corner or study table.
 */
function buildAntiqueGlobe(
  brassMat: THREE.MeshStandardMaterial,
  darkWoodMat: THREE.MeshStandardMaterial,
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  },
): THREE.Group {
  const group = new THREE.Group();

  // Base
  const baseGeo = new THREE.CylinderGeometry(0.08, 0.105, 0.032, 20);
  disposables.geometries.push(baseGeo);
  const base = new THREE.Mesh(baseGeo, darkWoodMat);
  base.position.y = 0.016;
  group.add(base);

  // Brass pedestal
  const pedGeo = new THREE.CylinderGeometry(0.014, 0.022, 0.075, 14);
  disposables.geometries.push(pedGeo);
  const ped = new THREE.Mesh(pedGeo, brassMat);
  ped.position.y = 0.068;
  group.add(ped);

  // Brass meridian arc
  const arcGeo = new THREE.TorusGeometry(0.145, 0.009, 10, 28, Math.PI * 1.15);
  disposables.geometries.push(arcGeo);
  const arc = new THREE.Mesh(arcGeo, brassMat);
  arc.position.y = 0.24;
  arc.rotation.z = -Math.PI * 0.57;
  group.add(arc);

  // Parchment antique globe sphere
  const sphereGeo = new THREE.SphereGeometry(0.125, 22, 18);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: '#C7AE82',
    roughness: 0.48,
    metalness: 0.08,
  });
  disposables.geometries.push(sphereGeo);
  disposables.materials.push(sphereMat);
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphere.position.y = 0.24;
  sphere.rotation.z = 0.35;
  sphere.castShadow = true;
  group.add(sphere);

  return group;
}

/**
 * Builds an antique brass bookend (vertical L-plate + turned sphere finial).
 */
function buildBrassBookend(
  brassMat: THREE.MeshStandardMaterial,
  disposables: {geometries: THREE.BufferGeometry[]},
): THREE.Group {
  const group = new THREE.Group();
  const baseGeo = new THREE.BoxGeometry(0.11, 0.012, 0.22);
  const wallGeo = new THREE.BoxGeometry(0.016, 0.22, 0.2);
  const orbGeo = new THREE.SphereGeometry(0.04, 14, 14);
  disposables.geometries.push(baseGeo, wallGeo, orbGeo);

  const base = new THREE.Mesh(baseGeo, brassMat);
  base.position.set(0, 0.006, 0);
  const wall = new THREE.Mesh(wallGeo, brassMat);
  wall.position.set(-0.045, 0.11, 0);
  const orb = new THREE.Mesh(orbGeo, brassMat);
  orb.position.set(0.01, 0.055, 0);

  group.add(base, wall, orb);
  return group;
}

/**
 * Builds subtle archival filler volumes tucked neatly on shelf ends so the library
 * feels richly populated without ever competing with the user's real books.
 */
function buildDecorativeFillerCluster(
  count: number,
  seedPrefix: string,
  pageBlockMat: THREE.MeshStandardMaterial,
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  },
): {group: THREE.Group; totalWidth: number} {
  const group = new THREE.Group();
  let xCursor = 0;

  for (let i = 0; i < count; i++) {
    const r = seededUnit(seedPrefix, i * 19 + 3);
    const w = 0.068 + r * 0.032;
    const h = 0.44 + seededUnit(seedPrefix, i * 29 + 7) * 0.13;
    const d = 0.36 + r * 0.04;

    const colorHex = FILLER_PALETTE[Math.floor(r * FILLER_PALETTE.length)];
    const coverMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.78,
      metalness: 0.04,
    });
    disposables.materials.push(coverMat);

    const bookGeo = new THREE.BoxGeometry(w, h, d);
    const topPageGeo = new THREE.BoxGeometry(w - 0.012, 0.01, d - 0.018);
    disposables.geometries.push(bookGeo, topPageGeo);

    const mesh = new THREE.Mesh(bookGeo, coverMat);
    mesh.position.set(xCursor + w / 2, h / 2, -0.02);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const topPage = new THREE.Mesh(topPageGeo, pageBlockMat);
    topPage.position.set(xCursor + w / 2, h - 0.002, -0.024);
    group.add(topPage);

    xCursor += w + 0.008;
  }

  return {group, totalWidth: xCursor};
}

/**
 * Builds the entire Grand Classical 3D Library Room + Bookcase + User's Categorized Books.
 */
export function buildLibraryScene(
  books: Book[],
  shelves: string[],
  maxAnisotropy: number,
  onAsyncTextureUpdate: () => void,
): LibrarySceneArtifacts {
  const disposables = {
    geometries: [] as THREE.BufferGeometry[],
    materials: [] as THREE.Material[],
    textures: [] as THREE.Texture[],
  };

  const rootGroup = new THREE.Group();

  // Shared PBR textures & materials
  const walnutTex = createWalnutWoodTexture(maxAnisotropy, false);
  const darkWalnutTex = createWalnutWoodTexture(maxAnisotropy, true);
  const oakFloorTex = createOakFloorTexture(maxAnisotropy);
  const rugTex = createStudyRugTexture(maxAnisotropy);
  const pageBlockTex = createPageBlockTexture(maxAnisotropy);
  disposables.textures.push(walnutTex, darkWalnutTex, oakFloorTex, rugTex, pageBlockTex);

  const walnutMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.48,
    metalness: 0.05,
  });
  const darkWalnutMat = new THREE.MeshStandardMaterial({
    map: darkWalnutTex,
    roughness: 0.56,
    metalness: 0.05,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D4AE6A'),
    roughness: 0.24,
    metalness: 0.88,
  });
  const pageBlockMat = new THREE.MeshStandardMaterial({
    map: pageBlockTex,
    roughness: 0.88,
    metalness: 0.0,
  });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9E2626'),
    roughness: 0.52,
    metalness: 0.06,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    map: oakFloorTex,
    roughness: 0.54,
    metalness: 0.04,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    map: rugTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2E241C'),
    roughness: 0.88,
    metalness: 0.02,
  });
  disposables.materials.push(
    walnutMat,
    darkWalnutMat,
    brassMat,
    pageBlockMat,
    ribbonMat,
    floorMat,
    rugMat,
    wallMat,
  );

  // Organize shelves (top shelf = first shelf category, descending naturally!)
  // Also include any book's shelf name that might not be in `shelves`
  const orderedShelves: string[] = [...shelves];
  for (const b of books) {
    if (b.shelf && !orderedShelves.includes(b.shelf)) {
      orderedShelves.push(b.shelf);
    }
  }
  const shelfCount = Math.max(3, Math.min(6, orderedShelves.length));
  const activeShelves = orderedShelves.slice(0, shelfCount);

  const bookcaseHeight = BASE_PLINTH_H + shelfCount * SHELF_SPACING + 0.34;

  // === 1. ROOM INTERIOR (Oak Floor, Woven Rug, Wainscoted Study Wall) ===
  const floorGeo = new THREE.PlaneGeometry(24, 18);
  floorGeo.rotateX(-Math.PI / 2);
  disposables.geometries.push(floorGeo);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set(0, 0, 2);
  floorMesh.receiveShadow = true;
  rootGroup.add(floorMesh);

  // Woven Persian reading rug slightly elevated above floor (no Z-fighting)
  const rugGeo = new THREE.BoxGeometry(5.8, 0.018, 3.4);
  disposables.geometries.push(rugGeo);
  const rugMesh = new THREE.Mesh(rugGeo, rugMat);
  rugMesh.position.set(0, 0.015, 2.25);
  rugMesh.receiveShadow = true;
  rootGroup.add(rugMesh);

  // Back architectural study wall
  const backWallGeo = new THREE.PlaneGeometry(24, 10);
  disposables.geometries.push(backWallGeo);
  const backWall = new THREE.Mesh(backWallGeo, wallMat);
  backWall.position.set(0, 5, -BOOKCASE_DEPTH / 2 - 0.06);
  backWall.receiveShadow = true;
  rootGroup.add(backWall);

  // Lower wall wood wainscoting dado rail
  const dadoGeo = new THREE.BoxGeometry(24, 0.09, 0.08);
  disposables.geometries.push(dadoGeo);
  const dadoRail = new THREE.Mesh(dadoGeo, darkWalnutMat);
  dadoRail.position.set(0, 1.45, -BOOKCASE_DEPTH / 2 - 0.02);
  rootGroup.add(dadoRail);

  // === 2. GRAND CLASSICAL WALNUT BOOKCASE (Multi-part Architecture) ===
  const bookcaseGroup = new THREE.Group();
  rootGroup.add(bookcaseGroup);

  // Back recessed wood panel
  const backPanelGeo = new THREE.BoxGeometry(
    BOOKCASE_WIDTH - 0.16,
    bookcaseHeight - 0.12,
    0.05,
  );
  disposables.geometries.push(backPanelGeo);
  const backPanel = new THREE.Mesh(backPanelGeo, darkWalnutMat);
  backPanel.position.set(0, bookcaseHeight / 2, -BOOKCASE_DEPTH / 2 + 0.025);
  backPanel.receiveShadow = true;
  bookcaseGroup.add(backPanel);

  // Heavy plinth base + brass toe kick strip
  const plinthGeo = new THREE.BoxGeometry(
    BOOKCASE_WIDTH + 0.22,
    BASE_PLINTH_H,
    BOOKCASE_DEPTH + 0.1,
  );
  const toeKickGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH + 0.24, 0.032, 0.02);
  disposables.geometries.push(plinthGeo, toeKickGeo);
  const plinth = new THREE.Mesh(plinthGeo, darkWalnutMat);
  plinth.position.set(0, BASE_PLINTH_H / 2, 0.03);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  bookcaseGroup.add(plinth);

  const toeKick = new THREE.Mesh(toeKickGeo, brassMat);
  toeKick.position.set(0, 0.025, BOOKCASE_DEPTH / 2 + 0.08);
  bookcaseGroup.add(toeKick);

  // Left & Right fluted side columns with capitals
  const sideWallGeo = new THREE.BoxGeometry(0.16, bookcaseHeight - BASE_PLINTH_H, BOOKCASE_DEPTH);
  const pilasterGeo = new THREE.BoxGeometry(0.2, bookcaseHeight - BASE_PLINTH_H, 0.08);
  const capitalGeo = new THREE.BoxGeometry(0.26, 0.12, 0.14);
  disposables.geometries.push(sideWallGeo, pilasterGeo, capitalGeo);

  for (const side of [-1, 1]) {
    const xPos = side * (BOOKCASE_WIDTH / 2 - 0.06);
    const sideWall = new THREE.Mesh(sideWallGeo, walnutMat);
    sideWall.position.set(xPos, BASE_PLINTH_H + (bookcaseHeight - BASE_PLINTH_H) / 2, 0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    bookcaseGroup.add(sideWall);

    const pilaster = new THREE.Mesh(pilasterGeo, darkWalnutMat);
    pilaster.position.set(
      xPos + side * 0.02,
      BASE_PLINTH_H + (bookcaseHeight - BASE_PLINTH_H) / 2,
      BOOKCASE_DEPTH / 2 + 0.02,
    );
    pilaster.castShadow = true;
    bookcaseGroup.add(pilaster);

    const capital = new THREE.Mesh(capitalGeo, walnutMat);
    capital.position.set(
      xPos + side * 0.02,
      bookcaseHeight - 0.22,
      BOOKCASE_DEPTH / 2 + 0.04,
    );
    bookcaseGroup.add(capital);
  }

  // Stepped carved crown cornice molding at the top
  const crownLowerGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH + 0.24, 0.14, BOOKCASE_DEPTH + 0.16);
  const crownUpperGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH + 0.42, 0.12, BOOKCASE_DEPTH + 0.28);
  const crownBrassGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH + 0.28, 0.022, 0.025);
  disposables.geometries.push(crownLowerGeo, crownUpperGeo, crownBrassGeo);

  const crownLower = new THREE.Mesh(crownLowerGeo, walnutMat);
  crownLower.position.set(0, bookcaseHeight - 0.14, 0.06);
  crownLower.castShadow = true;
  bookcaseGroup.add(crownLower);

  const crownUpper = new THREE.Mesh(crownUpperGeo, darkWalnutMat);
  crownUpper.position.set(0, bookcaseHeight - 0.02, 0.11);
  crownUpper.castShadow = true;
  bookcaseGroup.add(crownUpper);

  const crownBrass = new THREE.Mesh(crownBrassGeo, brassMat);
  crownBrass.position.set(0, bookcaseHeight - 0.08, BOOKCASE_DEPTH / 2 + 0.16);
  bookcaseGroup.add(crownBrass);

  // === 3. SHELVES, ENGRAVED BRASS CATEGORY PLAQUES, & USER BOOKS ===
  const shelfRows: ShelfRowMetrics[] = [];
  const interactiveBooks: InteractiveBookRecord[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const shelfStripMaterials: THREE.MeshStandardMaterial[] = [];

  const shelfBoardGeo = new THREE.BoxGeometry(
    BOOKCASE_WIDTH - 0.26,
    SHELF_THICKNESS,
    BOOKCASE_DEPTH - 0.04,
  );
  const shelfLipGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH - 0.22, 0.068, 0.036);
  const plaqueGeo = new THREE.BoxGeometry(1.18, 0.115, 0.018);
  const lightStripGeo = new THREE.BoxGeometry(BOOKCASE_WIDTH - 0.7, 0.016, 0.028);
  disposables.geometries.push(shelfBoardGeo, shelfLipGeo, plaqueGeo, lightStripGeo);

  // Order shelves from TOP (index 0 = first category e.g. أدب وروايات) to BOTTOM
  activeShelves.forEach((shelfName, shelfIdx) => {
    const tierFromBottom = shelfCount - 1 - shelfIdx;
    const shelfTopY = BASE_PLINTH_H + tierFromBottom * SHELF_SPACING;

    // Shelf board (bottom-most sits directly atop plinth; higher ones are horizontal boards)
    if (tierFromBottom > 0) {
      const board = new THREE.Mesh(shelfBoardGeo, walnutMat);
      board.position.set(0, shelfTopY - SHELF_THICKNESS / 2, 0.01);
      board.castShadow = true;
      board.receiveShadow = true;
      bookcaseGroup.add(board);

      const lip = new THREE.Mesh(shelfLipGeo, darkWalnutMat);
      lip.position.set(0, shelfTopY - SHELF_THICKNESS / 2, BOOKCASE_DEPTH / 2 - 0.01);
      bookcaseGroup.add(lip);
    }

    // Warm recessed under-shelf gallery light strip (mounted under the board ABOVE this shelf)
    const stripMat = new THREE.MeshStandardMaterial({
      color: '#FFF1D2',
      emissive: new THREE.Color('#FFBE6B'),
      emissiveIntensity: 1.15,
      roughness: 0.3,
    });
    disposables.materials.push(stripMat);
    shelfStripMaterials.push(stripMat);

    const strip = new THREE.Mesh(lightStripGeo, stripMat);
    strip.position.set(0, shelfTopY + SHELF_SPACING - SHELF_THICKNESS - 0.012, BOOKCASE_DEPTH / 2 - 0.12);
    bookcaseGroup.add(strip);

    // Gather user's real books belonging to this shelf (respecting custom shelfOrder first!)
    const shelfBooks = books
      .filter((b) => b.shelf === shelfName)
      .sort((a, b) => {
        const hasOrderA = typeof a.shelfOrder === 'number';
        const hasOrderB = typeof b.shelfOrder === 'number';
        if (hasOrderA && hasOrderB && a.shelfOrder !== b.shelfOrder) {
          return (a.shelfOrder as number) - (b.shelfOrder as number);
        }
        if (hasOrderA !== hasOrderB) return hasOrderA ? -1 : 1;
        const scoreA = a.status === 'reading' ? 2 : a.lastReadAt ? 1 : 0;
        const scoreB = b.status === 'reading' ? 2 : b.lastReadAt ? 1 : 0;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return (b.lastReadAt || b.addedAt) - (a.lastReadAt || a.addedAt);
      });

    // Engraved Brass Category Plaque centered on the front shelf bevel!
    const plaqueTex = createShelfPlaqueTexture(shelfName, shelfBooks.length, maxAnisotropy);
    disposables.textures.push(plaqueTex);
    const plaqueFrontMat = new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.44,
      metalness: 0.36,
    });
    disposables.materials.push(plaqueFrontMat);

    const plaque = new THREE.Mesh(plaqueGeo, [
      brassMat,
      brassMat,
      brassMat,
      brassMat,
      plaqueFrontMat,
      brassMat,
    ]);
    plaque.position.set(
      0,
      shelfTopY - (tierFromBottom === 0 ? 0.075 : SHELF_THICKNESS * 0.55),
      BOOKCASE_DEPTH / 2 + (tierFromBottom === 0 ? 0.09 : 0.015),
    );
    bookcaseGroup.add(plaque);

    shelfRows.push({
      shelfName,
      shelfIndex: shelfIdx,
      y: shelfTopY,
      centerY: shelfTopY + 0.36,
      bookCount: shelfBooks.length,
    });

    // Place decorative antique filler books neatly at the left edge so user books stand center-stage
    const innerLeft = -BOOKCASE_WIDTH / 2 + 0.28;
    const innerRight = BOOKCASE_WIDTH / 2 - 0.28;

    const leftFillCount = shelfBooks.length > 5 ? 2 : 4;
    const leftFiller = buildDecorativeFillerCluster(
      leftFillCount,
      `left-${shelfName}`,
      pageBlockMat,
      disposables,
    );
    leftFiller.group.position.set(innerLeft, shelfTopY, -0.02);
    bookcaseGroup.add(leftFiller.group);

    // Brass bookend framing the left edge of user books
    const leftBookend = buildBrassBookend(brassMat, disposables);
    leftBookend.position.set(innerLeft + leftFiller.totalWidth + 0.08, shelfTopY, -0.02);
    bookcaseGroup.add(leftBookend);

    // Build and center the user's real books on this shelf!
    const builtUserBooks = shelfBooks.slice(0, 12).map((book) => ({
      book,
      ...buildBookMeshGroup(
        book,
        pageBlockMat,
        ribbonMat,
        brassMat,
        maxAnisotropy,
        disposables,
        onAsyncTextureUpdate,
      ),
    }));

    // Compute total width of user's books (showcase covers slightly angled when <= 4 books on shelf)
    const spacing = 0.06;
    let totalUserWidth = 0;
    const slotWidths = builtUserBooks.map((item, idx) => {
      const isHeroShowcase =
        (item.book.status === 'reading' || idx < 3) && builtUserBooks.length <= 4;
      const w = isHeroShowcase ? Math.max(item.thickness + 0.24, 0.36) : item.thickness + 0.03;
      totalUserWidth += w + spacing;
      return {w, isHeroShowcase};
    });

    let cursorX = -totalUserWidth / 2 + 0.08;
    // Clamp cursor inside available span
    const minStart = innerLeft + leftFiller.totalWidth + 0.22;
    if (cursorX < minStart) cursorX = minStart;

    builtUserBooks.forEach((item, idx) => {
      const {w, isHeroShowcase} = slotWidths[idx];
      const bookX = cursorX + w / 2;
      if (bookX > innerRight - 0.35) return;

      // Gentle showcase rotation on user books so their cover artwork is immediately recognizable!
      const baseRotY = isHeroShowcase ? -0.46 : (seededUnit(item.book.id, 91) - 0.5) * 0.08;
      const baseZ = isHeroShowcase ? 0.05 : 0.01;

      item.group.position.set(bookX, shelfTopY, baseZ);
      item.group.rotation.y = baseRotY;
      bookcaseGroup.add(item.group);

      interactiveBooks.push({
        book: item.book,
        group: item.group,
        hitMesh: item.hitMesh,
        basePosition: new THREE.Vector3(bookX, shelfTopY, baseZ),
        baseRotationY: baseRotY,
        currentPull: 0,
        targetPull: 0,
        currentTurn: 0,
        targetTurn: 0,
        shelfIndex: shelfIdx,
      });
      hitMeshes.push(item.hitMesh);
      cursorX += w + spacing;
    });

    // Right-side decorative touch (antique globe on shelf 1, subtle filler books on other shelves)
    if (shelfIdx === 1) {
      const globe = buildAntiqueGlobe(brassMat, darkWalnutMat, disposables);
      globe.position.set(innerRight - 0.26, shelfTopY, 0.02);
      bookcaseGroup.add(globe);
    } else {
      const rightFillCount = shelfBooks.length > 5 ? 2 : 3;
      const rightFiller = buildDecorativeFillerCluster(
        rightFillCount,
        `right-${shelfName}`,
        pageBlockMat,
        disposables,
      );
      rightFiller.group.position.set(innerRight - rightFiller.totalWidth, shelfTopY, -0.02);
      bookcaseGroup.add(rightFiller.group);
    }
  });

  // === 4. COZY SIDE READING TABLE + CLASSIC BANKER'S LAMP ===
  const tableGroup = new THREE.Group();
  const tableTopGeo = new THREE.CylinderGeometry(0.56, 0.54, 0.055, 28);
  const tableLegGeo = new THREE.CylinderGeometry(0.06, 0.09, 0.78, 16);
  const tableFootGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.06, 20);
  disposables.geometries.push(tableTopGeo, tableLegGeo, tableFootGeo);

  const tableTop = new THREE.Mesh(tableTopGeo, walnutMat);
  tableTop.position.y = 0.82;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  const tableLeg = new THREE.Mesh(tableLegGeo, darkWalnutMat);
  tableLeg.position.y = 0.41;
  const tableFoot = new THREE.Mesh(tableFootGeo, darkWalnutMat);
  tableFoot.position.y = 0.03;
  tableGroup.add(tableTop, tableLeg, tableFoot);

  const {group: lampGroup, shadeMaterial: lampShadeMaterial} = buildBankerLamp(
    brassMat,
    darkWalnutMat,
    disposables,
  );
  lampGroup.position.set(0, 0.85, 0);
  lampGroup.rotation.y = -0.55;
  tableGroup.add(lampGroup);

  tableGroup.position.set(BOOKCASE_WIDTH / 2 + 0.68, 0, 0.62);
  rootGroup.add(tableGroup);

  // Warm reading lamp pool light + bookcase gallery accent light
  const lampLight = new THREE.PointLight('#FFBA6B', 2.6, 8.5, 1.65);
  lampLight.position.set(BOOKCASE_WIDTH / 2 + 0.58, 1.34, 0.78);
  rootGroup.add(lampLight);

  const galleryWarmLight = new THREE.PointLight('#FFD194', 1.5, 9.5, 1.55);
  galleryWarmLight.position.set(0, bookcaseHeight - 0.2, 2.3);
  rootGroup.add(galleryWarmLight);

  // Soft warm volumetric light cone beneath the Banker's Lamp (visible in golden sunset & night lamp modes)
  const lampGlowGeo = new THREE.ConeGeometry(0.68, 0.92, 24, 1, true);
  const lampGlowMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#FFBE6B'),
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.geometries.push(lampGlowGeo);
  disposables.materials.push(lampGlowMaterial);
  const lampGlowCone = new THREE.Mesh(lampGlowGeo, lampGlowMaterial);
  lampGlowCone.position.set(BOOKCASE_WIDTH / 2 + 0.65, 1.04, 0.66);
  rootGroup.add(lampGlowCone);

  // Subtle floating dust motes catching sunlight / warm desk-lamp beam
  const dustCount = 56;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const sx = seededUnit(`dust-x-${i}`, 3);
    const sy = seededUnit(`dust-y-${i}`, 7);
    const sz = seededUnit(`dust-z-${i}`, 13);
    dustPositions[i * 3] = (sx - 0.5) * (BOOKCASE_WIDTH + 1.8);
    dustPositions[i * 3 + 1] = 0.5 + sy * (bookcaseHeight + 0.2);
    dustPositions[i * 3 + 2] = 0.2 + sz * 1.9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMaterial = new THREE.PointsMaterial({
    color: new THREE.Color('#FFE0A6'),
    size: 0.026,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.geometries.push(dustGeo);
  disposables.materials.push(dustMaterial);
  const dustPoints = new THREE.Points(dustGeo, dustMaterial);
  rootGroup.add(dustPoints);

  const dispose = () => {
    disposables.geometries.forEach((g) => g.dispose());
    disposables.materials.forEach((m) => m.dispose());
    disposables.textures.forEach((t) => t.dispose());
  };

  return {
    rootGroup,
    shelfRows,
    interactiveBooks,
    hitMeshes,
    warmLights: [lampLight, galleryWarmLight],
    lampShadeMaterial,
    lampGlowMaterial,
    dustMaterial,
    dustPoints,
    shelfStripMaterials,
    dispose,
  };
}
