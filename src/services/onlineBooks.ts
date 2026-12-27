import {Capacitor} from '@capacitor/core';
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
    id: 'archive-WAQwakl',
    source: 'archive',
    archiveId: 'WAQwakl',
    title: 'وحي القلم',
    author: 'مصطفى صادق الرافعي',
    language: 'ar',
    subjects: ['أدب ومقالات', 'تراث حديث'],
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

function encodeArchivePath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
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

  const clauses = active.slice(0, 5).map((word) => {
    const vars = new Set<string>(expandArabicWordVariants(word));
    if (word.length >= 3) vars.add(`${word}*`);
    if (fuzzy && word.length >= 4) vars.add(`${word}~1`);
    const list = Array.from(vars).slice(0, 10);
    return list.length > 1 ? `(${list.join(' OR ')})` : list[0];
  });

  if (clauses.length === 0) return '';
  return fuzzy && clauses.length >= 2
    ? `title:(${clauses.join(' OR ')})`
    : clauses.join(' AND ');
}

async function searchDirectFromDevice(
  query: string,
  lang: 'all' | 'ar' | 'en',
  epubOnly = false,
): Promise<OnlineSearchResponse> {
  const results: OnlineBookResult[] = [];
  let correctedQuery: string | undefined;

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
    )}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=language&fl[]=year&fl[]=subject&fl[]=format&sort[]=downloads+desc&rows=14&page=1&output=json`;
    const res = await fetch(archiveUrl);
    if (!res.ok) return [] as OnlineBookResult[];
    const data = await res.json();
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

  try {
    const primaryClause = buildNativeLuceneQuery(query, false);
    results.push(...(await fetchArchive(primaryClause, epubOnly)));
  } catch {
    // continue
  }

  // Open Library typo/canonical resolution on Android APK too
  if (query.trim().length >= 2) {
    try {
      const olRes = await fetch(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(query.trim())}&limit=4`,
      );
      if (olRes.ok) {
        const olData = await olRes.json();
        const topTitle: string | undefined = olData?.docs?.[0]?.title;
        if (topTitle) {
          const hasAr = /[\u0600-\u06FF]/.test(topTitle);
          const cleaned = hasAr
            ? topTitle.replace(/\s+[A-Za-z][A-Za-z0-9'\s\-:.,!?]{4,}$/g, '').trim()
            : topTitle.trim();
          if (cleaned && normalizeSearchText(cleaned) !== normalizeSearchText(query)) {
            const extra = await fetchArchive(buildNativeLuceneQuery(cleaned, false), epubOnly);
            if (extra.length > 0) {
              correctedQuery = cleaned;
              results.push(...extra);
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Fuzzy fallback if still sparse
  if (results.length < 3 && query.trim().length >= 2) {
    try {
      const fuzzyClause = buildNativeLuceneQuery(correctedQuery || query, true);
      results.push(...(await fetchArchive(fuzzyClause, epubOnly)));
    } catch {
      // ignore
    }
  }

  try {
    const params = new URLSearchParams();
    if (query.trim()) params.set('search', correctedQuery || query.trim());
    if (lang === 'ar' || lang === 'en') params.set('languages', lang);
    const res = await fetch(`https://gutendex.com/books/?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      for (const item of (data.results || []).slice(0, 10)) {
        const formats: Record<string, string> = item.formats || {};
        const epubUrl = formats['application/epub+zip'];
        const txtUrl = formats['text/plain; charset=utf-8'] || formats['text/plain'];
        const downloadUrl = epubOnly ? epubUrl : epubUrl || txtUrl;
        if (!downloadUrl) continue;
        results.push({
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
    }
  } catch {
    // ignore
  }

  let relaxedEpubFilter = false;
  let notice: string | undefined;
  if (epubOnly && results.length === 0 && query.trim().length >= 2) {
    try {
      const fallbackClause = buildNativeLuceneQuery(correctedQuery || query, false);
      const relaxed = await fetchArchive(fallbackClause, false);
      if (relaxed.length > 0) {
        results.push(...relaxed);
        relaxedEpubFilter = true;
        notice = 'لم نجد نسخة EPUB لهذا البحث، فعرضنا لك النسخ المتاحة (PDF / نصي) تلقائياً.';
      }
    } catch {
      // ignore
    }
  }

  // Deduplicate & rank by relevance + format quality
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
): Promise<OnlineSearchResponse> {
  // On Android Capacitor APK, call public book libraries directly via CapacitorHttp
  if (Capacitor.isNativePlatform()) {
    return searchDirectFromDevice(query, lang, epubOnly);
  }

  const params = new URLSearchParams({
    q: query,
    lang,
    ...(epubOnly ? {epubOnly: 'true'} : {}),
  });
  const res = await fetch(`/api/books/search?${params.toString()}`);
  if (!res.ok) {
    throw new Error('تعذر الاتصال بمحرك البحث حالياً. تأكد من اتصالك بالإنترنت.');
  }
  const data = await res.json();
  return {
    results: data.results || [],
    correctedQuery: data.correctedQuery,
    relaxedEpubFilter: data.relaxedEpubFilter,
    notice: data.notice,
  };
}

async function fetchRawBookResponse(
  result: OnlineBookResult,
  preferFormat?: 'epub' | 'pdf' | 'txt',
): Promise<{response: Response; resolvedFormat: string}> {
  let resolvedFormat: string = preferFormat || result.downloadFormat || 'txt';

  if (Capacitor.isNativePlatform()) {
    let url = result.downloadUrl || '';
    if (!url && result.archiveId) {
      const metaRes = await fetch(
        `https://archive.org/metadata/${encodeURIComponent(result.archiveId)}`,
      );
      const meta = await metaRes.json();
      const files: Array<{name: string; size?: string}> = meta.files || [];
      const epub = files.find((f) => f.name.toLowerCase().endsWith('.epub'));
      const pdf = files.find(
        (f) =>
          f.name.toLowerCase().endsWith('.pdf') &&
          (!f.size || Number(f.size) < 42 * 1024 * 1024),
      );
      const txt = files.find(
        (f) =>
          (f.name.toLowerCase().endsWith('_djvu.txt') || f.name.toLowerCase().endsWith('.txt')) &&
          !f.name.toLowerCase().includes('meta'),
      );

      let chosen: {name: string} | undefined;
      if (preferFormat === 'pdf' && pdf) {
        chosen = pdf;
        resolvedFormat = 'pdf';
      } else if (preferFormat === 'txt' && txt) {
        chosen = txt;
        resolvedFormat = 'txt';
      } else if (epub) {
        chosen = epub;
        resolvedFormat = 'epub';
      } else if (pdf) {
        chosen = pdf;
        resolvedFormat = 'pdf';
      } else if (txt) {
        chosen = txt;
        resolvedFormat = 'txt';
      }

      if (!chosen) {
        throw new Error('لا توجد نسخة EPUB أو PDF أو نصية متاحة لهذا الكتاب.');
      }
      url = `https://archive.org/download/${encodeURIComponent(result.archiveId)}/${encodeArchivePath(chosen.name)}`;
    }
    const response = await fetch(url);
    return {response, resolvedFormat};
  }

  const params = new URLSearchParams();
  if (result.archiveId) {
    params.set('archiveId', result.archiveId);
    if (preferFormat) params.set('preferFormat', preferFormat);
  } else if (result.downloadUrl) {
    params.set('url', result.downloadUrl);
    params.set('format', resolvedFormat);
  }
  const response = await fetch(`/api/books/fetch?${params.toString()}`);
  const headerFmt = response.headers.get('X-Book-Format');
  if (headerFmt) resolvedFormat = headerFmt;
  return {response, resolvedFormat};
}

async function parseDownloadedResponse(
  response: Response,
  resolvedFormat: string,
  result: OnlineBookResult,
  shelf: string,
): Promise<{book: Book; content: BookContent}> {
  if (!response.ok) {
    let msg = 'تعذر تحميل الكتاب من المصدر.';
    try {
      const errJson = await response.json();
      if (errJson?.error) msg = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  if (resolvedFormat === 'epub') {
    const buffer = await response.arrayBuffer();
    const parsed = await parseEpubBuffer(buffer, {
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

  if (resolvedFormat === 'pdf') {
    const buffer = await response.arrayBuffer();
    return parsePdfBuffer(buffer, {
      title: result.title,
      author: result.author,
      coverUrl: result.coverUrl,
      shelf,
      source: 'online',
      languageHint: result.language,
    });
  }

  const rawText = await response.text();
  if (!rawText || rawText.trim().length < 80) {
    throw new Error('المحتوى النصي لهذا الكتاب غير مكتمل أو فارغ.');
  }

  let cleanSourceText = rawText;
  if (resolvedFormat === 'html' || rawText.trimStart().startsWith('<')) {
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
  const {response, resolvedFormat} = await fetchRawBookResponse(result);
  try {
    return await parseDownloadedResponse(response, resolvedFormat, result, shelf);
  } catch (primaryErr) {
    // If an Archive.org EPUB was corrupt/unreadable, automatically fall back to PDF then TXT!
    if (result.archiveId && resolvedFormat === 'epub') {
      for (const fallbackFmt of ['pdf', 'txt'] as const) {
        try {
          const retry = await fetchRawBookResponse(result, fallbackFmt);
          if (retry.response.ok) {
            return await parseDownloadedResponse(
              retry.response,
              retry.resolvedFormat,
              result,
              shelf,
            );
          }
        } catch {
          // try next format
        }
      }
    }
    throw primaryErr;
  }
}
