import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import TripCard from '../components/TripCard';
import TripFormModal from '../components/TripFormModal';
import PhotoLightbox from '../components/PhotoLightbox';
import PhotoTile from '../components/PhotoTile';
import PhotoDeleteDialog from '../components/PhotoDeleteDialog';
import { EmptyState } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtDuration, fmtRange, fmtDot } from '../lib/format';
import { flagEmoji } from '../lib/geo';

export default function AlbumsPage() {
  const { trips, photos } = useArchive();
  const [filter, setFilter] = useState<'all' | 'past' | 'upcoming'>('all');
  const [showForm, setShowForm] = useState(false);
  const [lbIndex, setLbIndex] = useState<number | null>(null);
  const [showAllUnassigned, setShowAllUnassigned] = useState(false);
  const [selMode, setSelMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);

  const sorted = useMemo(
    () => [...trips].sort((a, b) => (a.startDate < b.startDate ? 1 : -1)),
    [trips],
  );
  const shown = sorted.filter((t) => (filter === 'all' ? true : t.status === filter));
  const pastTripCount = trips.filter((t) => t.status === 'past').length;
  const upcomingCount = trips.filter((t) => t.status === 'upcoming').length;

  const unassigned = useMemo(() => photos.filter((p) => !p.tripId).sort((a, b) => (b.takenAt || 0) - (a.takenAt || 0)), [photos]);
  const unassignedShown = showAllUnassigned ? unassigned : unassigned.slice(0, 18);
  const allSelected = unassigned.length > 0 && unassigned.every((p) => selectedIds.has(p.id));

  useEffect(() => {
    setSelectedIds((prev) => {
      if (!prev.size) return prev;
      const alive = new Set(unassigned.map((p) => p.id));
      const next = new Set([...prev].filter((pid) => alive.has(pid)));
      return next.size === prev.size ? prev : next;
    });
  }, [unassigned]);

  const toggleSelect = (pid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };
  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(unassigned.map((p) => p.id)));
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">TRIP ALBUM</div>
          <h1 className="display">
            여행 앨범 <em>collection</em>
          </h1>
          <p className="page-sub">여행별로 사진과 기록을 모아 둔 앨범입니다. 카드를 누르면 갤러리·지도·일정·경비·스토리를 한 번에 볼 수 있어요.</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-coral" onClick={() => setShowForm(true)} data-testid="new-trip-btn">
            <Icon name="plus" /> 새 여행 앨범
          </button>
        </div>
      </div>

      <div className="chip-row mb-16">
        <button className={`chip-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          전체 {trips.length}
        </button>
        <button className={`chip-btn ${filter === 'past' ? 'active' : ''}`} onClick={() => setFilter('past')}>
          🧳 다녀온 여행 {pastTripCount}
        </button>
        <button className={`chip-btn ${filter === 'upcoming' ? 'active' : ''}`} onClick={() => setFilter('upcoming')}>
          ✈️ 다가올 여행 {upcomingCount}
        </button>
      </div>

      {shown.length === 0 ? (
        trips.length === 0 ? (
          <EmptyState
            emoji="📔"
            title="첫 여행 앨범을 만들어 보세요"
            sub="휴대폰 사진을 가져와 자동으로 여행을 찾아내거나, 직접 여행 앨범을 만들 수 있습니다."
            action={
              <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                <Link to="/import" className="btn btn-primary">
                  <Icon name="upload" /> 사진 가져오기
                </Link>
                <Link to="/discovery" className="btn btn-white">
                  <Icon name="compass" /> AUTO DISCOVERY
                </Link>
                <button className="btn btn-coral" onClick={() => setShowForm(true)}>
                  <Icon name="plus" /> 직접 만들기
                </button>
              </div>
            }
          />
        ) : (
          <EmptyState emoji="🗂️" title="해당하는 여행이 없습니다" sub="필터를 바꾸거나 새 여행 앨범을 만들어 보세요." />
        )
      ) : (
        <div className="trip-grid" data-testid="trip-grid">
          {shown.map((t) => (
            <TripCard key={t.id} trip={t} photos={photos} />
          ))}
        </div>
      )}

      {unassigned.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">
              📥 미분류 사진 <span className="muted" style={{ fontSize: 14, fontFamily: 'var(--sans)', fontWeight: 700 }}>{unassigned.length.toLocaleString()}장</span>
            </h2>
            <div className="gt-actions">
              {selMode ? (
                <>
                  <span className="chip chip-sky">선택 {selectedIds.size} / {unassigned.length}</span>
                  <button className="btn btn-white btn-sm" onClick={toggleSelectAll} type="button" data-testid="unassigned-select-all">
                    {allSelected ? '전체 해제' : '전체 선택'}
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => setDeleteIds([...selectedIds])}
                    disabled={!selectedIds.size}
                    type="button"
                    data-testid="unassigned-bulk-delete"
                  >
                    🗑️ 선택한 {selectedIds.size}장 삭제
                  </button>
                  <button
                    className="btn btn-white btn-sm"
                    onClick={() => {
                      setSelMode(false);
                      setSelectedIds(new Set());
                    }}
                    type="button"
                    data-testid="unassigned-select-cancel"
                  >
                    완료
                  </button>
                </>
              ) : (
                <>
                  <span className="muted small">사진을 누르면 여행 배정·날짜·위치를 편집할 수 있어요</span>
                  <button className="btn btn-white btn-sm" onClick={() => setSelMode(true)} type="button" data-testid="unassigned-select-mode-btn">
                    ☑️ 선택 삭제
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="photo-grid" data-testid="unassigned-grid">
            {unassignedShown.map((p) => {
              const idx = unassigned.findIndex((x) => x.id === p.id);
              return (
                <PhotoTile
                  key={p.id}
                  photo={p}
                  testId="unassigned-photo-tile"
                  selectMode={selMode}
                  selected={selectedIds.has(p.id)}
                  onToggleSelect={() => toggleSelect(p.id)}
                  onOpen={() => setLbIndex(idx)}
                  onDelete={() => setDeleteIds([p.id])}
                  badge={<span className="pt-badge">{p.takenDate ? fmtDot(p.takenDate).slice(5) : '날짜 없음'}</span>}
                  caption={p.city || p.countryName ? <span className="pt-caption">{p.city || p.countryName}</span> : undefined}
                />
              );
            })}
          </div>
          {unassigned.length > 18 && (
            <div className="load-more">
              <button className="btn btn-white btn-sm" onClick={() => setShowAllUnassigned((v) => !v)}>
                {showAllUnassigned ? '접기' : `${unassigned.length.toLocaleString()}장 모두 보기`}
              </button>
            </div>
          )}
        </>
      )}

      <div className="notice notice-info mt-24">
        <Icon name="info" />
        <div>
          사진이 특정 여행에 속하지 않아도 여기에 모입니다. 사진을 눌러 여행을 지정하거나,{' '}
          <Link to="/discovery" className="link-btn">
            AUTO DISCOVERY
          </Link>
          에서 사진 묶음을 여행 앨범으로 승인할 수 있어요.
          {trips.length > 0 && (
            <span className="muted">
              {' '}
              · 기간 예: {fmtRange(trips[0].startDate, trips[0].endDate)} ({fmtDuration(trips[0].startDate, trips[0].endDate)}, {trips[0].countryCode ? flagEmoji(trips[0].countryCode) : ''} {trips[0].countryName})
            </span>
          )}
        </div>
      </div>

      {showForm && <TripFormModal photos={photos} onClose={() => setShowForm(false)} />}
      {lbIndex !== null && lbIndex < unassigned.length && (
        <PhotoLightbox photos={unassigned} index={lbIndex} onChangeIndex={setLbIndex} trips={trips} onClose={() => setLbIndex(null)} />
      )}
      {deleteIds && deleteIds.length > 0 && (
        <PhotoDeleteDialog
          photoIds={deleteIds}
          tripId={null}
          onClose={() => setDeleteIds(null)}
          onDone={() => {
            if (selMode) {
              setSelMode(false);
              setSelectedIds(new Set());
            } else {
              setSelectedIds((prev) => {
                const next = new Set(prev);
                deleteIds.forEach((pid) => next.delete(pid));
                return next;
              });
            }
            setDeleteIds(null);
          }}
        />
      )}
    </div>
  );
}
