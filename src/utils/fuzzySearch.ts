/**
 * Shared Arabic + English text normalization, orthographic variant expansion,
 * typo-tolerant Levenshtein matching, and search relevance scoring.
 */

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export const ARABIC_STOPWORDS = new Set([
  'في',
  'فى',
  'من',
  'على',
  'علي',
  'الي',
  'إلى',
  'الى',
  'عن',
  'او',
  'أو',
  'و',
  'ان',
  'أن',
  'إن',
  'مع',
  'هذا',
  'هذه',
  'ذلك',
  'تلك',
  'كتاب',
  'رواية',
  'روايه',
  'قصة',
  'قصه',
  'the',
  'of',
  'and',
  'in',
  'to',
  'a',
  'an',
]);

/**
 * Normalizes Arabic & Latin text for comparison:
 * - removes tashkeel/diacritics & tatweel
 * - unifies أ/إ/آ/ٱ -> ا, ى -> ي, ة -> ه, ؤ -> و, ئ -> ي
 * - strips punctuation & collapses whitespace
 */
export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeNormalized(input: string): string[] {
  const norm = normalizeSearchText(input);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length > 0);
}

/**
 * Strips leading Arabic definite article "ال" when word is long enough.
 */
export function stripArabicAl(word: string): string {
  if (word.length >= 5 && word.startsWith('ال')) {
    return word.slice(2);
  }
  return word;
}

/**
 * Generates common Arabic orthographic spelling variants for a single word
 * so Lucene / Archive.org queries match regardless of hamza (أ/إ/ا), ya/alef maksura (ي/ى),
 * or ta marbuta (ة/ه).
 */
export function expandArabicWordVariants(rawWord: string): string[] {
  const cleaned = rawWord
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .trim();
  if (!cleaned) return [];

  const isArabic = /[\u0600-\u06FF]/.test(cleaned);
  if (!isArabic) return [cleaned];

  const variants = new Set<string>([cleaned]);
  const norm = normalizeSearchText(cleaned);
  if (norm) variants.add(norm);

  // Common Alef-initial hamza forms (e.g. انثي -> أنثى / إنثى)
  const addAlefEndings = (w: string) => {
    variants.add(w);
    if (w.endsWith('ي')) variants.add(w.slice(0, -1) + 'ى');
    if (w.endsWith('ى')) variants.add(w.slice(0, -1) + 'ي');
    if (w.endsWith('ه')) variants.add(w.slice(0, -1) + 'ة');
    if (w.endsWith('ة')) variants.add(w.slice(0, -1) + 'ه');
    if (w.endsWith('ا') && w.length >= 4) {
      variants.add(w.slice(0, -1) + 'ى');
      variants.add(w.slice(0, -1) + 'ة');
    }
  };

  addAlefEndings(cleaned);
  if (norm) addAlefEndings(norm);

  // Expand initial alef variants: ا <-> أ <-> إ <-> آ
  const baseForStart = norm || cleaned;
  if (baseForStart.startsWith('ا') && baseForStart.length >= 3) {
    const rest = baseForStart.slice(1);
    for (const prefix of ['ا', 'أ', 'إ', 'آ']) {
      addAlefEndings(prefix + rest);
    }
  }

  // Expand "ال" + alef (e.g. الانسان -> الإنسان)
  if (baseForStart.startsWith('الا') && baseForStart.length >= 5) {
    const rest = baseForStart.slice(3);
    for (const mid of ['ا', 'أ', 'إ', 'آ']) {
      addAlefEndings('ال' + mid + rest);
    }
  }

  return Array.from(variants).slice(0, 10);
}

/**
 * Fast bounded Levenshtein edit distance for short/medium words.
 */
export function levenshteinDistance(a: string, b: string, maxDist = 3): number {
  if (a === b) return 0;
  const alen = a.length;
  const blen = b.length;
  if (Math.abs(alen - blen) > maxDist) return maxDist + 1;
  if (alen === 0) return blen;
  if (blen === 0) return alen;

  let prev = new Array<number>(blen + 1);
  let curr = new Array<number>(blen + 1);
  for (let j = 0; j <= blen; j++) prev[j] = j;

  for (let i = 1; i <= alen; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= blen; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[blen];
}

/**
 * Computes a fuzzy match score (0..100) between a user query and a candidate string (title + author).
 * Handles:
 * - exact normalized phrase match
 * - incomplete / prefix words ("كليل" matches "كليلة", "dost" matches "Dostoevsky")
 * - typos / misspellings ("انثي" matches "أنثى", "sherlok" matches "Sherlock", "عبريه" matches "عبرية")
 * - out-of-order words & missing Arabic "ال"
 */
export function computeFuzzyRelevance(query: string, candidateText: string): number {
  const normQuery = normalizeSearchText(query);
  const normCand = normalizeSearchText(candidateText);
  if (!normQuery || !normCand) return 0;

  // Exact normalized substring match is the strongest signal
  if (normCand === normQuery) return 100;
  if (normCand.includes(normQuery)) return 92;

  const queryTokens = normQuery.split(' ').filter(Boolean);
  const candTokens = normCand.split(' ').filter(Boolean);
  if (queryTokens.length === 0 || candTokens.length === 0) return 0;

  // Prioritize meaningful (non-stopword) tokens while still rewarding stopwords lightly
  let weightedScore = 0;
  let totalWeight = 0;
  let matchedMeaningful = 0;
  let totalMeaningful = 0;

  for (const rawQt of queryTokens) {
    const isStop = ARABIC_STOPWORDS.has(rawQt) && queryTokens.length > 1;
    const weight = isStop ? 0.35 : 1.0;
    totalWeight += weight;
    if (!isStop) totalMeaningful += 1;

    const qtStem = stripArabicAl(rawQt);
    let bestTokenScore = 0;

    for (const rawCt of candTokens) {
      const ctStem = stripArabicAl(rawCt);

      // Exact token match
      if (rawCt === rawQt || ctStem === qtStem) {
        bestTokenScore = 1.0;
        break;
      }

      // Prefix / incomplete word match (e.g. "عبري" -> "عبرية", "sherlo" -> "sherlock")
      if (
        (rawQt.length >= 2 && (rawCt.startsWith(rawQt) || ctStem.startsWith(qtStem))) ||
        (rawCt.length >= 3 && rawQt.startsWith(rawCt))
      ) {
        bestTokenScore = Math.max(bestTokenScore, 0.88);
        continue;
      }

      // Substring inside a compound word
      if (rawQt.length >= 3 && rawCt.includes(rawQt)) {
        bestTokenScore = Math.max(bestTokenScore, 0.78);
        continue;
      }

      // Typo-tolerant edit distance
      if (rawQt.length >= 3 && rawCt.length >= 3) {
        const maxEdits = rawQt.length >= 6 ? 2 : 1;
        const dist = Math.min(
          levenshteinDistance(rawQt, rawCt, maxEdits),
          levenshteinDistance(qtStem, ctStem, maxEdits),
        );
        if (dist <= maxEdits) {
          const sim = dist === 1 ? 0.82 : 0.66;
          bestTokenScore = Math.max(bestTokenScore, sim);
        }
      }
    }

    if (!isStop && bestTokenScore >= 0.65) {
      matchedMeaningful += 1;
    }
    weightedScore += bestTokenScore * weight;
  }

  const ratio = totalWeight > 0 ? weightedScore / totalWeight : 0;
  // Extra boost if ALL meaningful query words matched
  const allMatchedBonus =
    totalMeaningful > 0 && matchedMeaningful === totalMeaningful ? 10 : 0;

  return Math.min(98, Math.round(ratio * 85 + allMatchedBonus));
}

export function matchesLibrarySearch(query: string, title: string, author: string, shelf = ''): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const combined = `${title} ${author} ${shelf}`;
  return computeFuzzyRelevance(trimmed, combined) >= 48;
}
