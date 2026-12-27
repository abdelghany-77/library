import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {Readable} from 'stream';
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

interface SearchResponsePayload {
  results: NormalizedBookResult[];
  correctedQuery?: string;
  relaxedEpubFilter: boolean;
  notice?: string;
}

interface ArchiveFileCandidate {
  url: string;
  format: 'epub' | 'pdf' | 'txt';
  sizeBytes: number;
}

// Fast in-memory TTL LRU caches so repeat searches & downloads return in <5ms
const searchCache = new Map<string, {expiresAt: number; payload: SearchResponsePayload}>();
const archiveCandidatesCache = new Map<string, {expiresAt: number; candidates: ArchiveFileCandidate[]}>();

function getCachedSearch(key: string): SearchResponsePayload | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(key);
    return null;
  }
  return entry.payload;
}

function setCachedSearch(key: string, payload: SearchResponsePayload): void {
  if (searchCache.size >= 200) {
    const firstKey = searchCache.keys().next().value;
    if (firstKey) searchCache.delete(firstKey);
  }
  searchCache.set(key, {expiresAt: Date.now() + 15 * 60 * 1000, payload});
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
 * Lean, high-speed Lucene clause builder: keeps Archive.org Solr queries fast (~0.4-1.2s)
 * while still covering Arabic orthographic differences (أ/ا, ى/ي, ة/ه) and incomplete words.
 */
function buildLuceneTermClause(
  word: string,
  options: {prefix?: boolean; fuzzy?: boolean},
): string {
  const variants = expandArabicWordVariants(word).map(sanitizeLuceneToken).filter(Boolean);
  const parts = new Set<string>(variants.slice(0, 4));

  const isAr = /[\u0600-\u06FF]/.test(word);
  const stem = isAr ? stripArabicAl(word) : word;

  if (options.prefix && word.length >= 3) {
    parts.add(`${word}*`);
    if (isAr && word.length >= 4 && /[ةهيىا]$/.test(word)) {
      parts.add(`${word.slice(0, -1)}*`);
    } else if (stem !== word && stem.length >= 3) {
      parts.add(`${stem}*`);
    }
  }

  if (options.fuzzy && word.length >= 4) {
    parts.add(`${word}~1`);
  }

  const arr = Array.from(parts).slice(0, 6);
  if (arr.length === 0) return '';
  if (arr.length === 1) return arr[0];
  return `(${arr.join(' OR ')})`;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WaraqReader/1.0)',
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
    const res = await fetchWithTimeout(url, 3800);
    if (!res.ok) return [];
    const data = await res.json();
    const results: NormalizedBookResult[] = [];
    for (const item of (data.results || []).slice(0, 12)) {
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

async function resolveOpenLibraryHints(query: string): Promise<OpenLibraryHint> {
  if (!query.trim()) return {iaBooks: []};
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(
      query.trim(),
    )}&fields=title,author_name,language,first_publish_year,ia,cover_i&limit=5`;
    const res = await fetchWithTimeout(url, 2600);
    if (!res.ok) return {iaBooks: []};
    const data = await res.json();
    const docs: Array<{
      title?: string;
      author_name?: string[];
      language?: string[];
      first_publish_year?: number;
      ia?: string[];
      cover_i?: number;
    }> = data?.docs || [];

    let canonicalTitle: string | undefined;
    let canonicalAuthor: string | undefined;
    const iaBooks: NormalizedBookResult[] = [];

    for (const doc of docs) {
      if (!doc.title) continue;

      if (!canonicalTitle) {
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
          subjects: [],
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

    results.push({
      id: `archive-${String(doc.identifier)}`,
      source: 'archive',
      archiveId: String(doc.identifier),
      title: rawTitle.slice(0, 140),
      author: String(creator).slice(0, 100),
      language: detectedLang,
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(String(doc.identifier))}`,
      subjects: [],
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
  timeoutMs = 4500,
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
    )}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=language&fl[]=year&fl[]=format&sort[]=downloads+desc&rows=${rows}&page=1&output=json`;

    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return [];
    const data = await res.json();
    return parseArchiveDocs(data?.response?.docs || []);
  } catch {
    return [];
  }
}

async function searchArchiveFast(
  query: string,
  lang: string,
  epubOnly: boolean,
  fuzzy = false,
): Promise<NormalizedBookResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return runArchiveQuery('', lang, epubOnly, 14, 4200);
  }

  const terms = extractQueryTerms(cleanQuery);
  if (terms.length === 0) {
    return runArchiveQuery(sanitizeLuceneToken(cleanQuery), lang, epubOnly, 14, 4200);
  }

  const clauses = terms
    .slice(0, 4)
    .map((t) => buildLuceneTermClause(t, {prefix: true, fuzzy}))
    .filter(Boolean);

  const expr =
    fuzzy && clauses.length >= 2
      ? `title:(${clauses.join(' OR ')}) OR creator:(${clauses.join(' OR ')})`
      : clauses.join(' AND ');

  return runArchiveQuery(expr, lang, epubOnly, 16, 4500);
}

/**
 * Resolves ranked downloadable file candidates for an Archive.org item with caching.
 * Caps file sizes sensibly so Cloud Run proxy & mobile phones download smoothly without timeouts.
 */
async function resolveArchiveCandidates(
  archiveId: string,
  preferFormat?: string,
): Promise<ArchiveFileCandidate[]> {
  const cached = archiveCandidatesCache.get(archiveId);
  let all: ArchiveFileCandidate[];

  if (cached && Date.now() < cached.expiresAt) {
    all = cached.candidates;
  } else {
    try {
      const metaRes = await fetchWithTimeout(
        `https://archive.org/metadata/${encodeURIComponent(archiveId)}`,
        6500,
      );
      if (!metaRes.ok) return [];
      const meta = await metaRes.json();
      const files: Array<{name: string; format?: string; size?: string; private?: string}> =
        meta.files || [];

      const publicFiles = files.filter((f) => f.private !== 'true');
      const toSize = (f: {size?: string}) => Number(f.size || 0);
      const makeEntry = (
        file: {name: string; size?: string},
        format: 'epub' | 'pdf' | 'txt',
      ): ArchiveFileCandidate => ({
        url: `https://archive.org/download/${encodeURIComponent(archiveId)}/${encodeArchivePath(file.name)}`,
        format,
        sizeBytes: toSize(file),
      });

      const epubs = publicFiles
        .filter((f) => f.name.toLowerCase().endsWith('.epub') && toSize(f) < 18 * 1024 * 1024)
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'epub'));

      const pdfs = publicFiles
        .filter(
          (f) =>
            f.name.toLowerCase().endsWith('.pdf') &&
            toSize(f) < 18 * 1024 * 1024,
        )
        .sort((a, b) => {
          const aText = a.name.toLowerCase().includes('_text.pdf') ? 1 : 0;
          const bText = b.name.toLowerCase().includes('_text.pdf') ? 1 : 0;
          if (aText !== bText) return aText - bText;
          return toSize(a) - toSize(b);
        })
        .map((f) => makeEntry(f, 'pdf'));

      const txts = publicFiles
        .filter(
          (f) =>
            (f.name.toLowerCase().endsWith('_djvu.txt') || f.name.toLowerCase().endsWith('.txt')) &&
            !f.name.toLowerCase().includes('meta') &&
            toSize(f) < 10 * 1024 * 1024,
        )
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'txt'));

      all = [...epubs.slice(0, 2), ...pdfs.slice(0, 2), ...txts.slice(0, 2)];

      if (archiveCandidatesCache.size >= 200) {
        const firstKey = archiveCandidatesCache.keys().next().value;
        if (firstKey) archiveCandidatesCache.delete(firstKey);
      }
      archiveCandidatesCache.set(archiveId, {
        expiresAt: Date.now() + 30 * 60 * 1000,
        candidates: all,
      });
    } catch {
      return [];
    }
  }

  if (preferFormat === 'pdf' || preferFormat === 'txt' || preferFormat === 'epub') {
    const preferred = all.filter((c) => c.format === preferFormat);
    const others = all.filter((c) => c.format !== preferFormat);
    return [...preferred, ...others];
  }
  return all;
}

function deduplicateAndRank(
  items: NormalizedBookResult[],
  rawQuery: string,
  correctedQuery: string | undefined,
  lang: string,
): Array<{item: NormalizedBookResult; matchScore: number; totalScore: number}> {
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

  const minThreshold = rawQuery.trim().length >= 3 ? 28 : 0;
  const filtered = scored.filter((s) => s.matchScore >= minThreshold);
  const finalPool = filtered.length > 0 ? filtered : scored;

  finalPool.sort((a, b) => b.totalScore - a.totalScore);
  return finalPool.slice(0, 24);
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

    const cacheKey = `${normalizeSearchText(q)}|${lang}|${epubOnly ? '1' : '0'}`;
    const cached = getCachedSearch(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.json(cached);
      return;
    }

    try {
      const isArabicQuery = /[\u0600-\u06FF]/.test(q) || lang === 'ar';

      // Fast Parallel Round 1:
      // - Skip Gutendex for Arabic queries (Gutendex has ~0 Arabic books and stalled every search by 8.5s!)
      // - Run Archive Stage 1 + Open Library hints concurrently with tight timeouts
      const [archivePrimary, olHints, gutendexPrimary] = await Promise.all([
        searchArchiveFast(q, lang, epubOnly, false),
        q.length >= 2 ? resolveOpenLibraryHints(q) : Promise.resolve({iaBooks: []} as OpenLibraryHint),
        isArabicQuery ? Promise.resolve([]) : searchGutendex(q, lang),
      ]);

      const combined: NormalizedBookResult[] = [
        ...archivePrimary,
        ...(epubOnly
          ? gutendexPrimary.filter((g) => g.downloadFormat === 'epub')
          : gutendexPrimary),
      ];

      if (!epubOnly && olHints.iaBooks.length > 0) {
        combined.push(...olHints.iaBooks);
      }

      let correctedQuery: string | undefined;
      let rankedEntries = deduplicateAndRank(combined, q, undefined, lang);
      const strongCount = rankedEntries.filter((e) => e.matchScore >= 52).length;

      // ONLY run Round 2 (canonical title correction or fuzzy fallback) when Round 1 had < 3 strong matches!
      if (strongCount < 3 && q.length >= 2) {
        const normRaw = normalizeSearchText(q);
        const canonicalCandidate = olHints.canonicalTitle;
        const normCanonical = canonicalCandidate ? normalizeSearchText(canonicalCandidate) : '';
        const hasCanonical =
          Boolean(canonicalCandidate) &&
          normCanonical.length >= 2 &&
          (normCanonical !== normRaw || canonicalCandidate !== q) &&
          computeFuzzyRelevance(q, `${canonicalCandidate} ${olHints.canonicalAuthor || ''}`) >= 35;

        const round2Tasks: Array<Promise<NormalizedBookResult[]>> = [];
        if (hasCanonical && canonicalCandidate) {
          round2Tasks.push(searchArchiveFast(canonicalCandidate, lang, epubOnly, false));
          if (!isArabicQuery) {
            round2Tasks.push(searchGutendex(canonicalCandidate, lang));
          }
        }
        // Always include fast fuzzy fallback if Round 1 was sparse
        round2Tasks.push(searchArchiveFast(hasCanonical && canonicalCandidate ? canonicalCandidate : q, lang, epubOnly, true));

        const round2Results = (await Promise.all(round2Tasks)).flat();
        const filteredRound2 = epubOnly
          ? round2Results.filter((r) => r.downloadFormat === 'epub')
          : round2Results;

        if (filteredRound2.length > 0) {
          combined.push(...filteredRound2);
          if (hasCanonical && canonicalCandidate && canonicalCandidate.trim() !== q.trim()) {
            correctedQuery = canonicalCandidate;
          }
          rankedEntries = deduplicateAndRank(combined, q, correctedQuery, lang);
        }
      }

      let ranked = rankedEntries.map((e) => e.item);
      let relaxedEpubFilter = false;
      let notice: string | undefined;

      // Smart automatic fallback if strict EPUB filter returned 0 results
      if (epubOnly && ranked.length === 0 && q.length >= 2) {
        const relaxedQuery = correctedQuery || q;
        const relaxedArchive = await searchArchiveFast(relaxedQuery, lang, false, false);
        const relaxedCombined = [...relaxedArchive, ...gutendexPrimary, ...olHints.iaBooks];
        const relaxedRanked = deduplicateAndRank(relaxedCombined, q, correctedQuery, lang).map(
          (e) => e.item,
        );
        if (relaxedRanked.length > 0) {
          ranked = relaxedRanked;
          relaxedEpubFilter = true;
          notice = 'لم نجد نسخة EPUB لهذا البحث، فعرضنا لك النسخ المتاحة (PDF / نصي) تلقائياً.';
        }
      }

      // Cross-language fallback if language filter returned 0 results
      if (ranked.length === 0 && lang !== 'all' && q.length >= 2) {
        const crossLang = await searchArchiveFast(correctedQuery || q, 'all', false, true);
        const crossRanked = deduplicateAndRank(
          [...crossLang, ...olHints.iaBooks],
          q,
          correctedQuery,
          'all',
        ).map((e) => e.item);
        if (crossRanked.length > 0) {
          ranked = crossRanked;
          notice = 'وسّعنا البحث ليشمل جميع اللغات للعثور على أقرب نتائج لطلبك.';
        }
      }

      const payload: SearchResponsePayload = {
        results: ranked,
        correctedQuery,
        relaxedEpubFilter,
        notice,
      };
      if (ranked.length > 0) {
        setCachedSearch(cacheKey, payload);
      }
      res.json(payload);
    } catch {
      res.status(500).json({error: 'تعذر البحث في المكتبات المفتوحة حالياً.'});
    }
  });

  /**
   * High-reliability STREAMING book downloader:
   * - Automatically tries alternative Archive.org files if one file returns 502/403/timeout.
   * - Streams upstream bytes immediately (no RAM buffering, instant TTFB, zero proxy timeouts!).
   */
  app.get('/api/books/fetch', async (req, res) => {
    const archiveId = String(req.query.archiveId || '').trim();
    const preferFormat = String(req.query.preferFormat || '').trim().toLowerCase();
    const directUrl = String(req.query.url || '').trim();
    const directFormat = String(req.query.format || 'txt');

    try {
      let candidates: Array<{url: string; format: string}> = [];

      if (archiveId) {
        if (!/^[a-zA-Z0-9._-]+$/.test(archiveId)) {
          res.status(400).json({error: 'معرّف الكتاب غير صالح.'});
          return;
        }
        const resolved = await resolveArchiveCandidates(archiveId, preferFormat || undefined);
        if (resolved.length === 0) {
          res.status(404).json({
            error: 'لم يتم العثور على نسخة EPUB أو PDF أو نصية مناسبة الحجم لهذا الكتاب.',
          });
          return;
        }
        candidates = resolved;
      } else if (directUrl) {
        if (!isAllowedBookUrl(directUrl)) {
          res.status(400).json({error: 'رابط الكتاب غير مسموح به.'});
          return;
        }
        candidates = [{url: directUrl, format: directFormat}];
      } else {
        res.status(400).json({error: 'لم يتم تحديد رابط الكتاب.'});
        return;
      }

      let activeUpstream: Response | null = null;
      let activeFormat = candidates[0].format;

      for (const cand of candidates.slice(0, 3)) {
        if (!isAllowedBookUrl(cand.url)) continue;
        try {
          const upstream = await fetchWithTimeout(cand.url, 18000);
          if (upstream.ok && upstream.body) {
            activeUpstream = upstream;
            activeFormat = cand.format;
            break;
          }
          // Consume/cancel non-OK body cleanly
          await upstream.body?.cancel().catch(() => {});
        } catch {
          // Try next candidate format automatically
        }
      }

      if (!activeUpstream || !activeUpstream.body) {
        res.status(502).json({
          error: 'المصدر الخارجي لهذا الكتاب غير متاح حالياً. جرّب كتاباً آخر أو نسخة أخرى.',
        });
        return;
      }

      res.setHeader('X-Book-Format', activeFormat);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Type',
        activeFormat === 'epub'
          ? 'application/epub+zip'
          : activeFormat === 'pdf'
            ? 'application/pdf'
            : 'text/plain; charset=utf-8',
      );
      const contentLength = activeUpstream.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      res.flushHeaders();

      // Stream upstream directly to client (zero server RAM buffer & zero proxy idle timeout!)
      const nodeStream = Readable.fromWeb(
        activeUpstream.body as unknown as import('stream/web').ReadableStream,
      );
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        nodeStream.destroy();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({error: 'انتهت مهلة تحميل الكتاب، حاول مرة أخرى.'});
      } else if (!res.writableEnded) {
        res.end();
      }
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
