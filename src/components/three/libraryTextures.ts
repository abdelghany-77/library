import * as THREE from 'three';
import type {Book} from '../../types/book';

/**
 * Procedural Canvas Textures for the 3D Reading Library.
 * Zero external 404 assets: every wood grain, brass plaque, page stack,
 * leather spine, and book cover texture is rendered crisply in code.
 */

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Rich warm walnut wood grain texture for the classical bookcase.
 */
export function createWalnutWoodTexture(
  maxAnisotropy: number,
  darkVariant = false,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = darkVariant ? '#1D110A' : '#3B2214';
  ctx.fillRect(0, 0, 512, 512);

  // Flowing organic grain fibers
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.045) * 14 + Math.cos(y * 0.017) * 9;
    const shade = (Math.sin(y * 0.13 + wave * 0.05) + 1) * 0.5;
    const alpha = 0.08 + shade * 0.14;
    ctx.fillStyle = shade > 0.5 ? `rgba(14, 7, 3, ${alpha})` : `rgba(124, 74, 38, ${alpha * 0.72})`;
    ctx.fillRect(0, y, 512, 2);
  }

  // Subtle horizontal wood rings & pore flecks
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 42; i++) {
    const baseY = (i / 42) * 512;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(14, 6, 3, 0.28)' : 'rgba(138, 86, 46, 0.15)';
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const offset =
        Math.sin(x * 0.012 + i * 0.7) * 6 + Math.sin(x * 0.032 + i * 1.3) * 2.5;
      if (x === 0) ctx.moveTo(x, baseY + offset);
      else ctx.lineTo(x, baseY + offset);
    }
    ctx.stroke();
  }

  return configureColorTexture(canvas, maxAnisotropy, 1.5, 1.5);
}

/**
 * Warm dark oak plank floor texture.
 */
export function createOakFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#362317';
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset;
      const tone = ((row * 7 + col * 13) % 5) - 2;
      const r = 58 + tone * 5;
      const g = 37 + tone * 3;
      const b = 24 + tone * 2;
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x + 1, y + 1, 254, plankH - 2);

      // Fine grain lines per plank
      ctx.strokeStyle = 'rgba(22, 12, 7, 0.22)';
      ctx.lineWidth = 1;
      for (let gLine = 6; gLine < plankH - 4; gLine += 8) {
        ctx.beginPath();
        ctx.moveTo(x + 2, y + gLine);
        ctx.lineTo(x + 252, y + gLine + Math.sin(row + gLine) * 1.5);
        ctx.stroke();
      }
    }
  }

  return configureColorTexture(canvas, maxAnisotropy, 4, 4);
}

/**
 * Warm classical woven study rug texture.
 */
export function createStudyRugTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep crimson-terracotta wool base
  ctx.fillStyle = '#5E2422';
  ctx.fillRect(0, 0, 512, 512);

  // Ornamental gold & cream inner borders
  ctx.strokeStyle = '#C9A263';
  ctx.lineWidth = 14;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.strokeStyle = '#23333E';
  ctx.lineWidth = 22;
  ctx.strokeRect(48, 48, 416, 416);

  ctx.strokeStyle = '#DFC698';
  ctx.lineWidth = 4;
  ctx.strokeRect(68, 68, 376, 376);

  // Central geometric medallion
  ctx.save();
  ctx.translate(256, 256);
  ctx.fillStyle = '#243540';
  ctx.beginPath();
  ctx.moveTo(0, -110);
  ctx.lineTo(86, 0);
  ctx.lineTo(0, 110);
  ctx.lineTo(-86, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#D7B270';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#8F462A';
  ctx.beginPath();
  ctx.moveTo(0, -56);
  ctx.lineTo(44, 0);
  ctx.lineTo(0, 56);
  ctx.lineTo(-44, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle woven linen cross-hatch
  ctx.fillStyle = 'rgba(255, 245, 225, 0.04)';
  for (let i = 0; i < 512; i += 4) {
    ctx.fillRect(i, 0, 1, 512);
    ctx.fillRect(0, i, 512, 1);
  }

  return configureColorTexture(canvas, maxAnisotropy, 1, 1);
}

/**
 * Engraved brushed-brass shelf category plaque (e.g. "أدب وروايات" · "فكر وفلسفة").
 */
export function createShelfPlaqueTexture(
  shelfName: string,
  bookCount: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;

  // Warm antique bronze-brass plate gradient (high legibility without glare washout)
  const grad = ctx.createLinearGradient(0, 0, 512, 112);
  grad.addColorStop(0, '#856028');
  grad.addColorStop(0.35, '#B88D48');
  grad.addColorStop(0.55, '#C89D56');
  grad.addColorStop(1, '#755320');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 112);

  // Subtle horizontal brushed-metal hairline streaks
  ctx.fillStyle = 'rgba(255, 244, 210, 0.06)';
  for (let y = 2; y < 112; y += 3) {
    ctx.fillRect(0, y, 512, 1);
  }

  // Dark engraved inner frame + corner brass rivets
  ctx.strokeStyle = '#2B1A0B';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 492, 92);

  ctx.fillStyle = '#331E0C';
  for (const [rx, ry] of [
    [26, 56],
    [486, 56],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp engraved deep-espresso Arabic category title
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#180D05';
  ctx.font = 'bold 46px "Amiri", "Tajawal", serif';
  const label = bookCount > 0 ? `${shelfName} · ${bookCount}` : shelfName;
  ctx.fillText(label.slice(0, 26), 256, 58);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Cream cotton paper edge texture for the 3D book page block.
 */
export function createPageBlockTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#EFE6D2';
  ctx.fillRect(0, 0, 128, 256);

  for (let x = 2; x < 128; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(130, 108, 82, 0.24)' : 'rgba(255, 252, 244, 0.35)';
    ctx.fillRect(x, 0, 1.5, 256);
  }

  // Subtle aging vignette near top/bottom edges
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0, 'rgba(110, 84, 54, 0.24)');
  vGrad.addColorStop(0.08, 'rgba(110, 84, 54, 0)');
  vGrad.addColorStop(0.92, 'rgba(110, 84, 54, 0)');
  vGrad.addColorStop(1, 'rgba(110, 84, 54, 0.24)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 256);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Cloth/leather spine texture with embossed gold bands & crisp vertical/horizontal title.
 */
export function createBookSpineTexture(
  book: Book,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Rich clothbound spine gradient (darker along hinges)
  const base = book.coverAccent || '#4A2B1D';
  const grad = ctx.createLinearGradient(0, 0, 160, 0);
  grad.addColorStop(0, '#140E0B');
  grad.addColorStop(0.18, base);
  grad.addColorStop(0.5, base);
  grad.addColorStop(0.84, base);
  grad.addColorStop(1, '#140E0B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 160, 512);

  // Subtle woven bookcloth grain
  ctx.fillStyle = 'rgba(255, 245, 225, 0.045)';
  for (let y = 0; y < 512; y += 4) {
    ctx.fillRect(0, y, 160, 1);
  }

  // Gold gilded decorative spine bands
  ctx.fillStyle = '#D9B675';
  for (const bandY of [42, 54, 428, 440]) {
    ctx.fillRect(18, bandY, 124, 4);
  }

  // Subtle progress gold bar near bottom spine for books in progress
  if (book.progressPercent > 0) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(26, 464, 108, 10);
    ctx.fillStyle = book.progressPercent >= 100 ? '#5FA372' : '#E3B263';
    ctx.fillRect(26, 464, Math.max(8, (108 * Math.min(100, book.progressPercent)) / 100), 10);
  }

  // Rotated crisp gold spine title
  ctx.save();
  ctx.translate(80, 242);
  ctx.rotate(-Math.PI / 2);
  ctx.direction = book.language === 'ar' ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F5E4C3';
  ctx.font =
    book.language === 'ar'
      ? 'bold 28px "Amiri", "Tajawal", serif'
      : 'bold 22px "Lora", Georgia, serif';
  const shortTitle = book.title.length > 26 ? `${book.title.slice(0, 24)}…` : book.title;
  ctx.fillText(shortTitle, 0, -6);

  ctx.fillStyle = 'rgba(235, 212, 173, 0.78)';
  ctx.font =
    book.language === 'ar'
      ? '16px "Tajawal", sans-serif'
      : '14px "Lora", Georgia, serif';
  const shortAuthor = book.author.length > 22 ? `${book.author.slice(0, 20)}…` : book.author;
  ctx.fillText(shortAuthor, 0, 24);
  ctx.restore();

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Embossed linen hardcover front-cover texture, upgraded asynchronously if the book has a real coverUrl!
 */
export function createBookFrontCoverTexture(
  book: Book,
  maxAnisotropy: number,
  onImageUpdated?: () => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 460;
  const ctx = canvas.getContext('2d')!;

  const drawProceduralCover = () => {
    const base = book.coverAccent || '#3D271B';
    const grad = ctx.createLinearGradient(0, 0, 320, 460);
    grad.addColorStop(0, base);
    grad.addColorStop(1, '#1A120D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 320, 460);

    // Classic archival double gold border
    ctx.strokeStyle = 'rgba(229, 201, 155, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, 284, 424);
    ctx.strokeStyle = 'rgba(229, 201, 155, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(26, 26, 268, 408);

    // Title
    ctx.direction = book.language === 'ar' ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FAF2E3';
    ctx.font =
      book.language === 'ar'
        ? 'bold 34px "Amiri", "Tajawal", serif'
        : 'bold 26px "Lora", Georgia, serif';

    const words = book.title.split(' ');
    const lines: string[] = [];
    let curr = '';
    for (const w of words) {
      const next = curr ? `${curr} ${w}` : w;
      if (next.length > 18 && curr) {
        lines.push(curr);
        curr = w;
      } else {
        curr = next;
      }
      if (lines.length >= 3) break;
    }
    if (curr && lines.length < 4) lines.push(curr);

    const startY = 185 - ((lines.length - 1) * 40) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, 160, startY + idx * 42);
    });

    // Gold ornament divider
    ctx.fillStyle = '#D9B675';
    ctx.fillRect(120, 330, 80, 2.5);

    // Author
    ctx.fillStyle = 'rgba(235, 217, 186, 0.85)';
    ctx.font =
      book.language === 'ar'
        ? '20px "Tajawal", sans-serif'
        : '17px "Lora", Georgia, serif';
    ctx.fillText(book.author.slice(0, 26), 160, 366);
  };

  drawProceduralCover();
  const texture = configureColorTexture(canvas, maxAnisotropy);

  // If the book has a local/data/starter cover artwork, composite it cleanly onto the cover canvas
  if (book.coverUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      ctx.drawImage(img, 0, 0, 320, 460);
      // Subtle bottom scrim + title plate so cover remains clearly readable in 3D lighting
      const scrim = ctx.createLinearGradient(0, 310, 0, 460);
      scrim.addColorStop(0, 'rgba(18, 12, 8, 0)');
      scrim.addColorStop(1, 'rgba(18, 12, 8, 0.82)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 310, 320, 150);

      ctx.direction = book.language === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FAF2E3';
      ctx.font =
        book.language === 'ar'
          ? 'bold 26px "Amiri", "Tajawal", serif'
          : 'bold 21px "Lora", Georgia, serif';
      ctx.fillText(book.title.slice(0, 24), 160, 412);

      texture.needsUpdate = true;
      onImageUpdated?.();
    };
    img.src = book.coverUrl;
  }

  return texture;
}
