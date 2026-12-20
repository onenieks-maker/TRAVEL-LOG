import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDiscoveries, usePhotos } from '../db/hooks';
import { db, uid } from '../db/db';
import type { Discovery, Photo, Trip } from '../types';
import { candidateToDiscovery, runDiscovery, type DiscoveryStats } from '../lib/discovery';
import { BlobImage } from '../components/BlobImage';
import { Icon } from '../components/Icon';
import { ConfirmDialog, EmptyState, Modal, useToast } from '../components/ui';
import { flagEmoji } from '../lib/geo';
import { fmtDot, fmtDuration, fmtRange, fmtLongKo } from '../lib/format';
import { Link } from 'react-router-dom';

const CONFIDENCE: Record<string, { label: string; cls: string }> = {
  high: { label: '높은 신뢰도', cls: 'chip-emerald' },
  medium: { label: '보통 신뢰도', cls: 'chip-sky' },
  low: { label: '낮은 신뢰도 · 확인 필요', cls: 'chip-amber' },
};

export default function DiscoveryPage() {
  const photos = usePhotos();
  const discoveries = useDiscoveries();
  const navigate = useNavigate();
  const toast = useToast();

  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState<DiscoveryStats | null>(null);
  const [ran, setRan] = useState(false);
  const [approvedBanner, setApprovedBanner] = useState<{ title: string; tripId: string } | null>(null);
  const [dismissId, setDismissId] = useState<string | null>(null);
  const [approveId, setApproveId] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ original: Discovery; title: string; countryName: string; cities: string; startDate: string; endDate: string; selected: Set<string> } | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const photoMap = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const pending = useMemo(() => discoveries.filter((d) => d.status === 'pending').sort((a, b) => (a.startDate < b.startDate ? 1 : -1)), [discoveries]);
  const history = useMemo(() => discoveries.filter((d) => d.status !== 'pending').sort((a, b) => b.createdAt - a.createdAt), [discoveries]);

  const runAnalysis = async () => {
    setRunning(true);
    setApprovedBanner(null);
    try {
      const [allPhotos, allDisc] = await Promise.all([db.photos.toArray(), db.discoveries.toArray()]);
      await new Promise((r) => setTimeout(r, 60));
      const res = runDiscovery(allPhotos, allDisc);
      await db.transaction('rw', db.discoveries, async () => {
        await db.discoveries.where('status').equals('pending').delete();
        for (const c of res.candidates) await db.discoveries.put(candidateToDiscovery(c));
      });
      setStats(res.stats);
      setRan(true);
      toast(res.candidates.length ? `여행 후보 ${res.candidates.length}개를 찾았습니다` : '새로운 여행 후보가 없습니다', res.candidates.length ? 'success' : 'info');
    } catch (e) {
      toast('분석 중 오류: ' + (e as Error).message, 'error');
    } finally {
      setRunning(false);
    }
  };

  const approveCandidate = async (d: Discovery, overrides?: { title?: string; countryName?: string; cities?: string[]; startDate?: string; endDate?: string; photoIds?: string[] }) => {
    const title = (overrides?.title ?? d.title).trim() || '이름 없는 여행';
    const countryName = (overrides?.countryName ?? d.countryName ?? '').trim() || '미지정';
    const cities = overrides?.cities ?? d.cities;
    const startDate = overrides?.startDate ?? d.startDate;
    const endDate = overrides?.endDate ?? d.endDate;
    const photoIds = overrides?.photoIds ?? d.photoIds;
    if (!photoIds.length) {
      toast('앨범에 포함할 사진이 없습니다', 'error');
      return;
    }
    const tripId = uid();
    const now = Date.now();
    const coverId = photoIds[0];
    const trip: Trip = {
      id: tripId,
      title,
      countryCode: d.countryCode,
      countryName,
      cities,
      startDate,
      endDate,
      coverPhotoId: coverId,
      summary: '',
      status: 'past',
      source: 'discovery',
      tags: [],
      companions: '',
      lodgingNote: '',
      flightNote: '',
      budget: null,
      lat: d.centroidLat,
      lng: d.centroidLng,
      checklist: [],
      createdAt: now,
      updatedAt: now,
    };
    await db.transaction('rw', [db.trips, db.photos, db.discoveries, db.places], async () => {
      await db.trips.put(trip);
      // assign photos in chunks (handles 1,000-photo candidates efficiently)
      for (let i = 0; i < photoIds.length; i += 200) {
        const slice = photoIds.slice(i, i + 200);
        await db.photos.where('id').anyOf(slice).modify({ tripId, isCover: false });
      }
      await db.photos.update(coverId, { tripId, isCover: true });
      await db.discoveries.update(d.id, { status: 'approved', tripId, title, countryName, cities, startDate, endDate, photoIds });
      if (d.centroidLat !== null && d.centroidLng !== null) {
        await db.places.put({
          id: uid(),
          tripId,
          name: cities[0] || countryName || title,
          lat: d.centroidLat,
          lng: d.centroidLng,
          city: cities[0] || '',
          note: 'AUTO DISCOVERY가 사진 GPS로 추정한 위치',
          createdAt: now,
        });
      }
    });
    setApprovedBanner({ title, tripId });
    toast(`‘${title}’ 앨범을 만들었습니다`, 'success');
  };

  const dismissCandidate = async (id: string) => {
    await db.discoveries.update(id, { status: 'dismissed' });
    setDismissId(null);
    toast('후보를 취소했습니다. 사진은 그대로 남아 있습니다', 'success');
  };

  const openEdit = (d: Discovery) => {
    setEdit({
      original: d,
      title: d.title,
      countryName: d.countryName === '미지정' ? '' : d.countryName,
      cities: d.cities.join(', '),
      startDate: d.startDate,
      endDate: d.endDate,
      selected: new Set(d.photoIds),
    });
  };

  const saveEdit = async (approveAfter: boolean) => {
    if (!edit) return;
    const title = edit.title.trim();
    if (!title) {
      toast('제목을 입력해 주세요', 'error');
      return;
    }
    if (!edit.startDate || !edit.endDate || edit.endDate < edit.startDate) {
      toast('기간을 올바르게 입력해 주세요', 'error');
      return;
    }
    const photoIds = edit.original.photoIds.filter((id) => edit.selected.has(id));
    if (!photoIds.length) {
      toast('최소 1장의 사진을 포함해 주세요', 'error');
      return;
    }
    const cities = edit.cities
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const countryName = edit.countryName.trim() || '미지정';
    setEdit(null);
    if (approveAfter) {
      await approveCandidate(edit.original, { title, countryName, cities, startDate: edit.startDate, endDate: edit.endDate, photoIds });
    } else {
      await db.discoveries.update(edit.original.id, { title, countryName, cities, startDate: edit.startDate, endDate: edit.endDate, photoIds });
      toast('후보를 수정했습니다', 'success');
    }
  };

  const dismissTarget = discoveries.find((d) => d.id === dismissId) || null;
  const approveTarget = discoveries.find((d) => d.id === approveId) || null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow amber">AUTO DISCOVERY</div>
          <h1 className="display">
            과거 여행 자동 복원 <em>rediscover</em>
          </h1>
          <p className="page-sub">
            사진의 촬영 날짜 간격과 GPS 위치를 분석해 과거 여행 후보를 찾습니다. 자동 분류는 추천일 뿐이며, <b>사용자가 확인·수정·승인한 경우에만</b> 앨범이 만들어집니다.
          </p>
        </div>
        <div className="head-actions">
          <button className="btn btn-coral btn-lg" onClick={runAnalysis} disabled={running} data-testid="run-discovery">
            <Icon name={running ? 'refresh' : 'sparkles'} /> {running ? '분석 중…' : '사진 분석하기'}
          </button>
        </div>
      </div>

      {approvedBanner && (
        <div className="notice notice-success mb-16" data-testid="approved-banner">
          <Icon name="check" />
          <div className="row-between" style={{ flex: 1 }}>
            <span>
              ‘{approvedBanner.title}’ 여행 앨범이 만들어졌습니다. 지도와 타임라인에도 자동으로 연결됩니다.
            </span>
            <button className="btn btn-primary btn-sm" onClick={() => navigate(`/trips/${approvedBanner.tripId}`)}>
              앨범 보기 <Icon name="arrowRight" />
            </button>
          </div>
        </div>
      )}

      <div className="grid-4 mb-16">
        <div className="card card-pad-sm">
          <div className="eyebrow">RULE 1</div>
          <div className="small mt-8" style={{ fontWeight: 700 }}>날짜 간격 분석</div>
          <div className="small muted">사진 날짜 사이에 2일 이상 공백이 있으면 여행 구간으로 나눕니다.</div>
        </div>
        <div className="card card-pad-sm">
          <div className="eyebrow coral">RULE 2</div>
          <div className="small mt-8" style={{ fontWeight: 700 }}>GPS 거리 클러스터링</div>
          <div className="small muted">가장 자주 찍힌 동네를 거주지로 추정하고 80km 이상 떨어진 날을 여행으로 봅니다.</div>
        </div>
        <div className="card card-pad-sm">
          <div className="eyebrow teal">RULE 3</div>
          <div className="small mt-8" style={{ fontWeight: 700 }}>일상 사진 제외</div>
          <div className="small muted">거주지 근처의 일상 사진은 여행 후보로 분류하지 않습니다.</div>
        </div>
        <div className="card card-pad-sm">
          <div className="eyebrow violet">RULE 4</div>
          <div className="small mt-8" style={{ fontWeight: 700 }}>오프라인 국가·도시 추정</div>
          <div className="small muted">좌표로 국가와 도시를 기기 안에서 추정합니다 (외부 API 없음).</div>
        </div>
      </div>

      {stats && (
        <div className="card card-pad-sm mb-16" data-testid="discovery-stats" style={{ background: 'linear-gradient(120deg,#FFF7ED,#E0F2FE)' }}>
          <div className="row wrap">
            <span className="chip chip-sky">분석한 사진 {stats.analyzed}장</span>
            <span className="chip chip-emerald">위치 정보 {stats.geo}장</span>
            {stats.homeCity || stats.homeCountry ? (
              <span className="chip chip-amber">🏠 거주지 추정: {stats.homeCity || stats.homeCountry}{stats.homeCity && stats.homeCountry ? ` · ${stats.homeCountry}` : ''}</span>
            ) : (
              <span className="chip">거주지 추정 불가 (GPS 사진 부족)</span>
            )}
            <span className="chip">일상 사진 {stats.homeAreaPhotos}장 제외</span>
            <span className="chip">여행 지역 사진 {stats.awayPhotos}장</span>
            {stats.undated > 0 && <span className="chip">날짜 없는 사진 {stats.undated}장 제외</span>}
            <span className="chip chip-coral">후보 {pending.length}개</span>
          </div>
        </div>
      )}

      {photos.length === 0 ? (
        <EmptyState
          emoji="📷"
          title="먼저 사진을 가져와 주세요"
          sub="PHOTO IMPORT에서 사진을 가져오면 촬영 날짜와 위치로 과거 여행을 찾아 드립니다."
          action={
            <Link to="/import" className="btn btn-primary">
              <Icon name="upload" /> 사진 가져오기
            </Link>
          }
        />
      ) : pending.length === 0 ? (
        <div className="empty">
          <div className="em-ico">🧭</div>
          <div className="em-title">{ran ? '새로운 여행 후보가 없습니다' : '아직 분석하지 않았습니다'}</div>
          <div className="em-sub">
            {ran
              ? '모든 사진이 이미 앨범에 속해 있거나, 일상 사진으로 판단되었거나, 이전에 취소한 후보입니다. 새 사진을 가져온 뒤 다시 분석해 보세요.'
              : '오른쪽 위 ‘사진 분석하기’ 버튼을 누르면 사진의 날짜와 위치를 분석해 과거 여행 후보를 찾습니다.'}
          </div>
          {!ran && (
            <button className="btn btn-coral" onClick={runAnalysis} disabled={running}>
              <Icon name="sparkles" /> 지금 분석하기
            </button>
          )}
        </div>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          {pending.map((d) => (
            <div className="discovery-card" key={d.id} data-testid="discovery-card">
              <div className="dc-collage">
                {d.photoIds.slice(0, 4).map((pid, i) => {
                  const p = photoMap.get(pid);
                  if (!p) return null;
                  const single = d.photoIds.length === 1;
                  return (
                    <div key={pid} className={single ? 'single' : ''} style={single ? { gridColumn: 'span 2', gridRow: 'span 2' } : undefined}>
                      <BlobImage source={p.thumb} alt={p.name} />
                    </div>
                  );
                })}
              </div>
              <div className="dc-body">
                <div className="row-between">
                  <div className="eyebrow">{fmtRange(d.startDate, d.endDate)} · {fmtDuration(d.startDate, d.endDate)}</div>
                  <span className={`chip ${CONFIDENCE[d.confidence].cls}`}>{CONFIDENCE[d.confidence].label}</span>
                </div>
                <div className="dc-title">
                  {d.countryCode ? flagEmoji(d.countryCode) : '📍'} {d.title}
                </div>
                <div className="dc-reasons">
                  {d.reasons.map((r, i) => (
                    <span className="chip" key={i}>
                      {r}
                    </span>
                  ))}
                </div>
                <div className="muted small">
                  {d.cities.length ? `${d.countryName} · ${d.cities.join(', ')}` : d.countryName || '위치 미상'}
                  {d.distanceFromHomeKm !== null ? ` · 거주지에서 약 ${Math.round(d.distanceFromHomeKm).toLocaleString('ko-KR')}km` : ''} · 사진 {d.photoIds.length}장
                </div>
                <div className="dc-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => setApproveId(d.id)} data-testid="discovery-approve">
                    <Icon name="check" /> 앨범 만들기
                  </button>
                  <button className="btn btn-white btn-sm" onClick={() => openEdit(d)} data-testid="discovery-edit">
                    <Icon name="edit" /> 수정 후 승인
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => setDismissId(d.id)} data-testid="discovery-dismiss">
                    <Icon name="close" /> 취소
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-24">
          <button className="btn btn-white btn-sm" onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? '숨기기' : `처리한 후보 보기 (${history.length})`}
          </button>
          {showHistory && (
            <div className="stack mt-16" style={{ gap: 8 }}>
              {history.map((d) => (
                <div className="row-between card card-pad-sm" key={d.id} style={{ padding: '12px 16px' }}>
                  <div>
                    <span className={`chip ${d.status === 'approved' ? 'chip-emerald' : 'chip-gray'}`} style={{ marginRight: 8 }}>
                      {d.status === 'approved' ? '승인됨' : '취소됨'}
                    </span>
                    <b>{d.title}</b>
                    <span className="muted small"> · {fmtRange(d.startDate, d.endDate)} · 사진 {d.photoIds.length}장</span>
                  </div>
                  {d.status === 'approved' && d.tripId && (
                    <button className="btn btn-soft btn-sm" onClick={() => navigate(`/trips/${d.tripId}`)}>
                      앨범 보기
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {approveTarget && (
        <ConfirmDialog
          title="이 후보로 여행 앨범을 만들까요?"
          confirmLabel="앨범 만들기"
          onCancel={() => setApproveId(null)}
          onConfirm={async () => {
            const d = approveTarget;
            setApproveId(null);
            await approveCandidate(d);
          }}
          testId="approve-dialog"
        >
          <div className="stack">
            <div>
              <b>{approveTarget.title}</b> · {fmtRange(approveTarget.startDate, approveTarget.endDate)} ({fmtDuration(approveTarget.startDate, approveTarget.endDate)})
            </div>
            <div className="small muted">
              사진 {approveTarget.photoIds.length}장이 이 앨범에 연결되고, MY WORLD 지도와 MY TIMELINE에 추가됩니다. 승인 전에 제목·기간·사진을 바꾸려면 ‘수정 후 승인’을 눌러 주세요.
            </div>
          </div>
        </ConfirmDialog>
      )}

      {dismissTarget && (
        <ConfirmDialog
          title="이 여행 후보를 취소할까요?"
          danger
          confirmLabel="후보 취소"
          onCancel={() => setDismissId(null)}
          onConfirm={() => dismissCandidate(dismissTarget.id)}
        >
          ‘{dismissTarget.title}’ 후보가 목록에서 사라집니다. <b>사진은 삭제되지 않고</b> 미분류로 남아 있으며, 같은 사진 묶음은 다시 추천되지 않습니다.
        </ConfirmDialog>
      )}

      {edit && (
        <Modal
          title="여행 후보 수정"
          subtitle="앨범이 되기 전에 제목·기간·국가·도시와 포함할 사진을 고를 수 있습니다"
          onClose={() => setEdit(null)}
          size="wide"
          testId="discovery-edit-modal"
          footer={
            <>
              <button className="btn btn-white" onClick={() => setEdit(null)}>
                취소
              </button>
              <button className="btn btn-white" onClick={() => saveEdit(false)} data-testid="edit-save">
                저장
              </button>
              <button className="btn btn-primary" onClick={() => saveEdit(true)} data-testid="edit-save-approve">
                저장하고 앨범 만들기
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="form-grid">
              <div className="field span-2">
                <label htmlFor="ed-title">여행 제목</label>
                <input id="ed-title" type="text" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="ed-country">국가</label>
                <input id="ed-country" type="text" value={edit.countryName} onChange={(e) => setEdit({ ...edit, countryName: e.target.value })} placeholder="예: 일본" />
              </div>
              <div className="field">
                <label htmlFor="ed-cities">도시 (쉼표)</label>
                <input id="ed-cities" type="text" value={edit.cities} onChange={(e) => setEdit({ ...edit, cities: e.target.value })} placeholder="예: 오사카, 교토" />
              </div>
              <div className="field">
                <label htmlFor="ed-start">시작일</label>
                <input id="ed-start" type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="ed-end">종료일</label>
                <input id="ed-end" type="date" value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} />
              </div>
            </div>
            <div>
              <div className="eyebrow">포함할 사진 ({edit.selected.size} / {edit.original.photoIds.length})</div>
              <div className="row wrap mt-8">
                <button className="btn btn-white btn-sm" onClick={() => setEdit({ ...edit, selected: new Set(edit.original.photoIds) })}>
                  전체 선택
                </button>
                <button className="btn btn-white btn-sm" onClick={() => setEdit({ ...edit, selected: new Set() })}>
                  전체 해제
                </button>
              </div>
              <div className="photo-grid mt-16" style={{ maxHeight: 320, overflowY: 'auto', paddingRight: 4 }}>
                {edit.original.photoIds.map((pid) => {
                  const p = photoMap.get(pid);
                  if (!p) return null;
                  const on = edit.selected.has(pid);
                  return (
                    <button
                      key={pid}
                      type="button"
                      className="photo-tile"
                      style={{ outline: on ? '3px solid var(--sky)' : 'none', opacity: on ? 1 : 0.45 }}
                      onClick={() => {
                        const next = new Set(edit.selected);
                        if (on) next.delete(pid);
                        else next.add(pid);
                        setEdit({ ...edit, selected: next });
                      }}
                    >
                      <BlobImage source={p.thumb} alt={p.name} />
                      <span className="pt-badge">{on ? '✓ 포함' : '제외'}</span>
                      <span className="pt-caption">{p.takenDate ? fmtDot(p.takenDate) : fmtLongKo(edit.startDate)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
