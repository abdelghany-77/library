import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {Book, BookChapter, BookContent, BookLanguage, BookSource} from '../types/book';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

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

function extractParagraphsFromHtml(html: string): {title?: string; paragraphs: string[]} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Remove non-readable elements safely
  doc.querySelectorAll('script, style, nav, svg, noscript').forEach((el) => el.remove());

  const headingEl = doc.querySelector('h1, h2, h3, title');
  const title = headingEl ? cleanTextLine(headingEl.textContent || '') : undefined;

  const blocks = Array.from(doc.querySelectorAll('p, div, blockquote, li, h2, h3'));
  const paragraphs: string[] = [];

  for (const el of blocks) {
    // Avoid duplicating parent div text if it contains child p elements
    if (el.tagName === 'DIV' && el.querySelector('p, div, blockquote')) continue;
    const txt = cleanTextLine(el.textContent || '');
    if (txt.length >= 2) {
      if (paragraphs[paragraphs.length - 1] !== txt) {
        paragraphs.push(txt);
      }
    }
  }

  if (paragraphs.length === 0) {
    const rawBody = (doc.body?.textContent || '').split(/\n{2,}/);
    for (const chunk of rawBody) {
      const cleaned = cleanTextLine(chunk);
      if (cleaned.length >= 2) paragraphs.push(cleaned);
    }
  }

  return {title, paragraphs};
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

    for (const idref of spineRefs) {
      const item = manifest.get(idref);
      if (!item || (!item.mediaType.includes('html') && !item.href.match(/\.(x?html?|htm)$/i))) {
        continue;
      }
      const fullPath = resolveRelativePath(opfPath, decodeURIComponent(item.href));
      const zipEntry = zip.file(fullPath) || zip.file(item.href);
      if (!zipEntry) continue;

      const htmlStr = await zipEntry.async('string');
      const {title: chTitle, paragraphs} = extractParagraphsFromHtml(htmlStr);
      if (paragraphs.length > 0) {
        chapters.push({
          id: `epub-ch-${chapters.length + 1}`,
          title: chTitle && chTitle.length < 100 ? chTitle : `الفصل ${chapters.length + 1}`,
          paragraphs,
        });
      }
    }
  }

  // Fallback: scan any HTML files in archive if spine extraction returned empty
  if (chapters.length === 0) {
    const htmlFiles = Object.keys(zip.files)
      .filter((name) => /\.(x?html?|htm)$/i.test(name) && !name.toLowerCase().includes('toc'))
      .sort();
    for (const fileName of htmlFiles) {
      const htmlStr = await zip.file(fileName)!.async('string');
      const {title: chTitle, paragraphs} = extractParagraphsFromHtml(htmlStr);
      if (paragraphs.length > 0) {
        chapters.push({
          id: `epub-ch-${chapters.length + 1}`,
          title: chTitle || `الفصل ${chapters.length + 1}`,
          paragraphs,
        });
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
): Promise<{book: Book; content: BookContent}> {
  // Clone buffer before pdfjs consumes/transfers it
  const storedCopy = arrayBuffer.slice(0);
  const loadingTask = pdfjsLib.getDocument({data: new Uint8Array(arrayBuffer)});
  const pdf = await loadingTask.promise;

  let title = fallbackMeta.title;
  let author = fallbackMeta.author || 'ملف PDF';
  try {
    const meta = await pdf.getMetadata();
    const info = meta?.info as Record<string, unknown> | undefined;
    if (
      !fallbackMeta.source ||
      fallbackMeta.source === 'pdf'
    ) {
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
        const scaledViewport = firstPage.getViewport({
          scale: canvas.width / firstPage.getViewport({scale: 1}).width,
        });
        await firstPage.render({canvasContext: ctx, viewport: scaledViewport, canvas}).promise;
        coverUrl = canvas.toDataURL('image/jpeg', 0.82);
      }
    }
  } catch {
    // cover generation is optional
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // ignore cleanup error
    }
  }

  const bookId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const book: Book = {
    id: bookId,
    title,
    author,
    language: detectedLang,
    direction: detectedLang === 'ar' ? 'rtl' : 'ltr',
    coverUrl,
    coverAccent: pickCoverAccent(title),
    category: 'مستند PDF',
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
