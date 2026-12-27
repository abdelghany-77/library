import {Capacitor, CapacitorHttp} from '@capacitor/core';
import type {Book, BookContent, OnlineBookResult, OnlineSearchResponse} from '../types/book';
import {
  detectLanguage,
  parseEpubBuffer,
  parsePdfBuffer,
  parsePlainTextToChapters,
  pickCoverAccent,
} from './bookParser';
import {
  ARABIC_STOPWORDS,
  computeFuzzyRelevance,
  expandArabicWordVariants,
  normalizeSearchText,
} from '../utils/fuzzySearch';

export const INSTANT_CURATED_BOOKS: OnlineBookResult[] = [
  {
    id: 'archive-bukhala',
    source: 'archive',
    archiveId: 'bukhala',
    title: 'كتاب البخلاء',
    author: 'أبو عثمان الجاحظ',
    language: 'ar',
    subjects: ['أدب ساخر', 'تراث عربي'],
    downloadFormat: 'epub',
  },
  {
    id: 'archive-muhamadaboras05_gmail',
    source: 'archive',
    archiveId: 'muhamadaboras05_gmail',
    title: 'وحي القلم',
    author: 'مصطفى صادق الرافعي',
    language: 'ar',
    subjects: ['أدب ومقالات', 'تراث حديث'],
    downloadFormat: 'epub',
  },
  {
    id: 'archive-diwan_20170911_2151',
    source: 'archive',
    archiveId: 'diwan_20170911_2151',
    title: 'مقدمة ابن خلدون',
    author: 'عبد الرحمن بن خلدون',
    language: 'ar',
    subjects: ['تاريخ', 'علم الاجتماع', 'تراث عربي'],
    downloadFormat: 'epub',
    year: '1377',
  },
  {
    id: 'archive-123boukrika44_maktoob_20140109_2134',
    source: 'archive',
    archiveId: '123boukrika44_maktoob_20140109_2134',
    title: 'ألف ليلة وليلة',
    author: 'تراث أدبي عربي',
    language: 'ar',
    subjects: ['أدب عربي', 'حكايات'],
    downloadFormat: 'epub',
  },
  {
    id: 'gutendex-1342',
    source: 'gutendex',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    language: 'en',
    subjects: ['Classic Fiction', 'Literature'],
    downloadUrl: 'https://www.gutenberg.org/ebooks/1342.epub.noimages',
    downloadFormat: 'epub',
    year: '1813',
  },
  {
    id: 'gutendex-2554',
    source: 'gutendex',
    title: 'Crime and Punishment',
    author: 'Fyodor Dostoevsky',
    language: 'en',
    subjects: ['Psychological Fiction', 'Russian Literature'],
    downloadUrl: 'https://www.gutenberg.org/ebooks/2554.epub.noimages',
    downloadFormat: 'epub',
    year: '1866',
  },
  {
    id: 'gutendex-84',
    source: 'gutendex',
    title: 'Frankenstein',
    author: 'Mary Wollstonecraft Shelley',
    language: 'en',
    subjects: ['Gothic Fiction', 'Science Fiction'],
    downloadUrl: 'https://www.gutenberg.org/ebooks/84.epub.noimages',
    downloadFormat: 'epub',
    year: '1818',
  },
  {
    id: 'gutendex-11',
    source: 'gutendex',
    title: "Alice's Adventures in Wonderland",
    author: 'Lewis Carroll',
    language: 'en',
    subjects: ['Fantasy', 'Classic'],
    downloadUrl: 'https://www.gutenberg.org/ebooks/11.epub.noimages',
    downloadFormat: 'epub',
    year: '1865',
  },
];

// Client-side instant search cache (10 min TTL)
const clientSearchCache = new Map<string, {expiresAt: number; data: OnlineSearchResponse}>();

function encodeArchivePath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function buildNativeLuceneQuery(rawQuery: string, fuzzy: boolean): string {
  const words = rawQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const contentWords =
    words.length > 1
      ? words.filter((w) => !ARABIC_STOPWORDS.has(normalizeSearchText(w)))
      : words;
  const active = contentWords.length > 0 ? contentWords : words;

  const clauses = active.slice(0, 4).map((word) => {
    const vars = new Set<string>(expandArabicWordVariants(word).slice(0, 4));
    if (word.length >= 3) vars.add(`${word}*`);
    if (fuzzy && word.length >= 4) vars.add(`${word}~1`);
    const list = Array.from(vars).slice(0, 6);
    return list.length > 1 ? `(${list.join(' OR ')})` : list[0];
  });

  if (clauses.length === 0) return '';
  return fuzzy && clauses.length >= 2
    ? `title:(${clauses.join(' OR ')})`
    : clauses.join(' AND ');
}

async function fetchJsonFast(url: string, timeoutMs = 4500, signal?: AbortSignal): Promise<any | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {Accept: 'application/json'},
      });
      if (res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
      return null;
    } catch {
      return null;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);
  try {
    const res = await fetch(url, {signal: controller.signal});
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function searchDirectFromDevice(
  query: string,
  lang: 'all' | 'ar' | 'en',
  epubOnly = false,
  signal?: AbortSignal,
): Promise<OnlineSearchResponse> {
  const results: OnlineBookResult[] = [];
  let correctedQuery: string | undefined;
  const isArabicQuery = /[\u0600-\u06FF]/.test(query) || lang === 'ar';

  const fetchArchive = async (lucene: string, onlyEpub: boolean) => {
    const formatClause = onlyEpub
      ? 'format:EPUB'
      : '(format:EPUB OR format:"Text PDF" OR format:PDF OR format:"DjVuTXT" OR format:Text)';
    const qParts = ['mediatype:texts', formatClause];
    if (lucene) qParts.push(`(${lucene})`);
    if (lang === 'ar') qParts.push('(language:Arabic OR language:ara OR language:ar)');
    if (lang === 'en') qParts.push('(language:English OR language:eng OR language:en)');

    const archiveUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      qParts.join(' AND '),
    )}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=language&fl[]=year&fl[]=format&sort[]=downloads+desc&rows=14&page=1&output=json`;
    const data = await fetchJsonFast(archiveUrl, 4500, signal);
    if (!data) return [] as OnlineBookResult[];

    const out: OnlineBookResult[] = [];
    for (const doc of data?.response?.docs || []) {
      if (!doc.identifier || !doc.title) continue;
      const hasAr = /[\u0600-\u06FF]/.test(String(doc.title));
      const formatsList: string[] = Array.isArray(doc.format)
        ? doc.format.map(String)
        : doc.format
          ? [String(doc.format)]
          : [];
      const lower = formatsList.map((f) => f.toLowerCase());
      const hasEpub = lower.some((f) => f.includes('epub'));
      const hasPdf = lower.some((f) => f.includes('pdf'));
      out.push({
        id: `archive-${doc.identifier}`,
        source: 'archive',
        archiveId: doc.identifier,
        title: String(doc.title).slice(0, 140),
        author: Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'مؤلف غير معروف',
        language: hasAr || lang === 'ar' ? 'ar' : 'en',
        coverUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
        subjects: [],
        downloadFormat: hasEpub ? 'epub' : hasPdf ? 'pdf' : 'txt',
        year: doc.year ? String(doc.year) : undefined,
      });
    }
    return out;
  };

  const fetchGutendex = async (qStr: string) => {
    if (isArabicQuery) return [] as OnlineBookResult[];
    const params = new URLSearchParams();
    if (qStr.trim()) params.set('search', qStr.trim());
    if (lang === 'en') params.set('languages', lang);
    const data = await fetchJsonFast(`https://gutendex.com/books/?${params.toString()}`, 3800, signal);
    if (!data) return [] as OnlineBookResult[];
    const out: OnlineBookResult[] = [];
    for (const item of (data.results || []).slice(0, 10)) {
      const formats: Record<string, string> = item.formats || {};
      const epubUrl = formats['application/epub+zip'];
      const txtUrl = formats['text/plain; charset=utf-8'] || formats['text/plain'];
      const downloadUrl = epubOnly ? epubUrl : epubUrl || txtUrl;
      if (!downloadUrl) continue;
      out.push({
        id: `gutendex-${item.id}`,
        source: 'gutendex',
        title: item.title,
        author: (item.authors || []).map((a: {name: string}) => a.name).join('، ') || 'Unknown',
        language: (item.languages || []).includes('ar') ? 'ar' : 'en',
        coverUrl: formats['image/jpeg'],
        subjects: (item.subjects || []).slice(0, 3),
        downloadUrl,
        downloadFormat: epubUrl ? 'epub' : 'txt',
      });
    }
    return out;
  };

  const fetchOlTitle = async () => {
    if (query.trim().length < 2) return undefined;
    const data = await fetchJsonFast(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(query.trim())}&fields=title&limit=3`,
      2500,
      signal,
    );
    const topTitle: string | undefined = data?.docs?.[0]?.title;
    if (!topTitle) return undefined;
    const hasAr = /[\u0600-\u06FF]/.test(topTitle);
    return hasAr
      ? topTitle.replace(/\s+[A-Za-z][A-Za-z0-9'\s\-:.,!?]{4,}$/g, '').trim()
      : topTitle.trim();
  };

  // Run Round 1 in parallel!
  const primaryClause = buildNativeLuceneQuery(query, false);
  const [archPrimary, gutPrimary, olCanonical] = await Promise.all([
    fetchArchive(primaryClause, epubOnly),
    fetchGutendex(query),
    fetchOlTitle(),
  ]);
  results.push(...archPrimary, ...gutPrimary);

  // Only do Round 2 if Round 1 returned < 3 items
  if (results.length < 3 && query.trim().length >= 2) {
    const tasks: Array<Promise<OnlineBookResult[]>> = [];
    if (olCanonical && normalizeSearchText(olCanonical) !== normalizeSearchText(query)) {
      tasks.push(
        fetchArchive(buildNativeLuceneQuery(olCanonical, false), epubOnly).then((extra) => {
          if (extra.length > 0) correctedQuery = olCanonical;
          return extra;
        }),
      );
    }
    tasks.push(fetchArchive(buildNativeLuceneQuery(olCanonical || query, true), epubOnly));
    results.push(...(await Promise.all(tasks)).flat());
  }

  let relaxedEpubFilter = false;
  let notice: string | undefined;
  if (epubOnly && results.length === 0 && query.trim().length >= 2) {
    const fallbackClause = buildNativeLuceneQuery(correctedQuery || query, false);
    const relaxed = await fetchArchive(fallbackClause, false);
    if (relaxed.length > 0) {
      results.push(...relaxed);
      relaxedEpubFilter = true;
      notice = 'لم نجد نسخة EPUB لهذا البحث، فعرضنا لك النسخ المتاحة (PDF / نصي) تلقائياً.';
    }
  }

  const seen = new Set<string>();
  const unique = results.filter((r) => {
    const key = normalizeSearchText(r.title).slice(0, 60);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => {
    const scoreA =
      Math.max(
        computeFuzzyRelevance(query, `${a.title} ${a.author}`),
        correctedQuery ? computeFuzzyRelevance(correctedQuery, `${a.title} ${a.author}`) : 0,
      ) + (a.downloadFormat === 'epub' ? 8 : a.downloadFormat === 'pdf' ? 5 : 2);
    const scoreB =
      Math.max(
        computeFuzzyRelevance(query, `${b.title} ${b.author}`),
        correctedQuery ? computeFuzzyRelevance(correctedQuery, `${b.title} ${b.author}`) : 0,
      ) + (b.downloadFormat === 'epub' ? 8 : b.downloadFormat === 'pdf' ? 5 : 2);
    return scoreB - scoreA;
  });

  return {
    results: unique.slice(0, 24),
    correctedQuery,
    relaxedEpubFilter,
    notice,
  };
}

export async function searchOnlineBooks(
  query: string,
  lang: 'all' | 'ar' | 'en' = 'all',
  epubOnly = false,
  signal?: AbortSignal,
): Promise<OnlineSearchResponse> {
  const cacheKey = `${normalizeSearchText(query)}|${lang}|${epubOnly ? '1' : '0'}`;
  const cached = clientSearchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  let responseData: OnlineSearchResponse;

  if (Capacitor.isNativePlatform()) {
    responseData = await searchDirectFromDevice(query, lang, epubOnly, signal);
  } else {
    const params = new URLSearchParams({
      q: query,
      lang,
      ...(epubOnly ? {epubOnly: 'true'} : {}),
    });
    let res: Response;
    try {
      res = await fetch(`/api/books/search?${params.toString()}`, {signal});
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      throw new Error('تعذر الاتصال بمحرك البحث. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.');
    }
    if (!res.ok) {
      throw new Error('تعذر الاتصال بمحرك البحث حالياً. حاول مرة أخرى بعد لحظة.');
    }
    const data = await res.json();
    responseData = {
      results: data.results || [],
      correctedQuery: data.correctedQuery,
      relaxedEpubFilter: data.relaxedEpubFilter,
      notice: data.notice,
    };
  }

  if (responseData.results.length > 0) {
    if (clientSearchCache.size >= 60) {
      const oldest = clientSearchCache.keys().next().value;
      if (oldest) clientSearchCache.delete(oldest);
    }
    clientSearchCache.set(cacheKey, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      data: responseData,
    });
  }

  return responseData;
}

interface FetchedBookPayload {
  format: string;
  buffer?: ArrayBuffer;
  text?: string;
}

async function fetchNativePayload(
  result: OnlineBookResult,
  preferFormat?: 'epub' | 'pdf' | 'txt',
): Promise<FetchedBookPayload> {
  let candidates: Array<{url: string; format: 'epub' | 'pdf' | 'txt'}> = [];

  if (result.downloadUrl) {
    candidates.push({
      url: result.downloadUrl,
      format: (result.downloadFormat === 'pdf' || result.downloadFormat === 'txt'
        ? result.downloadFormat
        : 'epub'),
    });
  } else if (result.archiveId) {
    const meta = await fetchJsonFast(
      `https://archive.org/metadata/${encodeURIComponent(result.archiveId)}`,
      8000,
    );
    const files: Array<{name: string; size?: string; private?: string}> = (meta?.files || []).filter(
      (f: {private?: string}) => f.private !== 'true',
    );
    const toSize = (f: {size?: string}) => Number(f.size || 0);
    const epub = files
      .filter((f) => f.name.toLowerCase().endsWith('.epub') && toSize(f) < 18 * 1024 * 1024)
      .sort((a, b) => toSize(a) - toSize(b))[0];
    const pdf = files
      .filter((f) => f.name.toLowerCase().endsWith('.pdf') && toSize(f) < 18 * 1024 * 1024)
      .sort((a, b) => toSize(a) - toSize(b))[0];
    const txt = files
      .filter(
        (f) =>
          (f.name.toLowerCase().endsWith('_djvu.txt') || f.name.toLowerCase().endsWith('.txt')) &&
          !f.name.toLowerCase().includes('meta') &&
          toSize(f) < 10 * 1024 * 1024,
      )
      .sort((a, b) => toSize(a) - toSize(b))[0];

    const make = (f: {name: string}, format: 'epub' | 'pdf' | 'txt') => ({
      url: `https://archive.org/download/${encodeURIComponent(result.archiveId!)}/${encodeArchivePath(f.name)}`,
      format,
    });
    if (epub) candidates.push(make(epub, 'epub'));
    if (pdf) candidates.push(make(pdf, 'pdf'));
    if (txt) candidates.push(make(txt, 'txt'));

    if (preferFormat) {
      candidates = [
        ...candidates.filter((c) => c.format === preferFormat),
        ...candidates.filter((c) => c.format !== preferFormat),
      ];
    }
  }

  if (candidates.length === 0) {
    throw new Error('لا توجد نسخة قابلة للقراءة متاحة لهذا الكتاب حالياً.');
  }

  for (const cand of candidates) {
    try {
      const isBinary = cand.format === 'epub' || cand.format === 'pdf';
      const res = await CapacitorHttp.get({
        url: cand.url,
        responseType: isBinary ? 'arraybuffer' : 'text',
        connectTimeout: 15000,
        readTimeout: 25000,
      });
      if (res.status >= 200 && res.status < 300 && res.data) {
        if (isBinary) {
          const buf =
            typeof res.data === 'string'
              ? base64ToArrayBuffer(res.data)
              : res.data instanceof ArrayBuffer
                ? res.data
                : new Uint8Array(res.data).buffer;
          if (buf.byteLength > 200) {
            return {format: cand.format, buffer: buf};
          }
        } else {
          return {format: cand.format, text: String(res.data)};
        }
      }
    } catch {
      // try next candidate
    }
  }

  throw new Error('تعذر تحميل الكتاب من المصدر. تأكد من اتصالك بالإنترنت أو جرّب نسخة أخرى.');
}

async function fetchWebPayload(
  result: OnlineBookResult,
  preferFormat?: 'epub' | 'pdf' | 'txt',
): Promise<FetchedBookPayload> {
  let resolvedFormat: string = preferFormat || result.downloadFormat || 'txt';
  const params = new URLSearchParams();
  if (result.archiveId) {
    params.set('archiveId', result.archiveId);
    if (preferFormat) params.set('preferFormat', preferFormat);
  } else if (result.downloadUrl) {
    params.set('url', result.downloadUrl);
    params.set('format', resolvedFormat);
  }

  let response: Response;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      response = await fetch(`/api/books/fetch?${params.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    throw new Error(
      'تعذر الاتصال بالخادم لتحميل الكتاب. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.',
    );
  }

  const headerFmt = response.headers.get('X-Book-Format');
  if (headerFmt) resolvedFormat = headerFmt;

  if (!response.ok) {
    let msg = 'تعذر تحميل الكتاب من المصدر حالياً. جرّب كتاباً أو نسخة أخرى.';
    try {
      const errJson = await response.json();
      if (errJson?.error) msg = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  if (resolvedFormat === 'epub' || resolvedFormat === 'pdf') {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength < 200) {
      throw new Error('ملف الكتاب المحمّل فارغ أو تالف.');
    }
    return {format: resolvedFormat, buffer};
  }

  const text = await response.text();
  return {format: resolvedFormat, text};
}

async function parsePayloadToBook(
  payload: FetchedBookPayload,
  result: OnlineBookResult,
  shelf: string,
): Promise<{book: Book; content: BookContent}> {
  if (payload.format === 'epub' && payload.buffer) {
    const parsed = await parseEpubBuffer(payload.buffer, {
      title: result.title,
      author: result.author,
      coverUrl: result.coverUrl,
      shelf,
      source: 'online',
      languageHint: result.language,
    });
    parsed.book.title = result.title || parsed.book.title;
    parsed.book.author = result.author || parsed.book.author;
    if (result.coverUrl && !parsed.book.coverUrl) {
      parsed.book.coverUrl = result.coverUrl;
    }
    return parsed;
  }

  if (payload.format === 'pdf' && payload.buffer) {
    return parsePdfBuffer(payload.buffer, {
      title: result.title,
      author: result.author,
      coverUrl: result.coverUrl,
      shelf,
      source: 'online',
      languageHint: result.language,
    });
  }

  const rawText = payload.text || '';
  if (!rawText || rawText.trim().length < 80) {
    throw new Error('المحتوى النصي لهذا الكتاب غير مكتمل أو فارغ.');
  }

  let cleanSourceText = rawText;
  if (payload.format === 'html' || rawText.trimStart().startsWith('<')) {
    const doc = new DOMParser().parseFromString(rawText, 'text/html');
    doc.querySelectorAll('script, style, nav').forEach((el) => el.remove());
    cleanSourceText = Array.from(doc.querySelectorAll('p, h1, h2, h3, div'))
      .filter((el) => !(el.tagName === 'DIV' && el.querySelector('p')))
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean)
      .join('\n\n');
  }

  const chapters = parsePlainTextToChapters(cleanSourceText, result.title);
  const language = detectLanguage(cleanSourceText, result.language);
  const bookId = `online-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const book: Book = {
    id: bookId,
    title: result.title,
    author: result.author,
    language,
    direction: language === 'ar' ? 'rtl' : 'ltr',
    coverUrl: result.coverUrl,
    coverAccent: pickCoverAccent(result.title),
    category: result.subjects[0] || (language === 'ar' ? 'مكتبة عربية' : 'World Classics'),
    shelf,
    status: 'want',
    source: 'online',
    description: result.description,
    addedAt: Date.now(),
    lastReadAt: null,
    currentPage: 0,
    totalPages: Math.max(1, Math.ceil(cleanSourceText.length / 950)),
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

export async function downloadOnlineBook(
  result: OnlineBookResult,
  shelf = 'أدب وروايات',
): Promise<{book: Book; content: BookContent}> {
  const fetcher = Capacitor.isNativePlatform() ? fetchNativePayload : fetchWebPayload;
  try {
    const payload = await fetcher(result);
    return await parsePayloadToBook(payload, result, shelf);
  } catch (primaryErr) {
    // Automatic fallback across formats for Archive.org items if EPUB or primary file fails
    if (result.archiveId) {
      const fallbacks: Array<'pdf' | 'txt'> =
        result.downloadFormat === 'pdf' ? ['txt'] : ['pdf', 'txt'];
      for (const fmt of fallbacks) {
        try {
          const retryPayload = await fetcher(result, fmt);
          return await parsePayloadToBook(retryPayload, result, shelf);
        } catch {
          // continue to next format
        }
      }
    }
    throw primaryErr instanceof Error
      ? primaryErr
      : new Error('تعذر تحميل هذا الكتاب حالياً، جرّب نسخة أخرى.');
  }
}
