import { useMemo, useState } from 'react';
import { useArchive } from '../db/hooks';
import { ExpenseAddForm, ExpenseDonut, ExpenseList, categoryTotals } from '../components/ExpenseParts';
import { expenseKRW } from '../lib/stats';
import { fmtKRW } from '../lib/format';
import { EXPENSE_META } from '../lib/palette';
import { EmptyState } from '../components/ui';
import { Icon } from '../components/Icon';

export default function ExpensePage() {
  const { expenses, trips } = useArchive();
  const [tripFilter, setTripFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    if (tripFilter === 'all') return expenses;
    return expenses.filter((e) => e.tripId === tripFilter);
  }, [expenses, tripFilter]);

  const total = filtered.reduce((a, e) => a + expenseKRW(e), 0);
  const withTrip = expenses.filter((e) => {
    const t = trips.find((x) => x.id === e.tripId);
    return t && t.status === 'past';
  });
  const pastTotal = withTrip.reduce((a, e) => a + expenseKRW(e), 0);
  const totals = categoryTotals(filtered);
  const topCat = [...totals].sort((a, b) => b.total - a.total)[0];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow amber">EXPENSE</div>
          <h1 className="display">
            여행 경비 <em>ledger</em>
          </h1>
          <p className="page-sub">여행별 경비를 기록하고 분류별로 한눈에 살펴보세요. 외화는 원화 환산액을 함께 적으면 합계에 반영됩니다.</p>
        </div>
      </div>

      <div className="stat-band" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 0 }}>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#F59E0B,#FB7185)', ['--sb' as string]: '#fef3c7' }}>
          <div className="stat-ico">💰</div>
          <div className="stat-val" style={{ fontSize: 28 }}>{fmtKRW(total)}</div>
          <div className="stat-label">{tripFilter === 'all' ? '전체 경비' : '선택한 여행 경비'}</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#0EA5E9,#14B8A6)', ['--sb' as string]: '#e0f2fe' }}>
          <div className="stat-ico">🧾</div>
          <div className="stat-val">{filtered.length}<small>건</small></div>
          <div className="stat-label">기록된 경비</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#8B5CF6,#F43F5E)', ['--sb' as string]: '#ede9fe' }}>
          <div className="stat-ico">{topCat ? EXPENSE_META[topCat.category].emoji : '📊'}</div>
          <div className="stat-val" style={{ fontSize: 28 }}>{topCat && topCat.total > 0 ? `${topCat.category} ${fmtKRW(topCat.total)}` : '—'}</div>
          <div className="stat-label">가장 많이 쓴 분류</div>
        </div>
      </div>

      <div className="card card-pad-sm mt-24">
        <div className="row wrap">
          <div className="field" style={{ minWidth: 240 }}>
            <label htmlFor="exp-trip-filter">여행 필터</label>
            <select id="exp-trip-filter" value={tripFilter} onChange={(e) => setTripFilter(e.target.value)}>
              <option value="all">전체 여행</option>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div className="muted small" style={{ alignSelf: 'flex-end', paddingBottom: 10 }}>
            다녀온 여행에 기록된 경비 합계: <b>{fmtKRW(pastTotal)}</b>
          </div>
        </div>
      </div>

      <div className="mt-16">
        {trips.length === 0 ? (
          <EmptyState
            emoji="💳"
            title="경비를 기록할 여행이 없어요"
            sub="먼저 TRIP ALBUM에서 여행 앨범을 만들어 주세요."
            action={
              <a href="#/trips" className="btn btn-primary">
                <Icon name="image" /> 앨범으로 가기
              </a>
            }
          />
        ) : (
          <ExpenseAddForm trips={trips} />
        )}
      </div>

      <div className="grid-2 mt-24" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 className="section-title" style={{ fontSize: 19 }}>
            🍩 분류별 지출
          </h3>
          <div className="mt-16">
            {filtered.length ? <ExpenseDonut expenses={filtered} /> : <div className="muted small">표시할 경비가 없습니다.</div>}
          </div>
        </div>
        <div>
          <h3 className="section-title" style={{ fontSize: 19, marginBottom: 16 }}>
            🧾 경비 내역
          </h3>
          <ExpenseList expenses={filtered} showTrip trips={trips} />
        </div>
      </div>
    </div>
  );
}
