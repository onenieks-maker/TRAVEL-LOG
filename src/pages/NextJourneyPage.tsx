import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { db, uid } from '../db/db';
import type { ChecklistItem, Trip } from '../types';
import { flagEmoji } from '../lib/geo';
import { dday, ddayLabel, fmtDot, fmtDuration, fmtKRW, fmtLongKo, fmtRange } from '../lib/format';
import { BlobImage } from '../components/BlobImage';
import { coverPhotoOf } from '../components/TripCard';
import TripFormModal from '../components/TripFormModal';
import { ConfirmDialog, EmptyState, useToast } from '../components/ui';
import { Icon } from '../components/Icon';

const DEFAULT_CHECKLIST: string[] = [
  '여권 유효기간 6개월 이상 확인',
  '항공권 예약 확인 및 좌석 지정',
  '숙소 예약 확인 (체크인/아웃 시간)',
  '여행자보험 가입',
  'eSIM · 유심 준비',
  '환전 및 해외결제 카드 준비',
  '공항 가는 교통편 예약',
  '첫날 일정 · 식당 예약',
  '상비약 · 충전기 · 어댑터 챙기기',
];

export default function NextJourneyPage() {
  const { trips, photos, expenses, places } = useArchive();
  const navigate = useNavigate();
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editTrip, setEditTrip] = useState<Trip | null>(null);
  const [delTrip, setDelTrip] = useState<Trip | null>(null);
  const [completeTrip, setCompleteTrip] = useState<Trip | null>(null);
  const [newItemByTrip, setNewItemByTrip] = useState<Record<string, string>>({});
  const [budgetByTrip, setBudgetByTrip] = useState<Record<string, string>>({});

  const upcoming = useMemo(
    () => trips.filter((t) => t.status === 'upcoming').sort((a, b) => (a.startDate < b.startDate ? -1 : 1)),
    [trips],
  );

  const toggleItem = async (trip: Trip, itemId: string) => {
    const checklist = trip.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c));
    await db.trips.update(trip.id, { checklist });
  };

  const addItem = async (trip: Trip) => {
    const text = (newItemByTrip[trip.id] || '').trim();
    if (!text) return;
    const item: ChecklistItem = { id: uid(), text, done: false };
    await db.trips.update(trip.id, { checklist: [...trip.checklist, item] });
    setNewItemByTrip((m) => ({ ...m, [trip.id]: '' }));
  };

  const removeItem = async (trip: Trip, itemId: string) => {
    await db.trips.update(trip.id, { checklist: trip.checklist.filter((c) => c.id !== itemId) });
  };

  const loadDefaultChecklist = async (trip: Trip) => {
    const existing = new Set(trip.checklist.map((c) => c.text));
    const add = DEFAULT_CHECKLIST.filter((t) => !existing.has(t)).map((text) => ({ id: uid(), text, done: false }));
    await db.trips.update(trip.id, { checklist: [...trip.checklist, ...add] });
    toast(`기본 준비물 ${add.length}개를 추가했습니다`, 'success');
  };

  const saveBudget = async (trip: Trip) => {
    const raw = budgetByTrip[trip.id];
    if (raw === undefined) return;
    const val = raw.trim() === '' ? null : Math.max(0, Number(raw.replace(/[^0-9.]/g, '')) || 0);
    await db.trips.update(trip.id, { budget: val, updatedAt: Date.now() });
    toast('예산을 저장했습니다', 'success');
  };

  const markCompleted = async (trip: Trip) => {
    await db.trips.update(trip.id, { status: 'past', updatedAt: Date.now() });
    setCompleteTrip(null);
    toast('다녀온 여행 앨범으로 이동했습니다', 'success');
    navigate(`/trips/${trip.id}`);
  };

  const deleteUpcoming = async (trip: Trip) => {
    await db.transaction('rw', [db.trips, db.notes, db.itinerary, db.expenses, db.places], async () => {
      await db.notes.where('tripId').equals(trip.id).delete();
      await db.itinerary.where('tripId').equals(trip.id).delete();
      await db.expenses.where('tripId').equals(trip.id).delete();
      await db.places.where('tripId').equals(trip.id).delete();
      await db.trips.delete(trip.id);
    });
    setDelTrip(null);
    toast('다가올 여행 계획을 삭제했습니다', 'success');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow coral">NEXT JOURNEY</div>
          <h1 className="display">
            다음 여행 <em>planning</em>
          </h1>
          <p className="page-sub">다가올 여행을 미리 계획해 보세요. D-day 카운트다운, 예산 목표, 준비물 체크리스트를 한 곳에서 관리합니다.</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-coral" onClick={() => setShowForm(true)} data-testid="new-journey-btn">
            <Icon name="plus" /> 새 여행 계획
          </button>
        </div>
      </div>

      {upcoming.length === 0 ? (
        <EmptyState
          emoji="✈️"
          title="아직 계획 중인 다음 여행이 없어요"
          sub="다가올 여행을 등록하면 홈 화면에 D-day가 표시되고, 세계 지도에 ‘방문 예정 국가’로 나타납니다."
          action={
            <button className="btn btn-coral" onClick={() => setShowForm(true)}>
              <Icon name="plus" /> 첫 여행 계획 세우기
            </button>
          }
        />
      ) : (
        <div className="stack" style={{ gap: 22 }}>
          {upcoming.map((t) => {
            const dd = dday(t.startDate);
            const cover = coverPhotoOf(t, photos);
            const spent = expenses.filter((e) => e.tripId === t.id).length;
            const doneCount = t.checklist.filter((c) => c.done).length;
            return (
              <section className="card" key={t.id} data-testid="journey-card">
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <div className="row" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                    <div style={{ width: 100, height: 76, borderRadius: 16, overflow: 'hidden', flexShrink: 0, background: 'var(--grad-cream)' }}>
                      <BlobImage source={cover?.thumb} alt={t.title} fallback="✈️" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="eyebrow coral">
                        {fmtRange(t.startDate, t.endDate)} · {fmtDuration(t.startDate, t.endDate)}
                      </div>
                      <div className="display" style={{ fontSize: 28, marginTop: 4 }}>
                        {flagEmoji(t.countryCode)} {t.title}
                      </div>
                      <div className="muted small mt-8">
                        {t.countryName}
                        {t.cities.length ? ` · ${t.cities.join(' · ')}` : ''} · {fmtLongKo(t.startDate)} 출발
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'center', flexShrink: 0 }}>
                    <div className="countdown-big">{ddayLabel(dd)}</div>
                    <div className="muted small">{dd === 0 ? '오늘이 여행 날!' : dd > 0 ? `${dd}일 남았어요` : `${-dd}일 지났어요`}</div>
                  </div>
                </div>

                <div className="row wrap mt-16">
                  <button className="btn btn-white btn-sm" onClick={() => setEditTrip(t)}>
                    <Icon name="edit" /> 정보 편집
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => setCompleteTrip(t)} data-testid="mark-completed">
                    <Icon name="check" /> 다녀온 여행으로 전환
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => setDelTrip(t)}>
                    <Icon name="trash" /> 계획 삭제
                  </button>
                </div>

                <div className="divider" />

                <div className="grid-2" style={{ alignItems: 'start' }}>
                  <div className="stack">
                    <div>
                      <div className="eyebrow amber">💰 예산 계획</div>
                      <div className="row mt-8">
                        <input
                          type="number"
                          inputMode="numeric"
                          placeholder="목표 예산 (KRW)"
                          value={budgetByTrip[t.id] ?? (t.budget !== null ? String(t.budget) : '')}
                          onChange={(e) => setBudgetByTrip((m) => ({ ...m, [t.id]: e.target.value }))}
                          aria-label="목표 예산"
                        />
                        <button className="btn btn-amber btn-sm" onClick={() => saveBudget(t)}>
                          저장
                        </button>
                      </div>
                      <div className="small muted mt-8">
                        {t.budget ? `목표 ${fmtKRW(t.budget)}` : '아직 목표 예산이 없습니다'} · 기록된 지출 {spent}건
                      </div>
                    </div>
                    {(t.lodgingNote || t.flightNote || t.summary) && (
                      <div className="stack" style={{ gap: 8 }}>
                        {t.summary && <div className="small">“{t.summary}”</div>}
                        {t.lodgingNote && (
                          <div className="card card-pad-sm card-tint">
                            <div className="eyebrow amber">🏨 숙소 메모</div>
                            <div className="small mt-8" style={{ whiteSpace: 'pre-wrap' }}>{t.lodgingNote}</div>
                          </div>
                        )}
                        {t.flightNote && (
                          <div className="card card-pad-sm" style={{ background: '#eef8ff', border: '1px solid #cfeaff' }}>
                            <div className="eyebrow">✈️ 항공 메모</div>
                            <div className="small mt-8" style={{ whiteSpace: 'pre-wrap' }}>{t.flightNote}</div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="row-between">
                      <div className="eyebrow teal">
                        ✅ 준비물 체크리스트 ({doneCount}/{t.checklist.length})
                      </div>
                      {t.checklist.length === 0 && (
                        <button className="link-btn" onClick={() => loadDefaultChecklist(t)}>
                          기본 목록 불러오기
                        </button>
                      )}
                    </div>
                    {t.checklist.length > 0 && (
                      <div className="progress-track mt-8">
                        <div className="progress-bar" style={{ width: `${t.checklist.length ? (doneCount / t.checklist.length) * 100 : 0}%` }} />
                      </div>
                    )}
                    <div className="stack mt-16" style={{ gap: 6 }}>
                      {t.checklist.map((c) => (
                        <div className={`checklist-item ${c.done ? 'done' : ''}`} key={c.id}>
                          <input type="checkbox" checked={c.done} onChange={() => toggleItem(t, c.id)} aria-label={c.text} />
                          <span className="cl-text">{c.text}</span>
                          <button className="icon-btn" style={{ width: 28, height: 28, borderRadius: 9 }} onClick={() => removeItem(t, c.id)} aria-label="체크리스트 항목 삭제">
                            <Icon name="close" style={{ width: 14, height: 14 }} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="row mt-8">
                      <input
                        type="text"
                        placeholder="준비물 추가 (예: 수영복 챙기기)"
                        value={newItemByTrip[t.id] || ''}
                        onChange={(e) => setNewItemByTrip((m) => ({ ...m, [t.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') addItem(t);
                        }}
                        aria-label="준비물 추가"
                      />
                      <button className="btn btn-soft btn-sm" onClick={() => addItem(t)} data-testid="checklist-add">
                        <Icon name="plus" /> 추가
                      </button>
                    </div>
                    {t.checklist.length === 0 && (
                      <div className="muted small mt-8">기본 목록을 불러오거나 직접 준비물을 추가해 보세요.</div>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {showForm && <TripFormModal defaultStatus="upcoming" photos={photos} onClose={() => setShowForm(false)} />}
      {editTrip && <TripFormModal trip={editTrip} photos={photos} onClose={() => setEditTrip(null)} />}
      {delTrip && (
        <ConfirmDialog
          title="다가올 여행 계획을 삭제할까요?"
          danger
          confirmLabel="삭제"
          onCancel={() => setDelTrip(null)}
          onConfirm={() => deleteUpcoming(delTrip)}
        >
          ‘{delTrip.title}’ 계획과 체크리스트·메모가 삭제됩니다. 사진은 삭제되지 않습니다.
        </ConfirmDialog>
      )}
      {completeTrip && (
        <ConfirmDialog
          title="다녀온 여행으로 전환할까요?"
          confirmLabel="전환하고 앨범 열기"
          onCancel={() => setCompleteTrip(null)}
          onConfirm={() => markCompleted(completeTrip)}
        >
          ‘{completeTrip.title}’이(가) TRIP ALBUM의 다녀온 여행으로 이동하고, MY TIMELINE·MY WORLD·PASSPORT 통계에 반영됩니다. 방문 예정 표시는 사라집니다.
        </ConfirmDialog>
      )}
    </div>
  );
}
