import {Capacitor, CapacitorHttp} from '@capacitor/core';
import type {Book, BookContent, OnlineBookResult, OnlineSearchResponse} from '../types/book';
import {
  detectLanguage,
  isGarbledArabicOcr,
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
    id: 'wikisource-bukhala',
    source: 'wikisource',
    title: 'كتاب البخلاء',
    author: 'أبو عثمان الجاحظ',
    language: 'ar',
    subjects: ['أدب ساخر', 'تراث عربي'],
    downloadUrl:
      'https://ws-export.wmcloud.org/?lang=ar&page=%D8%A7%D9%84%D8%A8%D8%AE%D9%84%D8%A7%D8%A1&format=epub-3',
    downloadFormat: 'epub',
    isVerifiedDigital: true,
  },
  {
    id: 'wikisource-kalila',
    source: 'wikisource',
    title: 'كليلة ودمنة',
    author: 'عبد الله بن المقفع',
    language: 'ar',
    subjects: ['حكايات وحكمة', 'تراث عربي'],
    downloadUrl:
      'https://ws-export.wmcloud.org/?lang=ar&page=%D9%83%D9%84%D9%8A%D9%84%D8%A9%20%D9%88%D8%AF%D9%85%D9%86%D8%A9&format=epub-3',
    downloadFormat: 'epub',
    isVerifiedDigital: true,
  },
  {
    id: 'wikisource-tawq',
    source: 'wikisource',
    title: 'طوق الحمامة',
    author: 'ابن حزم الأندلسي',
    language: 'ar',
    subjects: ['أدب أندلسي', 'تراث عربي'],
    downloadUrl:
      'https://ws-export.wmcloud.org/?lang=ar&page=%D8%B7%D9%88%D9%82%20%D8%A7%D9%84%D8%AD%D9%85%D8%A7%D9%85%D8%A9&format=epub-3',
    downloadFormat: 'epub',
    isVerifiedDigital: true,
  },
  {
    id: 'wikisource-nazarat',
    source: 'wikisource',
    title: 'النظرات',
    author: 'مصطفى لطفي المنفلوطي',
    language: 'ar',
    subjects: ['مقالات أدبية', 'أدب عربي حديث'],
    downloadUrl:
      'https://ws-export.wmcloud.org/?lang=ar&page=%D8%A7%D9%84%D9%86%D8%B8%D8%B1%D8%A7%D8%AA&format=epub-3',
    downloadFormat: 'epub',
    isVerifiedDigital: true,
  },
  {
    id: 'wikisource-alf-laila',
    source: 'wikisource',
    title: 'ألف ليلة وليلة — الجزء الأول',
    author: 'تراث أدبي عربي',
    language: 'ar',
    subjects: ['حكايات شعبية', 'تراث عربي'],
    downloadUrl:
      'https://ws-export.wmcloud.org/?lang=ar&page=%D8%A3%D9%84%D9%81%20%D9%84%D9%8A%D9%84%D8%A9%20%D9%88%D9%84%D9%8A%D9%84%D8%A9%2F%D8%A7%D9%84%D8%AC%D8%B2%D8%A1%20%D8%A7%D9%84%D8%A3%D9%88%D9%84&format=epub-3',
    downloadFormat: 'epub',
    isVerifiedDigital: true,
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
    isVerifiedDigital: true,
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
    isVerifiedDigital: true,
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
    isVerifiedDigital: true,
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
        downloadFormat: hasPdf ? 'pdf' : hasEpub ? 'epub' : 'txt',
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

  const fetchWikisource = async (qStr: string): Promise<OnlineBookResult[]> => {
    if (lang === 'en' || qStr.trim().length < 2) return [];
    const osData = await fetchJsonFast(
      `https://ar.wikisource.org/w/api.php?action=opensearch&search=${encodeURIComponent(
        qStr.trim(),
      )}&limit=8&namespace=0&format=json`,
      3200,
      signal,
    );
    const rawTitles: string[] = Array.isArray(osData?.[1]) ? osData[1] : [];
    const roots = new Set<string>();
    for (const t of rawTitles) {
      if (!t || /مجلة الرسالة|بروتوكول|اتفاقية/i.test(t)) continue;
      if (t.includes('/')) {
        const [r, sub] = t.split('/');
        roots.add(/^الجزء\s/i.test(sub || '') ? t : r);
      } else {
        roots.add(t);
      }
    }
    return Array.from(roots)
      .slice(0, 5)
      .map((title) => ({
        id: `wikisource-${encodeURIComponent(title)}`,
        source: 'wikisource' as const,
        title,
        author: 'ويكي مصدر العربية',
        language: 'ar' as const,
        subjects: ['نص رقمي موثّق', 'ويكي مصدر'],
        downloadUrl: `https://ws-export.wmcloud.org/?lang=ar&page=${encodeURIComponent(title)}&format=epub-3`,
        downloadFormat: 'epub' as const,
        isVerifiedDigital: true,
      }));
  };

  // Run Round 1 in parallel!
  const primaryClause = buildNativeLuceneQuery(query, false);
  const [wsPrimary, archPrimary, gutPrimary, olCanonical] = await Promise.all([
    fetchWikisource(query),
    epubOnly ? Promise.resolve([]) : fetchArchive(primaryClause, false),
    fetchGutendex(query),
    fetchOlTitle(),
  ]);
  results.push(...wsPrimary, ...archPrimary, ...gutPrimary);

  // Only do Round 2 if Round 1 returned < 3 items
  if (results.length < 3 && query.trim().length >= 2) {
    const tasks: Array<Promise<OnlineBookResult[]>> = [];
    if (olCanonical && normalizeSearchText(olCanonical) !== normalizeSearchText(query)) {
      tasks.push(fetchWikisource(olCanonical));
      if (!epubOnly) {
        tasks.push(
          fetchArchive(buildNativeLuceneQuery(olCanonical, false), false).then((extra) => {
            if (extra.length > 0) correctedQuery = olCanonical;
            return extra;
          }),
        );
      }
    }
    if (!epubOnly) {
      tasks.push(fetchArchive(buildNativeLuceneQuery(olCanonical || query, true), false));
    }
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
      notice = 'لم نجد نسخة نصية رقمية موثّقة لهذا الكتاب، فعرضنا لك النسخ المتاحة (PDF) تلقائياً.';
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
    const bonus = (r: OnlineBookResult) => {
      const fmt =
        r.source === 'wikisource' || r.isVerifiedDigital
          ? 18
          : r.source === 'gutendex'
            ? 14
            : r.downloadFormat === 'pdf'
              ? 7
              : 4;
      const cleanEdition =
        r.source === 'archive' &&
        /(نسخة\s*(?:سليمة|أصلية|منسقة|مدققة|منقحة|مصححة|واضحة)|طبعة\s*(?:أصلية|منقحة|مصححة)|مؤسسة\s*هنداوي|هنداوي)/i.test(
          `${r.title} ${r.author}`,
        )
          ? 14
          : 0;
      return fmt + cleanEdition;
    };
    const scoreA =
      Math.max(
        computeFuzzyRelevance(query, `${a.title} ${a.author}`),
        correctedQuery ? computeFuzzyRelevance(correctedQuery, `${a.title} ${a.author}`) : 0,
      ) + bonus(a);
    const scoreB =
      Math.max(
        computeFuzzyRelevance(query, `${b.title} ${b.author}`),
        correctedQuery ? computeFuzzyRelevance(correctedQuery, `${b.title} ${b.author}`) : 0,
      ) + bonus(b);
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

export type BookCopyQuality = 'original' | 'scan' | 'ocr' | 'broken_font' | 'upgraded';

interface FetchedBookPayload {
  format: string;
  quality: BookCopyQuality;
  buffer?: ArrayBuffer;
  text?: string;
}

function isAuxiliaryPdfName(name: string): boolean {
  const lower = name.toLowerCase();
  return /(^|[\s_\-/])(0|00|cover|ghilaf|index|fahras|toc|غلاف|فهرس|واجهة)\.pdf$/i.test(lower);
}

async function fetchNativePayload(
  result: OnlineBookResult,
  preferFormat?: 'epub' | 'pdf' | 'txt',
): Promise<FetchedBookPayload> {
  let candidates: Array<{url: string; format: 'epub' | 'pdf' | 'txt'; quality: BookCopyQuality}> =
    [];

  if (result.downloadUrl) {
    candidates.push({
      url: result.downloadUrl,
      format:
        result.downloadFormat === 'pdf' || result.downloadFormat === 'txt'
          ? result.downloadFormat
          : 'epub',
      quality: 'original',
    });
  } else if (result.archiveId) {
    const meta = await fetchJsonFast(
      `https://archive.org/metadata/${encodeURIComponent(result.archiveId)}`,
      8000,
    );
    const files: Array<{name: string; size?: string; source?: string; private?: string}> = (
      meta?.files || []
    ).filter((f: {private?: string}) => f.private !== 'true');
    const toSize = (f: {size?: string}) => Number(f.size || 0);
    const isOriginal = (f: {source?: string}) =>
      String(f.source || '').toLowerCase() === 'original';

    const make = (
      f: {name: string},
      format: 'epub' | 'pdf' | 'txt',
      quality: BookCopyQuality,
    ) => ({
      url: `https://archive.org/download/${encodeURIComponent(result.archiveId!)}/${encodeArchivePath(f.name)}`,
      format,
      quality,
    });

    const validEpubs = files.filter((f) => {
      const lower = f.name.toLowerCase();
      return (
        lower.endsWith('.epub') &&
        !lower.endsWith('_lcp.epub') &&
        !lower.includes('encrypted') &&
        toSize(f) > 500 &&
        toSize(f) < 22 * 1024 * 1024
      );
    });
    const origEpub = validEpubs.filter(isOriginal).sort((a, b) => toSize(a) - toSize(b))[0];
    const derivEpub = validEpubs.filter((f) => !isOriginal(f)).sort((a, b) => toSize(a) - toSize(b))[0];

    const validPdfs = files.filter(
      (f) => f.name.toLowerCase().endsWith('.pdf') && toSize(f) > 2000 && toSize(f) < 28 * 1024 * 1024,
    );
    const origPdfs = validPdfs.filter(isOriginal);
    const hasMainOrigPdf = origPdfs.some((f) => !isAuxiliaryPdfName(f.name) && toSize(f) >= 350 * 1024);
    const origPdf = origPdfs.sort((a, b) => {
      if (hasMainOrigPdf) {
        const aAux = isAuxiliaryPdfName(a.name) || toSize(a) < 350 * 1024 ? 1 : 0;
        const bAux = isAuxiliaryPdfName(b.name) || toSize(b) < 350 * 1024 ? 1 : 0;
        if (aAux !== bAux) return aAux - bAux;
      }
      const volRegex = /(?:\b|[_-])0*([1-9])\b/i;
      const aVol = a.name.match(volRegex);
      const bVol = b.name.match(volRegex);
      if (aVol && bVol && aVol[1] !== bVol[1]) return Number(aVol[1]) - Number(bVol[1]);
      return toSize(b) - toSize(a);
    })[0];
    const derivPdf = validPdfs.filter((f) => !isOriginal(f)).sort((a, b) => toSize(a) - toSize(b))[0];

    const validTxts = files.filter((f) => {
      const lower = f.name.toLowerCase();
      return (
        (lower.endsWith('_djvu.txt') || lower.endsWith('.txt')) &&
        !lower.includes('meta') &&
        toSize(f) > 500 &&
        toSize(f) < 10 * 1024 * 1024
      );
    });
    const origTxt = validTxts
      .filter((f) => isOriginal(f) && !f.name.toLowerCase().endsWith('_djvu.txt'))
      .sort((a, b) => toSize(b) - toSize(a))[0];
    const derivTxt = validTxts
      .filter((f) => !isOriginal(f) || f.name.toLowerCase().endsWith('_djvu.txt'))
      .sort((a, b) => toSize(a) - toSize(b))[0];

    // Strict zero-OCR priority: Original EPUB -> Original PDF -> Scanned PDF -> Original TXT -> OCR fallback
    if (origEpub) candidates.push(make(origEpub, 'epub', 'original'));
    if (origPdf) candidates.push(make(origPdf, 'pdf', 'original'));
    if (derivPdf) candidates.push(make(derivPdf, 'pdf', 'scan'));
    if (origTxt) candidates.push(make(origTxt, 'txt', 'original'));
    if (derivEpub) candidates.push(make(derivEpub, 'epub', 'ocr'));
    if (derivTxt) candidates.push(make(derivTxt, 'txt', 'ocr'));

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
        headers: {
          'User-Agent': 'WaraqReader/1.0 (https://waraq.app; contact@waraq.app)',
        },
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
            return {format: cand.format, quality: cand.quality, buffer: buf};
          }
        } else {
          return {format: cand.format, quality: cand.quality, text: String(res.data)};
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
  let resolvedQuality: BookCopyQuality = 'original';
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
    const timer = setTimeout(() => controller.abort(), 38000);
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
  const headerQuality = response.headers.get('X-Book-Quality');
  if (headerQuality === 'original' || headerQuality === 'scan' || headerQuality === 'ocr') {
    resolvedQuality = headerQuality;
  }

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
    return {format: resolvedFormat, quality: resolvedQuality, buffer};
  }

  const text = await response.text();
  return {format: resolvedFormat, quality: resolvedQuality, text};
}

async function parsePayloadToBook(
  payload: FetchedBookPayload,
  result: OnlineBookResult,
  shelf: string,
): Promise<{book: Book; content: BookContent; hasBrokenPdfFont?: boolean}> {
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

function extractSampleForQualityCheck(content: BookContent): string {
  if (content.kind !== 'chapters' || !content.chapters) return '';
  return content.chapters
    .slice(0, 4)
    .flatMap((c) => c.paragraphs.slice(0, 8))
    .join(' ');
}

export async function downloadOnlineBook(
  result: OnlineBookResult,
  shelf = 'أدب وروايات',
  siblingResults: OnlineBookResult[] = [],
): Promise<{book: Book; content: BookContent; quality: BookCopyQuality}> {
  const fetcher = Capacitor.isNativePlatform() ? fetchNativePayload : fetchWebPayload;
  try {
    const payload = await fetcher(result);
    const parsed = await parsePayloadToBook(payload, result, shelf);

    // Guard 1: If an Archive.org EPUB/TXT turns out to have garbled Arabic OCR text,
    // automatically switch to the clean original PDF copy so the reader never sees broken words!
    if (
      result.archiveId &&
      payload.format !== 'pdf' &&
      parsed.book.language === 'ar' &&
      isGarbledArabicOcr(extractSampleForQualityCheck(parsed.content))
    ) {
      try {
        const pdfPayload = await fetcher(result, 'pdf');
        if (pdfPayload.format === 'pdf') {
          const cleanPdf = await parsePayloadToBook(pdfPayload, result, shelf);
          return {
            book: cleanPdf.book,
            content: cleanPdf.content,
            quality: cleanPdf.hasBrokenPdfFont ? 'broken_font' : pdfPayload.quality,
          };
        }
      } catch {
        // Keep parsed book below and flag as OCR quality
      }
      return {book: parsed.book, content: parsed.content, quality: 'ocr'};
    }

    // Guard 2: If an Archive.org Arabic PDF has a corrupted Calibre/iText source font (broken kashida
    // gaps or stray Ⱦ/Ɂ glyphs), automatically search sibling results for a clean edition ("نسخة سليمة")
    // and silently upgrade to the clean file!
    if (parsed.hasBrokenPdfFont && result.archiveId && siblingResults.length > 0) {
      const cleanLabelRe = /(نسخة\s*(?:سليمة|أصلية|منسقة|مدققة|منقحة|مصححة|واضحة)|هنداوي)/i;
      const baseTitle = normalizeSearchText(result.title);
      const siblings = siblingResults
        .filter((s) => {
          if (s.id === result.id || !s.archiveId) return false;
          const rel = computeFuzzyRelevance(baseTitle, s.title);
          return rel >= 55;
        })
        .sort((a, b) => {
          const aClean = cleanLabelRe.test(a.title) ? 1 : 0;
          const bClean = cleanLabelRe.test(b.title) ? 1 : 0;
          return bClean - aClean;
        })
        .slice(0, 2);

      for (const alt of siblings) {
        try {
          const altPayload = await fetcher(alt, 'pdf');
          const altParsed = await parsePayloadToBook(altPayload, alt, shelf);
          if (!altParsed.hasBrokenPdfFont) {
            return {
              book: altParsed.book,
              content: altParsed.content,
              quality: 'upgraded',
            };
          }
        } catch {
          // try next clean sibling
        }
      }

      return {book: parsed.book, content: parsed.content, quality: 'broken_font'};
    }

    return {
      book: parsed.book,
      content: parsed.content,
      quality: parsed.hasBrokenPdfFont ? 'broken_font' : payload.quality,
    };
  } catch (primaryErr) {
    // Automatic fallback across formats for Archive.org items if primary file fails
    if (result.archiveId) {
      const fallbacks: Array<'pdf' | 'epub' | 'txt'> = ['pdf', 'epub', 'txt'];
      for (const fmt of fallbacks) {
        try {
          const retryPayload = await fetcher(result, fmt);
          const parsed = await parsePayloadToBook(retryPayload, result, shelf);
          return {
            book: parsed.book,
            content: parsed.content,
            quality: parsed.hasBrokenPdfFont ? 'broken_font' : retryPayload.quality,
          };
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
