import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {Book, BookChapter, BookContent, BookLanguage, BookSource} from '../types/book';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PDF_ASSET_BASE = import.meta.env.BASE_URL || '/';

export const PDFJS_DOC_OPTIONS = {
  cMapUrl: `${PDF_ASSET_BASE}pdfjs/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${PDF_ASSET_BASE}pdfjs/standard_fonts/`,
  // Render embedded Arabic/TrueType/CFF font glyphs directly as exact vector paths on canvas.
  // Prevents Chrome/Android HarfBuzz from re-shaping pre-positioned Arabic glyphs (which causes
  // overlapping and split letters in Calibre/Word/InDesign Arabic PDFs).
  disableFontFace: true,
};

const COVER_ACCENTS = [
  '#1E3252',
  '#5C2630',
  '#1D4334',
  '#6E4726',
  '#3A2F4A',
  '#2B444E',
  '#5A3921',
];

export function pickCoverAccent(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COVER_ACCENTS[Math.abs(hash) % COVER_ACCENTS.length];
}

export function detectLanguage(text: string, hint?: string): BookLanguage {
  if (hint && (hint.toLowerCase().startsWith('ar') || hint.toLowerCase().includes('arab'))) {
    return 'ar';
  }
  const sample = text.slice(0, 3000);
  const arabicMatches = sample.match(/[\u0600-\u06FF]/g) || [];
  const latinMatches = sample.match(/[A-Za-z]/g) || [];
  if (arabicMatches.length > latinMatches.length * 0.45 && arabicMatches.length > 15) {
    return 'ar';
  }
  return 'en';
}

/**
 * Detects severely garbled Arabic OCR output (e.g. Archive.org ABBYY derivative EPUBs
 * producing broken words like "فك رث", "تبتل-ع", "ض.نحمة", "القي ام", "الخط ير").
 */
export function isGarbledArabicOcr(text: string): boolean {
  const sample = text.slice(0, 5000);
  const arabicChars = sample.match(/[\u0600-\u06FF]/g);
  if (!arabicChars || arabicChars.length < 120) return false;

  // 1. Replacement chars indicate broken encoding
  const replacementCount = (sample.match(/\uFFFD/g) || []).length;
  if (replacementCount >= 4) return true;

  // 2. Stray punctuation/digits embedded inside Arabic words (e.g., "تبتل-ع", "ض.نحمة")
  const midWordNoise = (
    sample.match(/[\u0621-\u063A\u0641-\u064A][-.*•~|/\\+_=0-9][\u0621-\u063A\u0641-\u064A]/g) || []
  ).length;

  // 3. Fragmented standalone single Arabic letters (excluding legitimate "و" and "أ")
  const tokens = sample.split(/\s+/).filter((t) => /[\u0621-\u064A]/.test(t));
  if (tokens.length < 30) return false;

  let brokenSingles = 0;
  let strayTwoLetterFragments = 0;
  for (const rawTok of tokens) {
    const clean = rawTok.replace(/[^\u0621-\u063A\u0641-\u064A]/g, '');
    if (clean.length === 1 && clean !== 'و' && clean !== 'أ' && clean !== 'ا') {
      brokenSingles++;
    } else if (clean.length === 2 && !/^(في|من|عن|أن|إن|ما|لا|لم|لن|قد|هو|هي|هم|كل|مع|أو|أم|بل|ثم|إذ|لو|يا|به|له|بي|لي|كم|هل|ذو|ذي|ذا|أب|أخ|يد|دم|فم|عد|رد|مد|شد|سد|ود|جد|حد|غد|بد)$/.test(clean)) {
      strayTwoLetterFragments++;
    }
  }

  const singleRate = brokenSingles / tokens.length;
  const twoFragRate = strayTwoLetterFragments / tokens.length;
  const noisePer100Tokens = (midWordNoise / tokens.length) * 100;

  return (
    singleRate >= 0.032 ||
    noisePer100Tokens >= 1.5 ||
    (singleRate >= 0.018 && twoFragRate >= 0.09)
  );
}

function resolveRelativePath(basePath: string, relativePath: string): string {
  const baseParts = basePath.split('/').slice(0, -1);
  const relParts = relativePath.split('/');
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

function cleanTextLine(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function isBoilerplateNoiseLine(txt: string): boolean {
  if (!txt || txt.length < 2) return true;
  if (/^\[\[.*\]\]$/.test(txt)) return true;
  if (/^[\s{}\.;:,#\-]+$/.test(txt)) return true;
  if (/\.mw-parser-output|white-space:\s*nowrap|grid-column:|break-inside:/i.test(txt)) return true;
  if (
    /^(نزل نسخة مطبوعة|هذا العمل غير مكتمل|تستطيع المساعدة بنقل وكتابة الصفحات|►\s*ويكي مصدر|انظر صفحات المساعدة|حول هذا الكتاب|مُصدَّر من ويكي مصدر|Exported from Wikisource)/i.test(
      txt,
    )
  ) {
    return true;
  }
  return false;
}

function extractSectionsFromHtml(
  html: string,
  fallbackTitle: string,
): Array<{title: string; paragraphs: string[]}> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Remove non-readable & Wikisource UI boilerplate elements safely
  doc
    .querySelectorAll(
      'script, style, nav, svg, noscript, .noprint, .ws-noexport, .headertemplate, .footertemplate, .mw-empty-elt, .ws-summary, table.headertemplate, #toc, .toc',
    )
    .forEach((el) => el.remove());

  const mainHeadingEl = doc.querySelector('h1, h2, title');
  const defaultTitle = mainHeadingEl
    ? cleanTextLine(mainHeadingEl.textContent || '') || fallbackTitle
    : fallbackTitle;

  const blocks = Array.from(doc.querySelectorAll('h1, h2, h3, p, div, blockquote, li'));
  const sections: Array<{title: string; paragraphs: string[]}> = [];
  let currentTitle = defaultTitle;
  let currentParagraphs: string[] = [];

  const flushSection = () => {
    if (currentParagraphs.length > 0) {
      sections.push({
        title: currentTitle && currentTitle.length < 110 ? currentTitle : fallbackTitle,
        paragraphs: currentParagraphs,
      });
      currentParagraphs = [];
    }
  };

  for (const el of blocks) {
    if (el.tagName === 'DIV' && el.querySelector('p, div, blockquote, h1, h2, h3')) continue;
    const txt = cleanTextLine(el.textContent || '');
    if (isBoilerplateNoiseLine(txt)) continue;

    // Split long single-file Wikisource/EPUB HTML documents at subheadings for clean TOC navigation
    if (
      (el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3') &&
      txt.length >= 2 &&
      txt.length <= 105
    ) {
      if (currentParagraphs.length >= 3) {
        flushSection();
        currentTitle = txt;
      } else if (currentParagraphs.length === 0) {
        currentTitle = txt;
      } else if (currentParagraphs[currentParagraphs.length - 1] !== txt) {
        currentParagraphs.push(txt);
      }
      continue;
    }

    if (currentParagraphs[currentParagraphs.length - 1] !== txt) {
      currentParagraphs.push(txt);
    }
  }
  flushSection();

  if (sections.length === 0) {
    const rawBody = (doc.body?.textContent || '').split(/\n{2,}/);
    const fallbackParas: string[] = [];
    for (const chunk of rawBody) {
      const cleaned = cleanTextLine(chunk);
      if (!isBoilerplateNoiseLine(cleaned)) fallbackParas.push(cleaned);
    }
    if (fallbackParas.length > 0) {
      sections.push({title: defaultTitle, paragraphs: fallbackParas});
    }
  }

  return sections;
}

export function parsePlainTextToChapters(rawText: string, fallbackTitle: string): BookChapter[] {
  // Strip Project Gutenberg header/footer if present
  let text = rawText.replace(/\r\n/g, '\n');
  const startMatch = text.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (startMatch && startMatch.index !== undefined) {
    text = text.slice(startMatch.index + startMatch[0].length);
  }
  const endMatch = text.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (endMatch && endMatch.index !== undefined) {
    text = text.slice(0, endMatch.index);
  }

  const rawBlocks = text
    .split(/\n{2,}/)
    .map((b) => cleanTextLine(b))
    .filter((b) => b.length > 0);

  const chapterHeadingRegex =
    /^(?:chapter\s+[0-9ivxlcdm]+|book\s+[0-9ivxlcdm]+|part\s+[0-9ivxlcdm]+|الفصل\s+\S+|الباب\s+\S+|الجزء\s+\S+|القسم\s+\S+|مقدمة|تمهيد)/i;

  const chapters: BookChapter[] = [];
  let currentTitle = fallbackTitle;
  let currentParagraphs: string[] = [];

  const flush = () => {
    if (currentParagraphs.length > 0) {
      chapters.push({
        id: `ch-${chapters.length + 1}`,
        title: currentTitle || `القسم ${chapters.length + 1}`,
        paragraphs: currentParagraphs,
      });
      currentParagraphs = [];
    }
  };

  for (const block of rawBlocks) {
    if (block.length < 95 && chapterHeadingRegex.test(block)) {
      flush();
      currentTitle = block;
      continue;
    }
    currentParagraphs.push(block);
    // Keep very long flat text files cleanly chunked into navigable sections
    if (currentParagraphs.length >= 45) {
      flush();
      currentTitle = `القسم ${chapters.length + 1}`;
    }
  }
  flush();

  if (chapters.length === 0) {
    chapters.push({
      id: 'ch-1',
      title: fallbackTitle,
      paragraphs: [cleanTextLine(rawText).slice(0, 4000) || 'لا يوجد نص مقروء داخل هذا الملف.'],
    });
  }

  return chapters;
}

export async function parseEpubBuffer(
  buffer: ArrayBuffer,
  fallbackMeta: {
    title: string;
    author?: string;
    coverUrl?: string;
    shelf?: string;
    source?: BookSource;
    languageHint?: string;
  },
): Promise<{book: Book; content: BookContent}> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  let opfPath = '';
  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const containerXml = await containerFile.async('string');
    const containerDoc = parser.parseFromString(containerXml, 'application/xml');
    const rootfile = containerDoc.querySelector('rootfile');
    opfPath = rootfile?.getAttribute('full-path') || '';
  }

  if (!opfPath) {
    const foundOpf = Object.keys(zip.files).find((name) => name.toLowerCase().endsWith('.opf'));
    if (foundOpf) opfPath = foundOpf;
  }

  let title = fallbackMeta.title;
  let author = fallbackMeta.author || 'مؤلف غير معروف';
  let languageHint = fallbackMeta.languageHint || '';
  let extractedCover: string | undefined = fallbackMeta.coverUrl;
  const chapters: BookChapter[] = [];

  if (opfPath && zip.file(opfPath)) {
    const opfXml = await zip.file(opfPath)!.async('string');
    const opfDoc = parser.parseFromString(opfXml, 'application/xml');

    const titleEl = opfDoc.querySelector('title, dc\\:title');
    if (titleEl?.textContent?.trim()) title = titleEl.textContent.trim();

    const creatorEl = opfDoc.querySelector('creator, dc\\:creator');
    if (creatorEl?.textContent?.trim()) author = creatorEl.textContent.trim();

    const langEl = opfDoc.querySelector('language, dc\\:language');
    if (langEl?.textContent?.trim()) languageHint = langEl.textContent.trim();

    const manifest = new Map<string, {href: string; mediaType: string; properties?: string}>();
    opfDoc.querySelectorAll('manifest > item').forEach((item) => {
      const id = item.getAttribute('id') || '';
      const href = item.getAttribute('href') || '';
      const mediaType = item.getAttribute('media-type') || '';
      const properties = item.getAttribute('properties') || '';
      if (id && href) manifest.set(id, {href, mediaType, properties});
    });

    // Try extracting embedded EPUB cover image
    if (!extractedCover) {
      const coverMeta = opfDoc.querySelector('meta[name="cover"]');
      const coverId = coverMeta?.getAttribute('content');
      let coverHref = coverId ? manifest.get(coverId)?.href : undefined;
      let coverMime = coverId ? manifest.get(coverId)?.mediaType : undefined;

      if (!coverHref) {
        for (const [, entry] of manifest) {
          if (
            entry.properties?.includes('cover-image') ||
            (entry.mediaType.startsWith('image/') && entry.href.toLowerCase().includes('cover'))
          ) {
            coverHref = entry.href;
            coverMime = entry.mediaType;
            break;
          }
        }
      }

      if (coverHref) {
        const coverFullPath = resolveRelativePath(opfPath, decodeURIComponent(coverHref));
        const coverEntry = zip.file(coverFullPath) || zip.file(coverHref);
        if (coverEntry) {
          const base64 = await coverEntry.async('base64');
          extractedCover = `data:${coverMime || 'image/jpeg'};base64,${base64}`;
        }
      }
    }

    const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
      .map((ref) => ref.getAttribute('idref') || '')
      .filter(Boolean);

    const isFrontMatterSkip = (href: string) =>
      /(^|\/)(title|about|nav|toc|colophon|cover)\d*\.x?html?$/i.test(href);

    for (const idref of spineRefs) {
      const item = manifest.get(idref);
      if (!item || (!item.mediaType.includes('html') && !item.href.match(/\.(x?html?|htm)$/i))) {
        continue;
      }
      if (isFrontMatterSkip(item.href) && spineRefs.length > 2) continue;
      const fullPath = resolveRelativePath(opfPath, decodeURIComponent(item.href));
      const zipEntry = zip.file(fullPath) || zip.file(item.href);
      if (!zipEntry) continue;

      const htmlStr = await zipEntry.async('string');
      const extractedSections = extractSectionsFromHtml(htmlStr, `الفصل ${chapters.length + 1}`);
      for (const sec of extractedSections) {
        if (sec.paragraphs.length > 0) {
          chapters.push({
            id: `epub-ch-${chapters.length + 1}`,
            title: sec.title && sec.title.length < 100 ? sec.title : `الفصل ${chapters.length + 1}`,
            paragraphs: sec.paragraphs,
          });
        }
      }
    }
  }

  // Fallback: scan any HTML files in archive if spine extraction returned empty
  if (chapters.length === 0) {
    const htmlFiles = Object.keys(zip.files)
      .filter(
        (name) =>
          /\.(x?html?|htm)$/i.test(name) &&
          !/(toc|nav|about|title)\.x?html?$/i.test(name.toLowerCase()),
      )
      .sort();
    for (const fileName of htmlFiles) {
      const htmlStr = await zip.file(fileName)!.async('string');
      const extractedSections = extractSectionsFromHtml(htmlStr, `الفصل ${chapters.length + 1}`);
      for (const sec of extractedSections) {
        if (sec.paragraphs.length > 0) {
          chapters.push({
            id: `epub-ch-${chapters.length + 1}`,
            title: sec.title || `الفصل ${chapters.length + 1}`,
            paragraphs: sec.paragraphs,
          });
        }
      }
    }
  }

  if (chapters.length === 0) {
    throw new Error('لم يتم العثور على نص مقروء داخل ملف EPUB.');
  }

  const sampleText = chapters
    .slice(0, 3)
    .flatMap((c) => c.paragraphs.slice(0, 4))
    .join(' ');
  const language = detectLanguage(sampleText, languageHint);
  const bookId = `book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const totalChars = chapters.reduce(
    (sum, c) => sum + c.paragraphs.reduce((ps, p) => ps + p.length, 0),
    0,
  );
  const estimatedPages = Math.max(1, Math.ceil(totalChars / 950));

  const book: Book = {
    id: bookId,
    title,
    author,
    language,
    direction: language === 'ar' ? 'rtl' : 'ltr',
    coverUrl: extractedCover,
    coverAccent: pickCoverAccent(title),
    category: language === 'ar' ? 'كتاب عربي' : 'English Book',
    shelf: fallbackMeta.shelf || 'أدب وروايات',
    status: 'want',
    source: fallbackMeta.source || 'epub',
    addedAt: Date.now(),
    lastReadAt: null,
    currentPage: 0,
    totalPages: estimatedPages,
    currentChapterIndex: 0,
    currentChapterTitle: chapters[0]?.title,
    charOffset: 0,
    progressPercent: 0,
    readingSeconds: 0,
    bookmarks: [],
    highlights: [],
  };

  return {
    book,
    content: {
      bookId,
      kind: 'chapters',
      chapters,
    },
  };
}

function normalizePdfArabicText(str: string): string {
  return str
    // Fix diacritics/hamza placed right before Lam-Alif presentation forms (e.g. ٔﻻ -> لأ, ًﻻ -> لاً)
    .replace(/([\u064B-\u0652])[\uFEFB\uFEFC]/g, 'لا$1')
    .replace(/\u0654[\uFEFB\uFEFC]/g, 'لأ')
    .replace(/\u0655[\uFEFB\uFEFC]/g, 'لإ')
    .replace(/\u0653[\uFEFB\uFEFC]/g, 'لآ')
    .normalize('NFKC')
    .replace(/\u0654لا/g, 'لأ')
    .replace(/\u0655لا/g, 'لإ')
    .replace(/\u0653لا/g, 'لآ')
    .replace(/([\u064B-\u0652])لا/g, 'لا$1')
    .replace(/\u0654\u0627/g, 'أ')
    .replace(/\u0655\u0627/g, 'إ')
    .replace(/\u0653\u0627/g, 'آ')
    .replace(/\u0627\u0654/g, 'أ')
    .replace(/\u0627\u0655/g, 'إ')
    .replace(/\u0627\u0653/g, 'آ')
    .replace(/\u0644\u0654\u0627/g, 'لأ')
    .replace(/\u0644\u0655\u0627/g, 'لإ')
    .replace(/\u0644\u0653\u0627/g, 'لآ')
    .replace(/\s+([\u064B-\u065F\u0670])/g, '$1')
    .replace(/\s+([،؛؟.!,:»)])/g, '$1')
    .replace(/([«(])\s+/g, '$1');
}

function reconstructPdfPageParagraphs(
  items: Array<unknown>,
): string[] {
  const rawLines: Array<{
    y: number;
    fontSize: number;
    items: Array<{str: string; x: number; w: number; fontSize: number}>;
  }> = [];

  for (const raw of items) {
    const item = raw as {str?: string; transform?: number[]; width?: number; height?: number};
    // Skip whitespace-only items: many Arabic PDFs emit huge-width space runs that overlap adjacent words
    if (!item.str || !item.str.trim() || !item.transform) continue;
    const x = item.transform[4] || 0;
    const y = item.transform[5] || 0;
    const fontSize = Math.max(
      6,
      Math.hypot(item.transform[0] || 0, item.transform[1] || 0) || item.height || 12,
    );
    const w = Math.abs(item.width || 0);
    let line = rawLines.find((l) => Math.abs(l.y - y) < Math.max(3, fontSize * 0.35));
    if (!line) {
      line = {y, fontSize, items: []};
      rawLines.push(line);
    }
    line.items.push({str: item.str, x, w, fontSize});
  }

  rawLines.sort((a, b) => b.y - a.y);

  const lines: Array<{y: number; fontSize: number; text: string}> = [];
  for (const line of rawLines) {
    const combined = line.items.map((i) => i.str).join('');
    const hasAr = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(combined);
    let text = '';
    if (hasAr) {
      line.items.sort((a, b) => b.x + b.w - (a.x + a.w));
      let prevLeft: number | null = null;
      for (const it of line.items) {
        const gap = prevLeft !== null ? prevLeft - (it.x + it.w) : 0;
        const threshold = Math.max(1.4, it.fontSize * 0.16);
        if (
          prevLeft !== null &&
          gap > threshold &&
          !text.endsWith(' ') &&
          !it.str.startsWith(' ')
        ) {
          text += ' ';
        }
        text += it.str;
        prevLeft = it.x;
      }
      text = normalizePdfArabicText(text).replace(/\s+/g, ' ').trim();
    } else {
      line.items.sort((a, b) => a.x - b.x);
      text = line.items
        .map((i) => i.str)
        .join(' ')
        .normalize('NFKC')
        .replace(/\s+/g, ' ')
        .trim();
    }
    // Skip isolated page numbers at top/bottom
    if (!text || /^[\d\u0660-\u0669\-–—\s]{1,6}$/.test(text)) continue;
    lines.push({y: line.y, fontSize: line.fontSize, text});
  }

  // Merge wrapped lines into natural book paragraphs
  const paragraphs: string[] = [];
  let current = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 ? lines[i - 1] : null;
    const verticalGap = prev ? Math.abs(prev.y - line.y) : 0;
    const isNewPara =
      !current ||
      (prev && verticalGap > Math.max(line.fontSize * 1.65, 22)) ||
      (prev && /[.!؟:»"]$/.test(prev.text) && prev.text.length < 58);

    if (isNewPara && current) {
      paragraphs.push(current.trim());
      current = line.text;
    } else {
      current = current ? `${current} ${line.text}` : line.text;
    }
  }
  if (current.trim()) paragraphs.push(current.trim());
  return paragraphs;
}

/**
 * Strict quality gate for deciding whether a digital PDF has 100% spotless reflowable text
 * suitable for Waraq's classic book-paper typography mode. Rejects scanned image PDFs and
 * PDFs with broken Arabic glyph encoding / missing ToUnicode CMaps.
 */
function isCleanExtractedPdfText(sampleText: string, sampledPages: number): boolean {
  if (sampledPages <= 0) return false;
  const avgChars = sampleText.length / sampledPages;
  if (avgChars < 170) return false;

  // Reject broken ToUnicode/IPA/encoding characters (e.g. Ⱦ, Ɂ, ɝ, \uFFFD)
  const badEncodingChars = (
    sampleText.match(/[\uFFFD\u0180-\u02AF\u0300-\u036F]/g) || []
  ).length;
  if (badEncodingChars / sampleText.length > 0.0025) return false;

  // Reject broken kashida-split PDF streams (e.g. "فــي ثقافـة")
  const kashidaCount = (sampleText.match(/\u0640/g) || []).length;
  if (kashidaCount / sampleText.length > 0.008) return false;

  // For Arabic text, run strict OCR/fragmentation check
  const arabicChars = (sampleText.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabicChars > 120) {
    if (isGarbledArabicOcr(sampleText)) return false;
    // Also reject Adobe InDesign reversed ligature PDFs (e.g. "يف " instead of "في ", "إىل " instead of "إلى ")
    const reversedLigatures = (
      sampleText.match(/(?:^|\s)(?:يف|إىل|عىل|بني|امل[\u0621-\u064A]{2,})(?:\s|$)/g) || []
    ).length;
    const words = sampleText.split(/\s+/).length;
    if (words > 40 && reversedLigatures / words > 0.015) return false;
  }

  return true;
}

/**
 * Detects Arabic PDF files whose embedded font/layout was corrupted at creation time
 * (e.g. Calibre 3.x / iText pirated Arabic conversions that embed broken kashida gaps
 * and stray IPA/replacement glyphs like Ⱦ / Ɂ inside Arabic words).
 */
export function hasBrokenArabicPdfTypography(sampleText: string, producer = ''): boolean {
  const arabicChars = (sampleText.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabicChars < 120) return false;

  const badEncodingChars = (
    sampleText.match(/[\uFFFD\u0180-\u02AF]/g) || []
  ).length;
  if (badEncodingChars >= 3) return true;

  const isCalibre = /calibre/i.test(producer);
  const kashidaCount = (sampleText.match(/\u0640/g) || []).length;
  if (isCalibre && kashidaCount / sampleText.length > 0.015) return true;

  return false;
}

export async function parsePdfBuffer(
  arrayBuffer: ArrayBuffer,
  fallbackMeta: {
    title: string;
    author?: string;
    coverUrl?: string;
    shelf?: string;
    source?: BookSource;
    languageHint?: string;
  },
): Promise<{book: Book; content: BookContent; hasBrokenPdfFont?: boolean}> {
  // Clone buffer before pdfjs consumes/transfers it
  const storedCopy = arrayBuffer.slice(0);
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    ...PDFJS_DOC_OPTIONS,
  });
  const pdf = await loadingTask.promise;

  let title = fallbackMeta.title;
  let author = fallbackMeta.author || 'ملف PDF';
  let pdfProducer = '';
  try {
    const meta = await pdf.getMetadata();
    const info = meta?.info as Record<string, unknown> | undefined;
    if (typeof info?.Producer === 'string') {
      pdfProducer = info.Producer;
    }
    if (!fallbackMeta.source || fallbackMeta.source === 'pdf') {
      if (typeof info?.Title === 'string' && info.Title.trim().length > 1) {
        title = info.Title.trim();
      }
      if (typeof info?.Author === 'string' && info.Author.trim().length > 1) {
        author = info.Author.trim();
      }
    }
  } catch {
    // ignore missing PDF metadata
  }

  let coverUrl: string | undefined = fallbackMeta.coverUrl;
  let detectedLang: BookLanguage = detectLanguage(title, fallbackMeta.languageHint);
  let reflowChapters: BookChapter[] | null = null;
  let hasBrokenPdfFont = false;

  try {
    const firstPage = await pdf.getPage(1);
    const textContent = await firstPage.getTextContent();
    const page1Str = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ');
    if (page1Str.trim().length > 20) {
      detectedLang = detectLanguage(page1Str, fallbackMeta.languageHint);
    }

    if (!coverUrl) {
      const viewport = firstPage.getViewport({scale: 0.65});
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(420, Math.round(viewport.width));
      canvas.height = Math.round((canvas.width / viewport.width) * viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scaledViewport = firstPage.getViewport({
          scale: canvas.width / firstPage.getViewport({scale: 1}).width,
        });
        await firstPage.render({canvasContext: ctx, viewport: scaledViewport, canvas}).promise;
        coverUrl = canvas.toDataURL('image/jpeg', 0.82);
      }
    }

    // Probe interior pages to see if this PDF has 100% clean digital text we can reflow
    // into Waraq's classic book-paper typography style, or if it has a corrupted source font!
    const sampleIndices: number[] = [];
    const totalP = pdf.numPages;
    const startProbe = totalP > 10 ? 3 : 1;
    const step = Math.max(1, Math.floor((totalP - startProbe) / 7));
    for (let p = startProbe; p <= totalP && sampleIndices.length < 8; p += step) {
      sampleIndices.push(p);
    }
    let sampleAgg = '';
    for (const pIdx of sampleIndices) {
      const pg = await pdf.getPage(pIdx);
      const tc = await pg.getTextContent();
      const paras = reconstructPdfPageParagraphs(tc.items);
      sampleAgg += paras.join(' ') + '\n';
    }

    if (sampleAgg.length > 80) {
      detectedLang = detectLanguage(sampleAgg, fallbackMeta.languageHint);
      hasBrokenPdfFont = hasBrokenArabicPdfTypography(sampleAgg, pdfProducer);
    }

    if (totalP <= 450 && isCleanExtractedPdfText(sampleAgg, sampleIndices.length)) {
      const allParas: string[] = [];
      for (let p = 1; p <= totalP; p++) {
        const pg = await pdf.getPage(p);
        const tc = await pg.getTextContent();
        const paras = reconstructPdfPageParagraphs(tc.items);
        allParas.push(...paras);
      }
      if (allParas.length >= 6) {
        reflowChapters = parsePlainTextToChapters(allParas.join('\n\n'), title);
      }
    }
  } catch {
    // cover generation or reflow probe is optional; fall back to crisp visual PDF mode
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // ignore cleanup error
    }
  }

  const bookId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (reflowChapters && reflowChapters.length > 0) {
    const totalChars = reflowChapters.reduce(
      (sum, c) => sum + c.paragraphs.reduce((ps, p) => ps + p.length, 0),
      0,
    );
    const book: Book = {
      id: bookId,
      title,
      author,
      language: detectedLang,
      direction: detectedLang === 'ar' ? 'rtl' : 'ltr',
      coverUrl,
      coverAccent: pickCoverAccent(title),
      category: detectedLang === 'ar' ? 'كتاب عربي' : 'English Book',
      shelf: fallbackMeta.shelf || 'أدب وروايات',
      status: 'want',
      source: fallbackMeta.source || 'pdf',
      addedAt: Date.now(),
      lastReadAt: null,
      currentPage: 0,
      totalPages: Math.max(1, Math.ceil(totalChars / 950)),
      currentChapterIndex: 0,
      currentChapterTitle: reflowChapters[0]?.title,
      charOffset: 0,
      progressPercent: 0,
      readingSeconds: 0,
      bookmarks: [],
      highlights: [],
    };
    return {
      book,
      content: {
        bookId,
        kind: 'chapters',
        chapters: reflowChapters,
      },
      hasBrokenPdfFont: false,
    };
  }

  const book: Book = {
    id: bookId,
    title,
    author,
    language: detectedLang,
    direction: detectedLang === 'ar' ? 'rtl' : 'ltr',
    coverUrl,
    coverAccent: pickCoverAccent(title),
    category: 'نسخة مطبوعة PDF',
    shelf: fallbackMeta.shelf || 'أدب وروايات',
    status: 'want',
    source: fallbackMeta.source || 'pdf',
    addedAt: Date.now(),
    lastReadAt: null,
    currentPage: 0,
    totalPages: pdf.numPages,
    currentChapterIndex: 0,
    currentChapterTitle: 'الصفحة 1',
    charOffset: 0,
    progressPercent: 0,
    readingSeconds: 0,
    bookmarks: [],
    highlights: [],
  };

  return {
    book,
    content: {
      bookId,
      kind: 'pdf',
      pdfData: storedCopy,
      pdfPageCount: pdf.numPages,
    },
    hasBrokenPdfFont,
  };
}

export async function parsePdfFile(
  file: File,
  shelf = 'أدب وروايات',
): Promise<{book: Book; content: BookContent}> {
  const arrayBuffer = await file.arrayBuffer();
  const title = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  return parsePdfBuffer(arrayBuffer, {
    title,
    author: 'ملف PDF محلي',
    shelf,
    source: 'pdf',
  });
}

export async function parseLocalFile(
  file: File,
  shelf = 'أدب وروايات',
): Promise<{book: Book; content: BookContent}> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.epub')) {
    const buffer = await file.arrayBuffer();
    return parseEpubBuffer(buffer, {
      title: file.name.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim(),
      shelf,
      source: 'epub',
    });
  }

  if (lower.endsWith('.pdf')) {
    return parsePdfFile(file, shelf);
  }

  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    const rawText = await file.text();
    const title = file.name.replace(/\.(txt|md)$/i, '').replace(/[_-]+/g, ' ').trim();
    const chapters = parsePlainTextToChapters(rawText, title);
    const language = detectLanguage(rawText);
    const bookId = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const estimatedPages = Math.max(1, Math.ceil(rawText.length / 950));

    const book: Book = {
      id: bookId,
      title,
      author: 'ملف نصي محلي',
      language,
      direction: language === 'ar' ? 'rtl' : 'ltr',
      coverAccent: pickCoverAccent(title),
      category: language === 'ar' ? 'نص عربي' : 'Text Book',
      shelf,
      status: 'want',
      source: 'txt',
      addedAt: Date.now(),
      lastReadAt: null,
      currentPage: 0,
      totalPages: estimatedPages,
      currentChapterIndex: 0,
      currentChapterTitle: chapters[0]?.title,
      charOffset: 0,
      progressPercent: 0,
      readingSeconds: 0,
      bookmarks: [],
      highlights: [],
    };
    return {
      book,
      content: {bookId, kind: 'chapters', chapters},
    };
  }

  throw new Error('الصيغة غير مدعومة. يرجى اختيار ملف EPUB أو PDF أو TXT.');
}
