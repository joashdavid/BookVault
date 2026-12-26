import { cn, coverGradient } from '@/lib/utils';

interface BookCoverProps {
  seed: string;
  title: string;
  author?: string | null;
  /** Signed storage URL of a real cover, when one exists. */
  src?: string | null;
  className?: string;
}

/**
 * A book cover. Uses the uploaded cover when available; otherwise renders a
 * deterministic gradient with typographic treatment (no external images).
 */
export function BookCover({ seed, title, author, src, className }: BookCoverProps) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt={`Cover of ${title}`}
        loading="lazy"
        className={cn(
          'aspect-[2/3] w-full rounded-md object-cover shadow-book',
          className
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        'relative flex aspect-[2/3] w-full flex-col justify-between overflow-hidden rounded-md p-3 text-white shadow-book',
        className
      )}
      style={{ background: coverGradient(seed) }}
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          background:
            'radial-gradient(120% 90% at 20% 10%, rgba(255,255,255,0.5) 0%, transparent 55%), radial-gradient(90% 70% at 90% 100%, rgba(0,0,0,0.35) 0%, transparent 60%)',
        }}
      />
      <div className="relative z-10 text-[8px] font-semibold uppercase tracking-[0.2em] opacity-75">
        BookVault
      </div>
      <div className="relative z-10">
        <p className="font-serif text-sm font-semibold leading-snug line-clamp-4 drop-shadow-sm">
          {title}
        </p>
        {author ? (
          <p className="mt-1 text-[10px] uppercase tracking-wide opacity-80 line-clamp-1">
            {author}
          </p>
        ) : null}
      </div>
    </div>
  );
}
