import {useState} from 'react';
import type {BookLanguage} from '../types/book';

interface BookCoverArtProps {
  title: string;
  author: string;
  coverUrl?: string;
  accent?: string;
  language?: BookLanguage;
  showTitleOverlay?: boolean;
  hasBookmark?: boolean;
  progressPercent?: number;
  className?: string;
}

export function BookCoverArt({
  title,
  author,
  coverUrl,
  accent = '#3B281B',
  language = 'ar',
  showTitleOverlay = true,
  hasBookmark = false,
  progressPercent,
  className = '',
}: BookCoverArtProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(coverUrl && !imgFailed);
  const isArabic = language === 'ar';

  return (
    <div
      className={`relative aspect-[3/4] overflow-hidden select-none ${
        isArabic
          ? 'book-cover-3d-rtl rounded-l-[5px] rounded-r-[2px]'
          : 'book-cover-3d rounded-r-[5px] rounded-l-[2px]'
      } ${className}`}
      style={{backgroundColor: accent}}
    >
      {/* Clothbound cover artwork or embossed classical linen fallback */}
      {showImage ? (
        <img
          src={coverUrl}
          alt={title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div
          className="relative flex h-full w-full flex-col justify-between p-3.5 text-[#F6EFE2]"
          style={{
            background: `linear-gradient(155deg, ${accent} 0%, #1B130F 100%)`,
          }}
        >
          {/* Classical embossed archival double border */}
          <div className="pointer-events-none absolute inset-2 border border-[#E7CCA0]/35 rounded-[2px]" />
          <div className="pointer-events-none absolute inset-[11px] border border-[#E7CCA0]/15 rounded-[1px]" />

          {/* Subtle archival warm paper light from top corner */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/25" />

          <div className="relative z-10 mt-2.5 text-center px-1">
            <p
              dir={isArabic ? 'rtl' : 'ltr'}
              className={`${
                isArabic
                  ? 'font-arabic-book text-sm sm:text-[15px] leading-snug'
                  : 'font-english-book text-xs sm:text-[13px] leading-snug'
              } font-bold text-[#FAF3E6] line-clamp-4 drop-shadow-xs`}
            >
              {title}
            </p>
          </div>

          <div className="relative z-10 mb-1.5 text-center px-1">
            <div className="mx-auto mb-2 flex items-center justify-center gap-1.5">
              <span className="h-px w-4 bg-[#E7CCA0]/45" />
              <span className="h-1 w-1 rotate-45 bg-[#E7CCA0]/70" />
              <span className="h-px w-4 bg-[#E7CCA0]/45" />
            </div>
            <p
              dir={isArabic ? 'rtl' : 'ltr'}
              className="text-[10px] tracking-wide text-[#E9DAC0]/90 line-clamp-1"
            >
              {author}
            </p>
          </div>
        </div>
      )}

      {/* Subtle title plate scrim on image covers so starter & online books remain legible */}
      {showImage && showTitleOverlay && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pb-2.5 pt-8 text-center">
          <p
            dir={isArabic ? 'rtl' : 'ltr'}
            className={`${
              isArabic ? 'font-arabic-book text-xs' : 'font-english-book text-[11px]'
            } font-bold leading-tight text-[#FAF3E8] drop-shadow-sm line-clamp-2`}
          >
            {title}
          </p>
        </div>
      )}

      {/* Subtle top hardcover lighting sheen */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-white/14 to-transparent" />

      {/* Physical spine binding crease + indented hinge groove */}
      <div
        className={`pointer-events-none absolute inset-y-0 w-3.5 ${
          isArabic
            ? 'right-0 bg-gradient-to-l from-black/38 via-white/12 to-transparent'
            : 'left-0 bg-gradient-to-r from-black/38 via-white/12 to-transparent'
        }`}
      />
      <div
        className={`pointer-events-none absolute inset-y-0 w-px bg-black/25 ${
          isArabic ? 'right-2.5' : 'left-2.5'
        }`}
      />

      {/* Crimson silk ribbon peek if book has bookmarks */}
      {hasBookmark && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-2.5 h-5 w-2.5 bg-[#8E2929] shadow-sm"
          style={{clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 76%, 0 100%)'}}
        />
      )}

      {/* Subtle reading progress hair-line at bottom edge of cover */}
      {typeof progressPercent === 'number' && progressPercent > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-black/40">
          <div
            className="h-full bg-[#D99B52] transition-all duration-300"
            style={{width: `${Math.min(100, Math.max(4, progressPercent))}%`}}
          />
        </div>
      )}
    </div>
  );
}
