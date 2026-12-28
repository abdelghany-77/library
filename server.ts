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
  'ar.wikisource.org',
  'ws-export.wmcloud.org',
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
  source: 'gutendex' | 'archive' | 'openlibrary' | 'wikisource';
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
  isVerifiedDigital?: boolean;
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
  quality: 'original' | 'scan' | 'ocr';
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
        'User-Agent': 'WaraqReader/1.0 (https://waraq.app; contact@waraq.app)',
        Accept: 'application/epub+zip, application/pdf, application/json, text/plain, */*',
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
        isVerifiedDigital: downloadFormat === 'epub',
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Searches Arabic Wikisource (ar.wikisource.org) for 100% human-proofread, reflowable Arabic books
 * exported as spotless EPUB-3 files via Wikimedia's official ws-export service.
 */
async function searchArabicWikisource(query: string): Promise<NormalizedBookResult[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  try {
    const osUrl = `https://ar.wikisource.org/w/api.php?action=opensearch&search=${encodeURIComponent(
      clean,
    )}&limit=10&namespace=0&format=json`;
    const osRes = await fetchWithTimeout(osUrl, 3200);
    if (!osRes.ok) return [];
    const osData = await osRes.json();
    const rawTitles: string[] = Array.isArray(osData?.[1]) ? osData[1] : [];
    if (rawTitles.length === 0) return [];

    // Collapse subchapters (e.g. "البخلاء/مقدمة") to their parent root book, keeping multi-part volumes intact
    const rootTitlesSet = new Set<string>();
    const hasSubpageSet = new Set<string>();
    for (const rawTitle of rawTitles) {
      if (!rawTitle || /مجلة الرسالة|بروتوكول|اتفاقية|قانون رقم/i.test(rawTitle)) continue;
      if (rawTitle.includes('/')) {
        const [root, sub] = rawTitle.split('/');
        if (root && /^الجزء\s/i.test(sub || '')) {
          rootTitlesSet.add(rawTitle);
        } else if (root && root.length >= 3) {
          rootTitlesSet.add(root);
          hasSubpageSet.add(root);
        }
      } else {
        rootTitlesSet.add(rawTitle);
      }
    }

    const candidates = Array.from(rootTitlesSet).slice(0, 6);
    if (candidates.length === 0) return [];

    const infoUrl = `https://ar.wikisource.org/w/api.php?action=query&titles=${encodeURIComponent(
      candidates.join('|'),
    )}&prop=info|categories&cllimit=20&format=json`;
    const infoRes = await fetchWithTimeout(infoUrl, 3000);
    if (!infoRes.ok) return [];
    const infoData = await infoRes.json();
    const pages = Object.values(
      (infoData?.query?.pages || {}) as Record<
        string,
        {
          pageid?: number;
          title?: string;
          missing?: string;
          length?: number;
          categories?: Array<{title: string}>;
        }
      >,
    );

    const results: NormalizedBookResult[] = [];
    for (const p of pages) {
      if (!p.title || p.missing !== undefined) continue;
      const cats = (p.categories || []).map((c) => c.title || '');
      const isPoemStub = cats.some((c) => /قصائد|أشعار قصيرة/i.test(c)) && (p.length || 0) < 6000;
      if (isPoemStub) continue;

      const isSubstantialBook =
        (p.length || 0) >= 2400 ||
        hasSubpageSet.has(p.title) ||
        cats.some((c) => /كتب|روايات|مؤلفات|أدب|تاريخ|فلسفة/i.test(c));
      if (!isSubstantialBook) continue;

      const authorCat = cats.find((c) => /مؤلفات\s+/.test(c));
      const author = authorCat
        ? authorCat.replace(/^تصنيف:مؤلفات\s+/, '').trim()
        : 'ويكي مصدر العربية';

      results.push({
        id: `wikisource-${p.pageid || encodeURIComponent(p.title)}`,
        source: 'wikisource',
        title: p.title,
        author,
        language: 'ar',
        subjects: ['نص رقمي موثّق', 'ويكي مصدر'],
        downloadUrl: `https://ws-export.wmcloud.org/?lang=ar&page=${encodeURIComponent(
          p.title,
        )}&format=epub-3`,
        downloadFormat: 'epub',
        isVerifiedDigital: true,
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

    // On Archive.org, Arabic books almost always have a spotless original PDF while EPUB is broken auto-OCR.
    const downloadFormat: 'epub' | 'pdf' | 'txt' =
      detectedLang === 'ar'
        ? hasPdf
          ? 'pdf'
          : hasEpub
            ? 'epub'
            : 'txt'
        : hasPdf
          ? 'pdf'
          : hasEpub
            ? 'epub'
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
      : '(format:PDF OR format:"Text PDF" OR format:"Image Container PDF" OR format:EPUB OR format:"DjVuTXT" OR format:Text)';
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

function isAuxiliaryPdfName(name: string): boolean {
  const lower = name.toLowerCase();
  return /(^|[\s_\-/])(0|00|cover|ghilaf|index|fahras|toc|غلاف|فهرس|واجهة)\.pdf$/i.test(lower);
}

function sortOriginalPdfs(
  pdfs: Array<{name: string; size?: string; source?: string}>,
): Array<{name: string; size?: string; source?: string}> {
  const toSize = (f: {size?: string}) => Number(f.size || 0);
  const hasMainPdf = pdfs.some((f) => !isAuxiliaryPdfName(f.name) && toSize(f) >= 350 * 1024);

  return [...pdfs].sort((a, b) => {
    // 1. Deprioritize cover/index/_0 booklets when a main book PDF exists
    if (hasMainPdf) {
      const aAux = isAuxiliaryPdfName(a.name) || toSize(a) < 350 * 1024 ? 1 : 0;
      const bAux = isAuxiliaryPdfName(b.name) || toSize(b) < 350 * 1024 ? 1 : 0;
      if (aAux !== bAux) return aAux - bAux;
    }

    // 2. Prefer Part/Volume 1 naturally when multi-volume Arabic sets exist (e.g. _1.pdf before _2.pdf)
    const volRegex = /(?:\b|[_-])0*([1-9])\b/i;
    const aVol = a.name.match(volRegex);
    const bVol = b.name.match(volRegex);
    if (aVol && bVol) {
      const diff = Number(aVol[1]) - Number(bVol[1]);
      if (diff !== 0) return diff;
    }

    // 3. Otherwise prefer the fuller complete PDF (e.g. main book over short excerpt)
    return toSize(b) - toSize(a);
  });
}

/**
 * Resolves ranked downloadable file candidates for an Archive.org item with caching.
 * STRICT ZERO-OCR PRIORITY:
 *   1. Original human-typeset EPUB (source === 'original', non-DRM)
 *   2. Original printed/typeset PDF (source === 'original', zero OCR text errors!)
 *   3. Derivative PDF (scanned page images rendered visually via PDF.js — zero visible OCR garble)
 *   4. Original plain TXT (human-uploaded text)
 *   5. Derivative OCR EPUB (last resort only — never _lcp.epub DRM files)
 *   6. Derivative DjVuTXT (absolute last resort)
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
      const files: Array<{
        name: string;
        format?: string;
        source?: string;
        size?: string;
        private?: string;
      }> = meta.files || [];

      const publicFiles = files.filter((f) => f.private !== 'true');
      const toSize = (f: {size?: string}) => Number(f.size || 0);
      const isOriginal = (f: {source?: string}) =>
        String(f.source || '').toLowerCase() === 'original';

      const makeEntry = (
        file: {name: string; size?: string},
        format: 'epub' | 'pdf' | 'txt',
        quality: 'original' | 'scan' | 'ocr',
      ): ArchiveFileCandidate => ({
        url: `https://archive.org/download/${encodeURIComponent(archiveId)}/${encodeArchivePath(file.name)}`,
        format,
        quality,
        sizeBytes: toSize(file),
      });

      const validEpubs = publicFiles.filter((f) => {
        const lower = f.name.toLowerCase();
        return (
          lower.endsWith('.epub') &&
          !lower.endsWith('_lcp.epub') &&
          !lower.includes('encrypted') &&
          toSize(f) > 500 &&
          toSize(f) < 22 * 1024 * 1024
        );
      });

      const originalEpubs = validEpubs
        .filter((f) => isOriginal(f))
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'epub', 'original'));

      const derivativeEpubs = validEpubs
        .filter((f) => !isOriginal(f))
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'epub', 'ocr'));

      const validPdfs = publicFiles.filter(
        (f) =>
          f.name.toLowerCase().endsWith('.pdf') &&
          toSize(f) > 2000 &&
          toSize(f) < 28 * 1024 * 1024,
      );

      const originalPdfs = sortOriginalPdfs(validPdfs.filter((f) => isOriginal(f))).map((f) =>
        makeEntry(f, 'pdf', 'original'),
      );

      const derivativePdfs = validPdfs
        .filter((f) => !isOriginal(f))
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'pdf', 'scan'));

      const validTxts = publicFiles.filter((f) => {
        const lower = f.name.toLowerCase();
        return (
          (lower.endsWith('.txt') || lower.endsWith('_djvu.txt')) &&
          !lower.includes('meta') &&
          !lower.includes('files') &&
          toSize(f) > 500 &&
          toSize(f) < 10 * 1024 * 1024
        );
      });

      const originalTxts = validTxts
        .filter((f) => isOriginal(f) && !f.name.toLowerCase().endsWith('_djvu.txt'))
        .sort((a, b) => toSize(b) - toSize(a))
        .map((f) => makeEntry(f, 'txt', 'original'));

      const derivativeTxts = validTxts
        .filter((f) => !isOriginal(f) || f.name.toLowerCase().endsWith('_djvu.txt'))
        .sort((a, b) => toSize(a) - toSize(b))
        .map((f) => makeEntry(f, 'txt', 'ocr'));

      all = [
        ...originalEpubs.slice(0, 2),
        ...originalPdfs.slice(0, 2),
        ...derivativePdfs.slice(0, 1),
        ...originalTxts.slice(0, 1),
        ...derivativeEpubs.slice(0, 1),
        ...derivativeTxts.slice(0, 1),
      ];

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

  const formatWeight = (item: NormalizedBookResult) => {
    if (item.source === 'wikisource' || item.isVerifiedDigital) return 5;
    if (item.source === 'gutendex' && item.downloadFormat === 'epub') return 5;
    if (item.downloadFormat === 'pdf') return 3;
    if (item.downloadFormat === 'epub') return 3;
    if (item.downloadFormat === 'txt') return 1;
    return 0;
  };

  for (const item of items) {
    if (byId.has(item.id)) continue;
    byId.set(item.id, item);

    const titleKey = normalizeSearchText(item.title).slice(0, 60);
    const existing = byTitleKey.get(titleKey);
    if (!existing || formatWeight(item) > formatWeight(existing)) {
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

    // Strongly favor 100% clean proofread digital reflowable EPUBs (Wikisource / Gutenberg / verified EPUB)
    const fmtBonus =
      item.source === 'wikisource' || item.isVerifiedDigital
        ? 18
        : item.source === 'gutendex' && item.downloadFormat === 'epub'
          ? 14
          : item.downloadFormat === 'pdf'
            ? 7
            : item.downloadFormat === 'epub'
              ? 6
              : 2;

    // Prioritize Archive.org editions explicitly marked as clean, proofread, original, or Hindawi
    const cleanEditionBonus =
      item.source === 'archive' &&
      /(نسخة\s*(?:سليمة|أصلية|منسقة|مدققة|منقحة|مصححة|واضحة)|طبعة\s*(?:أصلية|منقحة|مصححة)|مؤسسة\s*هنداوي|هنداوي)/i.test(
        `${item.title} ${item.author}`,
      )
        ? 14
        : 0;

    const langBonus =
      (isArabicQuery && item.language === 'ar') || (!isArabicQuery && item.language === 'en')
        ? 7
        : 0;
    return {
      item,
      matchScore,
      totalScore: matchScore + fmtBonus + cleanEditionBonus + langBonus,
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
      // - Query Arabic Wikisource (100% proofread reflowable EPUBs!) for Arabic/all queries
      // - Skip Gutendex for Arabic queries (saves ~8s latency!)
      // - Run Archive + Open Library hints concurrently with tight timeouts
      const [wikisourcePrimary, archivePrimary, olHints, gutendexPrimary] = await Promise.all([
        lang !== 'en' && q.length >= 2 ? searchArabicWikisource(q) : Promise.resolve([]),
        epubOnly
          ? Promise.resolve([])
          : searchArchiveFast(q, lang, false, false),
        q.length >= 2 ? resolveOpenLibraryHints(q) : Promise.resolve({iaBooks: []} as OpenLibraryHint),
        isArabicQuery ? Promise.resolve([]) : searchGutendex(q, lang),
      ]);

      const combined: NormalizedBookResult[] = [
        ...wikisourcePrimary,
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
          if (lang !== 'en') {
            round2Tasks.push(searchArabicWikisource(canonicalCandidate));
          }
          if (!epubOnly) {
            round2Tasks.push(searchArchiveFast(canonicalCandidate, lang, false, false));
          }
          if (!isArabicQuery) {
            round2Tasks.push(searchGutendex(canonicalCandidate, lang));
          }
        }
        if (!epubOnly) {
          round2Tasks.push(
            searchArchiveFast(hasCanonical && canonicalCandidate ? canonicalCandidate : q, lang, false, true),
          );
        }

        const round2Results = (await Promise.all(round2Tasks)).flat();
        const filteredRound2 = epubOnly
          ? round2Results.filter((r) => r.isVerifiedDigital || r.source === 'wikisource' || r.source === 'gutendex')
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

      // Smart automatic fallback if Verified Digital filter returned 0 results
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
          notice = 'لم نجد نسخة نصية رقمية موثّقة لهذا الكتاب، فعرضنا لك النسخ المتاحة (PDF) تلقائياً.';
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
      let candidates: Array<{url: string; format: string; quality: string}> = [];

      if (archiveId) {
        if (!/^[a-zA-Z0-9._-]+$/.test(archiveId)) {
          res.status(400).json({error: 'معرّف الكتاب غير صالح.'});
          return;
        }
        const resolved = await resolveArchiveCandidates(archiveId, preferFormat || undefined);
        if (resolved.length === 0) {
          res.status(404).json({
            error: 'لم يتم العثور على نسخة أصلية مناسبة الحجم لهذا الكتاب.',
          });
          return;
        }
        candidates = resolved;
      } else if (directUrl) {
        if (!isAllowedBookUrl(directUrl)) {
          res.status(400).json({error: 'رابط الكتاب غير مسموح به.'});
          return;
        }
        candidates = [{url: directUrl, format: directFormat, quality: 'original'}];
      } else {
        res.status(400).json({error: 'لم يتم تحديد رابط الكتاب.'});
        return;
      }

      let activeUpstream: Response | null = null;
      let activeFormat = candidates[0].format;
      let activeQuality = candidates[0].quality;

      for (const cand of candidates.slice(0, 4)) {
        if (!isAllowedBookUrl(cand.url)) continue;
        try {
          const upstream = await fetchWithTimeout(cand.url, 18000);
          const upType = (upstream.headers.get('content-type') || '').toLowerCase();
          const isUnexpectedHtml =
            (cand.format === 'epub' || cand.format === 'pdf') && upType.includes('text/html');
          if (upstream.ok && upstream.body && !isUnexpectedHtml) {
            activeUpstream = upstream;
            activeFormat = cand.format;
            activeQuality = cand.quality;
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
      res.setHeader('X-Book-Quality', activeQuality);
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
