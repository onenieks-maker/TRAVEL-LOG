import type { ReactNode } from 'react';
import type { Photo } from '../types';
import { BlobImage } from './BlobImage';

/**
 * Shared photo grid tile.
 * - normal mode: tap opens the lightbox; an optional 🗑️ button sits on the card
 * - select mode: tap toggles a check mark for multi-select deletion
 */
export default function PhotoTile({
  photo,
  onOpen,
  onDelete,
  selectMode = false,
  selected = false,
  onToggleSelect,
  badge,
  caption,
  testId,
  deleteTestId = 'photo-delete-btn',
}: {
  photo: Photo;
  onOpen?: () => void;
  onDelete?: () => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  badge?: ReactNode;
  caption?: ReactNode;
  testId?: string;
  deleteTestId?: string;
}) {
  const activate = () => {
    if (selectMode) onToggleSelect?.();
    else onOpen?.();
  };
  return (
    <div
      className={`photo-tile${selectMode ? ' select-mode' : ''}${selected ? ' selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selectMode ? selected : undefined}
      data-testid={testId}
      data-photo-id={photo.id}
      onClick={activate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
    >
      <BlobImage source={photo.thumb} alt={photo.caption || photo.name} fallback="🖼️" />
      {badge}
      {caption}
      {selectMode ? (
        <span className={`pt-check${selected ? ' on' : ''}`} aria-hidden="true">
          {selected ? '✓' : ''}
        </span>
      ) : onDelete ? (
        <button
          type="button"
          className="pt-del"
          aria-label="사진 삭제"
          title="삭제"
          data-testid={deleteTestId}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          🗑️
        </button>
      ) : null}
    </div>
  );
}
