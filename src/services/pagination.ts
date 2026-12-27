import type {BookChapter, BookLanguage, ReaderFontFamily, ReaderSettings} from '../types/book';

export interface PaginatedBookPage {
  pageIndex: number;
  chapterIndex: number;
  chapterTitle: string;
  isChapterStart: boolean;
  paragraphs: string[];
  charStart: number;
  charEnd: number;
}

export interface PageLayoutMetrics {
  pageWidth: number;
  pageHeight: number;
  fontSize: number;
  lineHeight: number;
  margin: ReaderSettings['margin'];
  language: BookLanguage;
  fontFamily?: ReaderFontFamily;
}

const PAGE_TITLE_REGEX = /^(?:page|p\.?|صفحة|ص\.?)\s*[\d٠-٩]+$/i;
const STANDALONE_PAGE_NUM_REGEX = /^[\s\-–—•·]*[\d٠-٩]{1,4}[\s\-–—•·]*$/;
const SENTENCE_END_REGEX = /[.!?؟:»"')\]]\s*$/;

/**
 * Repairs common OCR artifacts in scanned Arabic books (e.g., stray dots/hyphens
 * injected inside Arabic words like "تبتل-ع" or "ض.خمة", isolated floating guillemets,
 * and stray trailing page numbers).
 */
export function cleanArabicOcrParagraph(input: string): string {
  return input
    .trim()
    // Remove stray hyphen/dot/underscore sandwiched directly between Arabic letters
    .replace(/([\u0621-\u064A])[.\-_·•]([\u0621-\u064A])/g, '$1$2')
    // Remove isolated lone guillemets surrounded by spaces in OCR scans
    .replace(/\s+[»«]\s+/g, ' ')
    // Tighten spaces before Arabic/Latin punctuation
    .replace(/\s+([،؛:.!?؟])/g, '$1')
    // Strip trailing stray page number digits at end of scanned lines
    .replace(/\s+[\d٠-٩]{1,4}\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Many Archive.org / scanned EPUBs store each individual scanned page as a separate
 * tiny spine "chapter" (e.g. "Page 1", "Page 2", "Page 3"), which would cause
 * half-empty pages if every chapter forced a hard page break.
 * This normalizer merges page-fragment chapters into continuous flowing book sections
 * and strips stray standalone OCR page numbers.
 */
function normalizeChaptersForFlow(chapters: BookChapter[]): BookChapter[] {
  if (chapters.length <= 1) return chapters;

  const pageTitledCount = chapters.filter((c) => PAGE_TITLE_REGEX.test(c.title.trim())).length;
  const totalChars = chapters.reduce(
    (sum, c) => sum + c.paragraphs.reduce((ps, p) => ps + p.length, 0),
    0,
  );
  const avgCharsPerChapter = totalChars / chapters.length;

  const isFragmentedByPage =
    pageTitledCount >= Math.max(2, chapters.length * 0.35) ||
    (chapters.length >= 12 && avgCharsPerChapter < 1300);

  if (!isFragmentedByPage) {
    // Still strip stray standalone page-number-only paragraphs
    return chapters.map((ch) => ({
      ...ch,
      paragraphs: ch.paragraphs.filter((p) => !STANDALONE_PAGE_NUM_REGEX.test(p.trim())),
    }));
  }

  const mergedChapters: BookChapter[] = [];
  let bucketParagraphs: string[] = [];
  let bucketTitle = 'الجزء 1';
  let bucketChars = 0;

  const flushBucket = () => {
    if (bucketParagraphs.length === 0) return;
    mergedChapters.push({
      id: `merged-${mergedChapters.length + 1}`,
      title: bucketTitle,
      paragraphs: bucketParagraphs,
    });
    bucketParagraphs = [];
    bucketChars = 0;
  };

  for (const ch of chapters) {
    const cleanTitle = ch.title.trim();
    const isRealHeading =
      cleanTitle.length > 2 &&
      !PAGE_TITLE_REGEX.test(cleanTitle) &&
      !/^الفصل\s+\d+$/.test(cleanTitle) &&
      !/^القسم\s+\d+$/.test(cleanTitle);

    if (isRealHeading && bucketChars > 1800) {
      flushBucket();
      bucketTitle = cleanTitle;
    } else if (bucketChars === 0 && isRealHeading) {
      bucketTitle = cleanTitle;
    }

    for (const rawP of ch.paragraphs) {
      const trimmed = cleanArabicOcrParagraph(rawP);
      if (!trimmed || STANDALONE_PAGE_NUM_REGEX.test(trimmed)) continue;

      // If previous fragment ended mid-sentence (typical across scanned page boundaries), stitch smoothly
      if (
        bucketParagraphs.length > 0 &&
        !SENTENCE_END_REGEX.test(bucketParagraphs[bucketParagraphs.length - 1]) &&
        bucketParagraphs[bucketParagraphs.length - 1].length < 480
      ) {
        bucketParagraphs[bucketParagraphs.length - 1] =
          `${bucketParagraphs[bucketParagraphs.length - 1]} ${trimmed}`;
      } else {
        bucketParagraphs.push(trimmed);
      }
      bucketChars += trimmed.length;
    }

    // Create comfortable navigable sections every ~18,000 chars (~12-15 pages)
    if (bucketChars >= 18000) {
      flushBucket();
      bucketTitle = `القسم ${mergedChapters.length + 1}`;
    }
  }
  flushBucket();

  return mergedChapters.length > 0 ? mergedChapters : chapters;
}

let cachedCanvasCtx: CanvasRenderingContext2D | null = null;

function measureAverageCharWidth(
  chapters: BookChapter[],
  fontSize: number,
  language: BookLanguage,
  fontFamily?: ReaderFontFamily,
): number {
  const fallback = fontSize * (language === 'ar' ? 0.39 : 0.47);
  if (typeof document === 'undefined') return fallback;

  try {
    if (!cachedCanvasCtx) {
      const canvas = document.createElement('canvas');
      cachedCanvasCtx = canvas.getContext('2d');
    }
    const ctx = cachedCanvasCtx;
    if (!ctx) return fallback;

    const cssFont =
      language === 'en' && fontFamily === 'amiri'
        ? '"Lora", Georgia, serif'
        : fontFamily === 'cairo'
          ? '"Cairo", "Tajawal", sans-serif'
          : fontFamily === 'lora'
            ? '"Lora", Georgia, serif'
            : '"Amiri", Georgia, serif';

    ctx.font = `400 ${fontSize}px ${cssFont}`;

    let sample = '';
    for (const ch of chapters) {
      for (const p of ch.paragraphs) {
        if (sample.length >= 1600) break;
        sample += `${p} `;
      }
      if (sample.length >= 1600) break;
    }
    const cleanSample = sample.trim();
    if (cleanSample.length < 40) return fallback;

    const widthPx = ctx.measureText(cleanSample).width;
    const avg = widthPx / cleanSample.length;
    // Clamp to sensible bounds in case webfont hasn't finished loading yet
    return Math.max(fontSize * 0.32, Math.min(fontSize * 0.62, avg * 1.03));
  } catch {
    return fallback;
  }
}

/**
 * Deterministic reflowable book paginator using real rendered font metrics
 * so every physical page fills cleanly from top to bottom like a printed book,
 * while preserving exact global character offsets across reflows.
 */
export function paginateChapters(
  rawChapters: BookChapter[],
  metrics: PageLayoutMetrics,
): PaginatedBookPage[] {
  const chapters = normalizeChaptersForFlow(rawChapters);

  const padX = metrics.margin === 'compact' ? 24 : metrics.margin === 'wide' ? 48 : 34;
  const padY = 76; // compact header + bottom page number + comfortable margins
  const usableWidth = Math.max(200, metrics.pageWidth - padX * 2);
  const usableHeight = Math.max(240, metrics.pageHeight - padY);

  const linePx = metrics.fontSize * metrics.lineHeight;
  const maxLinesPerPage = Math.max(8, Math.floor(usableHeight / linePx));

  const avgCharPx = measureAverageCharWidth(
    chapters,
    metrics.fontSize,
    metrics.language,
    metrics.fontFamily,
  );
  const charsPerLine = Math.max(24, Math.floor(usableWidth / avgCharPx));
  const paragraphGapLines = 0.36;

  const pages: PaginatedBookPage[] = [];
  let globalOffset = 0;

  chapters.forEach((chapter, chapterIndex) => {
    const showChapterHeading =
      Boolean(chapter.title) &&
      !PAGE_TITLE_REGEX.test(chapter.title.trim()) &&
      !/^القسم\s+\d+$/.test(chapter.title.trim()) &&
      !/^الجزء\s+\d+$/.test(chapter.title.trim());

    let currentParagraphs: string[] = [];
    let currentLines = showChapterHeading ? 2.5 : 0;
    let isChapterStart = showChapterHeading;
    let pageCharStart = globalOffset;

    const pushPage = (endOffset: number) => {
      if (currentParagraphs.length === 0) return;
      pages.push({
        pageIndex: pages.length,
        chapterIndex,
        chapterTitle: chapter.title,
        isChapterStart,
        paragraphs: currentParagraphs,
        charStart: pageCharStart,
        charEnd: endOffset,
      });
      currentParagraphs = [];
      currentLines = 0;
      isChapterStart = false;
      pageCharStart = endOffset;
    };

    const splitLongParagraph = (text: string, availableLines: number): [string, string] => {
      const targetChars = Math.max(55, Math.floor(availableLines * charsPerLine * 0.95));
      if (text.length <= targetChars) return [text, ''];
      // Prefer splitting cleanly on sentence or space boundary
      let cut = text.lastIndexOf(' ', targetChars);
      if (cut < targetChars * 0.65) cut = targetChars;
      return [text.slice(0, cut).trim(), text.slice(cut).trim()];
    };

    for (const rawPara of chapter.paragraphs) {
      let remaining = rawPara.trim();
      if (!remaining) continue;

      while (remaining.length > 0) {
        // Account for first-line indent (~3 chars) on non-initial paragraphs
        const effectiveLen = remaining.length + 3;
        const neededLines = Math.max(1, Math.ceil(effectiveLen / charsPerLine)) + paragraphGapLines;
        const availableLines = maxLinesPerPage - currentLines;

        if (neededLines <= availableLines) {
          currentParagraphs.push(remaining);
          currentLines += neededLines;
          globalOffset += remaining.length + 1;
          remaining = '';
        } else if (availableLines >= 1.5 && remaining.length > charsPerLine * 1.4) {
          const [head, tail] = splitLongParagraph(remaining, availableLines - paragraphGapLines * 0.5);
          if (head.length > 0) {
            currentParagraphs.push(head);
            globalOffset += head.length + 1;
            pushPage(globalOffset);
            remaining = tail;
          } else {
            pushPage(globalOffset);
          }
        } else {
          if (currentParagraphs.length > 0) {
            pushPage(globalOffset);
          } else {
            const [head, tail] = splitLongParagraph(remaining, maxLinesPerPage - 0.8);
            currentParagraphs.push(head);
            globalOffset += head.length + 1;
            pushPage(globalOffset);
            remaining = tail;
          }
        }
      }
    }

    if (currentParagraphs.length > 0) {
      pushPage(globalOffset);
    }
  });

  if (pages.length === 0) {
    pages.push({
      pageIndex: 0,
      chapterIndex: 0,
      chapterTitle: rawChapters[0]?.title || '',
      isChapterStart: true,
      paragraphs: [''],
      charStart: 0,
      charEnd: 0,
    });
  }

  return pages;
}

export function findPageForCharOffset(pages: PaginatedBookPage[], charOffset: number): number {
  if (!pages.length || charOffset <= 0) return 0;
  for (let i = 0; i < pages.length; i++) {
    if (charOffset >= pages[i].charStart && charOffset < pages[i].charEnd) {
      return i;
    }
  }
  return Math.min(pages.length - 1, Math.max(0, pages.length - 1));
}

export function estimateRemainingMinutes(
  currentPage: number,
  totalPages: number,
  avgSecondsPerPage = 65,
): number {
  const remaining = Math.max(0, totalPages - (currentPage + 1));
  return Math.ceil((remaining * avgSecondsPerPage) / 60);
}

export function formatReadingDuration(totalSeconds: number): string {
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 1) return 'أقل من دقيقة';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} د`;
  if (mins === 0) return `${hours} س`;
  return `${hours} س ${mins} د`;
}
