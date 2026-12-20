/**
 * Renders a Blob (IDB-stored photo / thumb / preview) via an object URL.
 * Object URLs are cached per Blob for the page lifetime and not revoked on unmount:
 * in Chromium, print/PDF or re-layout can re-request a previously mounted blob URL,
 * and revoking it early surfaces net::ERR_FILE_NOT_FOUND console noise.
 * (Thumbs are tens of KB; full originals are only mounted in the lightbox/photo book.)
 */
const urlCache = new WeakMap<Blob, string>();

function getBlobUrl(b: Blob): string {
  let u = urlCache.get(b);
  if (!u) {
    u = URL.createObjectURL(b);
    urlCache.set(b, u);
  }
  return u;
}

export function BlobImage({
  source,
  alt,
  className,
  onClick,
  style,
  fallback = '✈️',
  eager = false,
}: {
  source: Blob | null | undefined;
  alt?: string;
  className?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
  fallback?: string;
  eager?: boolean;
}) {
  const usable = !!source && source.size > 0;
  if (!usable || !source) {
    return (
      <div className={`ph ${className || ''}`} style={style} aria-label={alt || 'placeholder'}>
        <span>{fallback}</span>
      </div>
    );
  }
  return (
    <img
      src={getBlobUrl(source)}
      alt={alt || ''}
      className={className}
      onClick={onClick}
      style={style}
      loading={eager ? 'eager' : 'lazy'}
      draggable={false}
    />
  );
}
