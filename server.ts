import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import {
  ARABIC_STOPWORDS,
  computeFuzzyRelevance,
  expandArabicWordVariants,
  normalizeSearchText,
  stripArabicAl,
} from './src/utils/fuzzySearch.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'gutenberg.org',
  'www.gutenberg.org',
  'gutendex.com',
  'archive.org',
  'openlibrary.org',
  'covers.openlibrary.org',
]);

function isAllowedBookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_DOWNLOAD_HOSTS.has(host)) return true;
    if (host.endsWith('.archive.org') || host.endsWith('.gutenberg.org')) return true;
    return false;
  } catch {
    return false;
  }
}

interface NormalizedBookResult {
  id: string;
  source: 'gutendex' | 'archive' | 'openlibrary';
  title: string;
  author: string;
  language: 'ar' | 'en' | 'other';
  coverUrl?: string;
  description?: string;
  subjects: string[];
  downloadUrl?: string;
  downloadFormat?: 'epub' | 'pdf' | 'txt' | 'html';
  archiveId?: string;
  year?: string;
}

function sanitizeLuceneToken(token: string): string {
  return token.replace(/[+\-!(){}[\]^"~*?:\\/]/g, '').trim();
}

function encodeArchivePath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Extracts meaningful query words, dropping Arabic/English stopwords when other words exist.
 */
function extractQueryTerms(rawQuery: string): string[] {
  const rawWords = rawQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map(sanitizeLuceneToken)
    .filter((w) => w.length >= 2);

  if (rawWords.length <= 1) return rawWords;

  const contentWords = rawWords.filter(
    (w) => !ARABIC_STOPWORDS.has(normalizeSearchText(w)),
  );
  return contentWords.length > 0 ? contentWords : rawWords;
}

/**
 * Builds a smart Lucene query clause for a single word with Arabic orthographic
 * variants and optional prefix wildcard / fuzzy edit tolerance.
 */
function buildLuceneTermClause(
  word: string,
  options: {prefix?: boolean; fuzzy?: boolean},
): string {
  const variants = expandArabicWordVariants(word).map(sanitizeLuceneToken).filter(Boolean);
  const parts = new Set<string>(variants);

  const isAr = /[\u0600-\u06FF]/.test(word);
  const stem = isAr ? stripArabicAl(word) : word;

  if (options.prefix && word.length >= 3) {
    parts.add(`${word}*`);
    if (stem !== word && stem.length >= 3) {
      parts.add(`${stem}*`);
    }
    // Also prefix on normalized Arabic form (e.g. انث* matches أنثى/انثي)
    const norm = sanitizeLuceneToken(normalizeSearchText(word));
    if (norm.length >= 3) {
      parts.add(`${norm}*`);
      if (isAr && norm.startsWith('ا') && norm.length >= 3) {
        parts.add(`أ${norm.slice(1)}*`);
        parts.add(`إ${norm.slice(1)}*`);
      }
    }
    // If Arabic word ends with تاء مربوطة/هاء/ياء/ألف مقصورة, prefix on stem minus last char
    if (isAr && word.length >= 4 && /[ةهيىا]$/.test(word)) {
      parts.add(`${word.slice(0, -1)}*`);
    }
  }

  if (options.fuzzy && word.length >= 4) {
    const dist = word.length >= 6 ? 2 : 1;
    parts.add(`${word}~${dist}`);
    if (stem !== word && stem.length >= 4) {
      parts.add(`${stem}~1`);
    }
  }

  const arr = Array.from(parts).slice(0, 12);
  if (arr.length === 0) return '';
  if (arr.length === 1) return arr[0];
  return `(${arr.join(' OR ')})`;
}

async function fetchWithTimeout(url: string, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'WaraqPersonalBookReader/1.0 (Personal Library App)',
        Accept: 'application/json, text/plain, */*',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function searchGutendex(query: string, lang: string): Promise<NormalizedBookResult[]> {
  try {
    const params = new URLSearchParams();
    if (query) params.set('search', query);
    if (lang === 'ar' || lang === 'en') params.set('languages', lang);
    const url = `https://gutendex.com/books/?${params.toString()}`;
    const res = await fetchWithTimeout(url, 8500);
    if (!res.ok) return [];
    const data = await res.json();
    const results: NormalizedBookResult[] = [];
    for (const item of (data.results || []).slice(0, 14)) {
      const formats: Record<string, string> = item.formats || {};
      const epubUrl =
        formats['application/epub+zip'] ||
        Object.entries(formats).find(([k]) => k.includes('epub'))?.[1];
      const txtUrl =
        formats['text/plain; charset=utf-8'] ||
        formats['text/plain; charset=us-ascii'] ||
        formats['text/plain'];
      const htmlUrl =
        formats['text/html; charset=utf-8'] || formats['text/html'];
      const coverUrl = formats['image/jpeg'];
      const downloadUrl = epubUrl || txtUrl || htmlUrl;
      const downloadFormat = epubUrl ? 'epub' : txtUrl ? 'txt' : htmlUrl ? 'html' : undefined;
      if (!downloadUrl) continue;

      const langs: string[] = item.languages || [];
      const detectedLang: 'ar' | 'en' | 'other' = langs.includes('ar')
        ? 'ar'
        : langs.includes('en')
          ? 'en'
          : 'other';

      results.push({
        id: `gutendex-${item.id}`,
        source: 'gutendex',
        title: item.title || 'كتاب بدون عنوان',
        author: (item.authors || []).map((a: {name: string}) => a.name).join('، ') || 'مؤلف غير معروف',
        language: detectedLang,
        coverUrl,
        subjects: (item.subjects || []).slice(0, 3),
        downloadUrl,
        downloadFormat,
      });
    }
    return results;
  } catch {
    return [];
  }
}

interface OpenLibraryHint {
  canonicalTitle?: string;
  canonicalAuthor?: string;
  iaBooks: NormalizedBookResult[];
}

/**
 * Queries Open Library to resolve misspelled/incomplete Arabic & English book names
 * into canonical titles/authors AND capture any directly linked Internet Archive readable IDs.
 */
async function resolveOpenLibraryHints(query: string): Promise<OpenLibraryHint> {
  if (!query.trim()) return {iaBooks: []};
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(
      query.trim(),
    )}&fields=key,title,author_name,language,first_publish_year,ia,cover_i,subject&limit=6`;
    const res = await fetchWithTimeout(url, 6500);
    if (!res.ok) return {iaBooks: []};
    const data = await res.json();
    const docs: Array<{
      title?: string;
      author_name?: string[];
      language?: string[];
      first_publish_year?: number;
      ia?: string[];
      cover_i?: number;
      subject?: string[];
    }> = data?.docs || [];

    let canonicalTitle: string | undefined;
    let canonicalAuthor: string | undefined;
    const iaBooks: NormalizedBookResult[] = [];

    for (const doc of docs) {
      if (!doc.title) continue;

      // Pick the first Open Library title that meaningfully matches or expands the user's query
      if (!canonicalTitle) {
        // Strip trailing Latin transliteration if Arabic title is present (e.g. "في قلبي أنثى عبرية Fe Qalbi...")
        const hasAr = /[\u0600-\u06FF]/.test(doc.title);
        const cleanedTitle = hasAr
          ? doc.title.replace(/\s+[A-Za-z][A-Za-z0-9'\s\-:.,!?]{4,}$/g, '').trim()
          : doc.title.trim();
        if (cleanedTitle.length >= 2) {
          canonicalTitle = cleanedTitle;
          canonicalAuthor = doc.author_name?.[0];
        }
      }

      if (doc.ia && doc.ia.length > 0) {
        const archiveId = doc.ia[0];
        const hasAr = /[\u0600-\u06FF]/.test(doc.title);
        const langs = doc.language || [];
        const detectedLang: 'ar' | 'en' | 'other' =
          hasAr || langs.includes('ara')
            ? 'ar'
            : langs.includes('eng')
              ? 'en'
              : 'other';

        iaBooks.push({
          id: `archive-${archiveId}`,
          source: 'archive',
          archiveId,
          title: doc.title.slice(0, 140),
          author: doc.author_name?.[0] || 'مؤلف غير معروف',
          language: detectedLang,
          coverUrl: doc.cover_i
            ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
            : `https://archive.org/services/img/${encodeURIComponent(archiveId)}`,
          subjects: (doc.subject || []).slice(0, 3),
          downloadFormat: 'pdf',
          year: doc.first_publish_year ? String(doc.first_publish_year) : undefined,
        });
      }
    }

    return {canonicalTitle, canonicalAuthor, iaBooks};
  } catch {
    return {iaBooks: []};
  }
}

function parseArchiveDocs(docs: Array<Record<string, unknown>>): NormalizedBookResult[] {
  const results: NormalizedBookResult[] = [];
  for (const doc of docs) {
    if (!doc.identifier || !doc.title) continue;
    const rawTitle = String(doc.title);
    const rawLang = Array.isArray(doc.language)
      ? doc.language.join(' ').toLowerCase()
      : String(doc.language || '').toLowerCase();
    const hasArabicChars = /[\u0600-\u06FF]/.test(rawTitle);
    const detectedLang: 'ar' | 'en' | 'other' =
      hasArabicChars || rawLang.includes('ara') || rawLang === 'ar'
        ? 'ar'
        : rawLang.includes('eng') || rawLang === 'en'
          ? 'en'
          : 'other';

    const formatsList: string[] = Array.isArray(doc.format)
      ? doc.format.map(String)
      : doc.format
        ? [String(doc.format)]
        : [];
    const lowerFormats = formatsList.map((f) => f.toLowerCase());
    const hasEpub = lowerFormats.some((f) => f.includes('epub'));
    const hasPdf = lowerFormats.some((f) => f.includes('pdf'));
    const hasTxt = lowerFormats.some((f) => f.includes('txt') || f === 'text');
    if (!hasEpub && !hasPdf && !hasTxt) continue;

    const downloadFormat: 'epub' | 'pdf' | 'txt' = hasEpub
      ? 'epub'
      : hasPdf
        ? 'pdf'
        : 'txt';

    const creator = Array.isArray(doc.creator)
      ? doc.creator[0]
      : doc.creator || 'مؤلف غير معروف';
    const desc = Array.isArray(doc.description)
      ? doc.description[0]
      : doc.description || '';
    const subjects = Array.isArray(doc.subject)
      ? doc.subject.map(String).slice(0, 3)
      : doc.subject
        ? [String(doc.subject)]
        : [];

    results.push({
      id: `archive-${String(doc.identifier)}`,
      source: 'archive',
      archiveId: String(doc.identifier),
      title: rawTitle.slice(0, 140),
      author: String(creator).slice(0, 100),
      language: detectedLang,
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(String(doc.identifier))}`,
      description: String(desc).replace(/<[^>]+>/g, '').slice(0, 200),
      subjects,
      downloadFormat,
      year: doc.year ? String(doc.year) : undefined,
    });
  }
  return results;
}

async function runArchiveQuery(
  luceneClause: string,
  lang: string,
  epubOnly: boolean,
  rows = 16,
): Promise<NormalizedBookResult[]> {
  try {
    const formatClause = epubOnly
      ? 'format:EPUB'
      : '(format:EPUB OR format:"Text PDF" OR format:PDF OR format:"DjVuTXT" OR format:Text)';
    const qParts = ['mediatype:texts', formatClause];
    if (luceneClause) {
      qParts.push(`(${luceneClause})`);
    }
    if (lang === 'ar') {
      qParts.push('(language:Arabic OR language:ara OR language:ar)');
    } else if (lang === 'en') {
      qParts.push('(language:English OR language:eng OR language:en)');
    }

    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      qParts.join(' AND '),
    )}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=language&fl[]=year&fl[]=subject&fl[]=description&fl[]=format&sort[]=downloads+desc&rows=${rows}&page=1&output=json`;

    const res = await fetchWithTimeout(url, 8500);
    if (!res.ok) return [];
    const data = await res.json();
    return parseArchiveDocs(data?.response?.docs || []);
  } catch {
    return [];
  }
}

async function searchInternetArchiveSmart(
  query: string,
  lang: string,
  epubOnly: boolean,
): Promise<NormalizedBookResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return runArchiveQuery('', lang, epubOnly, 14);
  }

  const terms = extractQueryTerms(cleanQuery);
  if (terms.length === 0) {
    return runArchiveQuery(sanitizeLuceneToken(cleanQuery), lang, epubOnly, 14);
  }

  // Stage 1: Smart orthographic variant + prefix AND search (handles أ/ا, ى/ي, ة/ه & incomplete words!)
  const andClauses = terms
    .slice(0, 5)
    .map((t) => buildLuceneTermClause(t, {prefix: true, fuzzy: false}))
    .filter(Boolean);
  const stage1Query = andClauses.join(' AND ');
  const stage1Results = await runArchiveQuery(stage1Query, lang, epubOnly, 16);

  if (stage1Results.length >= 5) {
    return stage1Results;
  }

  // Stage 2: Fuzzy typo-tolerant + relaxed OR fallback (handles genuine misspellings & extra/wrong words!)
  const fuzzyClauses = terms
    .slice(0, 5)
    .map((t) => buildLuceneTermClause(t, {prefix: true, fuzzy: true}))
    .filter(Boolean);

  // If 3+ terms, allow matching in title/creator via OR so one typo doesn't wipe out everything
  const relaxedClause =
    fuzzyClauses.length >= 2
      ? `title:(${fuzzyClauses.join(' OR ')}) OR creator:(${fuzzyClauses.join(' OR ')})`
      : fuzzyClauses[0] || '';

  const stage2Results = relaxedClause
    ? await runArchiveQuery(relaxedClause, lang, epubOnly, 18)
    : [];

  return [...stage1Results, ...stage2Results];
}

async function resolveArchiveDownloadUrl(
  archiveId: string,
  preferFormat?: string,
): Promise<{url: string; format: 'epub' | 'pdf' | 'txt'} | null> {
  try {
    const metaRes = await fetchWithTimeout(
      `https://archive.org/metadata/${encodeURIComponent(archiveId)}`,
      9500,
    );
    if (!metaRes.ok) return null;
    const meta = await metaRes.json();
    const files: Array<{name: string; format?: string; size?: string}> = meta.files || [];

    const epubFile = files.find(
      (f) =>
        f.name.toLowerCase().endsWith('.epub') &&
        (!f.size || Number(f.size) < 22 * 1024 * 1024),
    );
    const pdfFile = files.find(
      (f) =>
        f.name.toLowerCase().endsWith('.pdf') &&
        !f.name.toLowerCase().includes('_text.pdf') &&
        (!f.size || Number(f.size) < 42 * 1024 * 1024),
    ) || files.find(
      (f) =>
        f.name.toLowerCase().endsWith('.pdf') &&
        (!f.size || Number(f.size) < 42 * 1024 * 1024),
    );
    const txtFile = files.find(
      (f) =>
        (f.name.toLowerCase().endsWith('_djvu.txt') || f.name.toLowerCase().endsWith('.txt')) &&
        !f.name.toLowerCase().includes('meta') &&
        (!f.size || Number(f.size) < 10 * 1024 * 1024),
    );

    const makeEntry = (file: {name: string}, format: 'epub' | 'pdf' | 'txt') => ({
      url: `https://archive.org/download/${encodeURIComponent(archiveId)}/${encodeArchivePath(file.name)}`,
      format,
    });

    // Honor explicit fallback request (e.g. if EPUB parsing failed, client retries with preferFormat=pdf or txt)
    if (preferFormat === 'pdf' && pdfFile) return makeEntry(pdfFile, 'pdf');
    if (preferFormat === 'txt' && txtFile) return makeEntry(txtFile, 'txt');

    // Default priority: Clean EPUB -> PDF (faithful typography & Arabic layout!) -> Plain Text
    if (epubFile) return makeEntry(epubFile, 'epub');
    if (pdfFile) return makeEntry(pdfFile, 'pdf');
    if (txtFile) return makeEntry(txtFile, 'txt');
    return null;
  } catch {
    return null;
  }
}

function deduplicateAndRank(
  items: NormalizedBookResult[],
  rawQuery: string,
  correctedQuery: string | undefined,
  lang: string,
): NormalizedBookResult[] {
  const byId = new Map<string, NormalizedBookResult>();
  const byTitleKey = new Map<string, NormalizedBookResult>();

  const formatWeight = (fmt?: string) => {
    if (fmt === 'epub') return 3;
    if (fmt === 'pdf') return 2;
    if (fmt === 'txt') return 1;
    return 0;
  };

  for (const item of items) {
    if (byId.has(item.id)) continue;
    byId.set(item.id, item);

    const titleKey = normalizeSearchText(item.title).slice(0, 60);
    const existing = byTitleKey.get(titleKey);
    if (!existing || formatWeight(item.downloadFormat) > formatWeight(existing.downloadFormat)) {
      byTitleKey.set(titleKey, item);
    }
  }

  const unique = Array.from(byTitleKey.values());
  const isArabicQuery = /[\u0600-\u06FF]/.test(rawQuery) || lang === 'ar';

  const scored = unique.map((item) => {
    const candidate = `${item.title} ${item.author}`;
    const rawScore = rawQuery ? computeFuzzyRelevance(rawQuery, candidate) : 50;
    const corrScore = correctedQuery ? computeFuzzyRelevance(correctedQuery, candidate) : 0;
    const matchScore = Math.max(rawScore, corrScore);

    const fmtBonus =
      item.downloadFormat === 'epub' ? 9 : item.downloadFormat === 'pdf' ? 6 : 2;
    const langBonus =
      (isArabicQuery && item.language === 'ar') || (!isArabicQuery && item.language === 'en')
        ? 7
        : 0;
    return {
      item,
      matchScore,
      totalScore: matchScore + fmtBonus + langBonus,
    };
  });

  // Drop clearly irrelevant noise returned by loose fuzzy/OR fallback queries
  const minThreshold = rawQuery.trim().length >= 3 ? 28 : 0;
  const filtered = scored.filter((s) => s.matchScore >= minThreshold);
  const finalPool = filtered.length > 0 ? filtered : scored;

  finalPool.sort((a, b) => b.totalScore - a.totalScore);
  return finalPool.map((s) => s.item).slice(0, 24);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.get('/api/books/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    const lang = String(req.query.lang || 'all');
    const epubOnly = req.query.epubOnly === 'true';

    try {
      const isArabicQuery = /[\u0600-\u06FF]/.test(q) || lang === 'ar';

      // Run smart Archive.org search + Open Library canonical resolution + Gutendex in parallel
      const [archivePrimary, olHints, gutendexPrimary] = await Promise.all([
        searchInternetArchiveSmart(q, lang, epubOnly),
        q.length >= 2 ? resolveOpenLibraryHints(q) : Promise.resolve({iaBooks: []} as OpenLibraryHint),
        lang === 'ar' && !q ? Promise.resolve([]) : searchGutendex(q, lang),
      ]);

      let combined: NormalizedBookResult[] = [
        ...archivePrimary,
        ...(epubOnly
          ? gutendexPrimary.filter((g) => g.downloadFormat === 'epub')
          : gutendexPrimary),
      ];

      let correctedQuery: string | undefined;

      // If Open Library found a cleaner canonical title (e.g. "فى قلبي انثي عبرية" -> "في قلبي أنثى عبرية"),
      // search Archive.org & Gutendex with that canonical title as well!
      const normRaw = normalizeSearchText(q);
      const canonicalCandidate = olHints.canonicalTitle;
      const normCanonical = canonicalCandidate ? normalizeSearchText(canonicalCandidate) : '';
      const isUsefulCanonical =
        Boolean(canonicalCandidate) &&
        normCanonical.length >= 2 &&
        (normCanonical !== normRaw || canonicalCandidate !== q) &&
        computeFuzzyRelevance(q, `${canonicalCandidate} ${olHints.canonicalAuthor || ''}`) >= 35;

      if (isUsefulCanonical && canonicalCandidate) {
        const secondarySearches: Array<Promise<NormalizedBookResult[]>> = [
          searchInternetArchiveSmart(canonicalCandidate, lang, epubOnly),
        ];
        if (!isArabicQuery) {
          secondarySearches.push(searchGutendex(canonicalCandidate, lang));
        }
        const secondaryResults = (await Promise.all(secondarySearches)).flat();
        const filteredSecondary = epubOnly
          ? secondaryResults.filter((r) => r.downloadFormat === 'epub')
          : secondaryResults;

        if (filteredSecondary.length > 0) {
          combined.push(...filteredSecondary);
          if (canonicalCandidate.trim() !== q.trim()) {
            correctedQuery = canonicalCandidate;
          }
        }
      }

      // Include Open Library linked Archive IDs if not strictly epubOnly
      if (!epubOnly && olHints.iaBooks.length > 0) {
        combined.push(...olHints.iaBooks);
      }

      let ranked = deduplicateAndRank(combined, q, correctedQuery, lang);
      let relaxedEpubFilter = false;
      let notice: string | undefined;

      // Automatic smart fallback: if user had "EPUB نظيف فقط" enabled and got 0 matches,
      // automatically broaden to PDF & TXT so the user still gets the book instead of a dead error!
      if (epubOnly && ranked.length === 0 && q.length >= 2) {
        const relaxedQuery = correctedQuery || q;
        const [relaxedArchive, relaxedArchiveOrig] = await Promise.all([
          searchInternetArchiveSmart(relaxedQuery, lang, false),
          correctedQuery && correctedQuery !== q
            ? searchInternetArchiveSmart(q, lang, false)
            : Promise.resolve([]),
        ]);
        const relaxedCombined = [
          ...relaxedArchive,
          ...relaxedArchiveOrig,
          ...gutendexPrimary,
          ...olHints.iaBooks,
        ];
        const relaxedRanked = deduplicateAndRank(relaxedCombined, q, correctedQuery, lang);
        if (relaxedRanked.length > 0) {
          ranked = relaxedRanked;
          relaxedEpubFilter = true;
          notice = 'لم نجد نسخة EPUB لهذا البحث، فعرضنا لك النسخ المتاحة (PDF / نصي) تلقائياً.';
        }
      }

      // If strict language filter returned 0 results for a specific query, retry across all languages
      if (ranked.length === 0 && lang !== 'all' && q.length >= 2) {
        const crossLang = await searchInternetArchiveSmart(correctedQuery || q, 'all', false);
        const crossRanked = deduplicateAndRank(
          [...crossLang, ...olHints.iaBooks],
          q,
          correctedQuery,
          'all',
        );
        if (crossRanked.length > 0) {
          ranked = crossRanked;
          notice = 'وسّعنا البحث ليشمل جميع اللغات للعثور على أقرب نتائج لطلبك.';
        }
      }

      res.json({
        results: ranked,
        correctedQuery,
        relaxedEpubFilter,
        notice,
      });
    } catch {
      res.status(500).json({error: 'تعذر البحث في المكتبات المفتوحة حالياً.'});
    }
  });

  app.get('/api/books/fetch', async (req, res) => {
    const archiveId = String(req.query.archiveId || '').trim();
    const preferFormat = String(req.query.preferFormat || '').trim().toLowerCase();
    let targetUrl = String(req.query.url || '').trim();
    let format = String(req.query.format || 'txt');

    try {
      if (archiveId) {
        if (!/^[a-zA-Z0-9._-]+$/.test(archiveId)) {
          res.status(400).json({error: 'معرّف الكتاب غير صالح.'});
          return;
        }
        const resolved = await resolveArchiveDownloadUrl(archiveId, preferFormat || undefined);
        if (!resolved) {
          res.status(404).json({
            error: 'لم يتم العثور على نسخة EPUB أو PDF أو نصية قابلة للقراءة لهذا الكتاب.',
          });
          return;
        }
        targetUrl = resolved.url;
        format = resolved.format;
      }

      if (!targetUrl || !isAllowedBookUrl(targetUrl)) {
        res.status(400).json({error: 'رابط الكتاب غير مسموح به.'});
        return;
      }

      const upstream = await fetchWithTimeout(targetUrl, 30000);
      if (!upstream.ok) {
        res.status(502).json({error: 'تعذر تحميل ملف الكتاب من المصدر.'});
        return;
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('X-Book-Format', format);
      res.setHeader(
        'Content-Type',
        format === 'epub'
          ? 'application/epub+zip'
          : format === 'pdf'
            ? 'application/pdf'
            : 'text/plain; charset=utf-8',
      );
      res.send(buffer);
    } catch {
      res.status(502).json({error: 'انتهت مهلة تحميل الكتاب، حاول مرة أخرى.'});
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
        },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not Found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Waraq server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
