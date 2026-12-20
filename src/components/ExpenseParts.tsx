import { useMemo, useState } from 'react';
import type { Expense, ExpenseCategory, Trip } from '../types';
import { db, uid } from '../db/db';
import { EXPENSE_CATEGORIES, EXPENSE_META } from '../lib/palette';
import { expenseKRW } from '../lib/stats';
import { fmtCurrency, fmtDot, fmtKRW } from '../lib/format';
import { Donut } from './Charts';
import { Icon } from './Icon';
import { ConfirmDialog, useToast } from './ui';

export const CURRENCIES = ['KRW', 'USD', 'JPY', 'EUR', 'PHP', 'THB', 'VND', 'SGD', 'GBP', 'CNY'];

export function categoryTotals(expenses: Expense[]): { category: ExpenseCategory; total: number }[] {
  const m = new Map<ExpenseCategory, number>();
  for (const e of expenses) {
    m.set(e.category, (m.get(e.category) || 0) + expenseKRW(e));
  }
  return EXPENSE_CATEGORIES.map((c) => ({ category: c, total: m.get(c) || 0 }));
}

export function ExpenseDonut({ expenses }: { expenses: Expense[] }) {
  const totals = categoryTotals(expenses);
  const sum = totals.reduce((a, b) => a + b.total, 0);
  const data = totals.map((t) => ({ label: t.category, value: t.total, color: EXPENSE_META[t.category].color }));
  return (
    <div className="donut-wrap">
      <Donut data={data} centerLabel="TOTAL" centerValue={fmtKRW(sum)} />
      <div className="donut-legend">
        {totals.map((t) => (
          <div className="donut-legend-row" key={t.category}>
            <span className="dl-swatch" style={{ background: EXPENSE_META[t.category].color }} />
            <span className="dl-name">
              {EXPENSE_META[t.category].emoji} {t.category}
            </span>
            <span className="dl-val">{fmtKRW(t.total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExpenseAddForm({
  trips,
  fixedTripId,
  defaultDate,
  onAdded,
}: {
  trips: Trip[];
  fixedTripId?: string;
  defaultDate?: string;
  onAdded?: () => void;
}) {
  const toast = useToast();
  const [tripId, setTripId] = useState(fixedTripId || trips[0]?.id || '');
  const [date, setDate] = useState(defaultDate || new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>('식비');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('KRW');
  const [krwAmount, setKrwAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const add = async () => {
    if (!fixedTripId && !tripId) {
      setError('경비를 연결할 여행을 선택해 주세요.');
      return;
    }
    const amt = Number(amount.replace(/[^0-9.]/g, ''));
    if (!title.trim() || !isFinite(amt) || amt <= 0) {
      setError('내용과 금액을 입력해 주세요.');
      return;
    }
    const krw = currency === 'KRW' ? null : krwAmount.trim() ? Number(krwAmount.replace(/[^0-9.]/g, '')) : null;
    const row: Expense = {
      id: uid(),
      tripId: fixedTripId || tripId,
      date: date || defaultDate || new Date().toISOString().slice(0, 10),
      category,
      title: title.trim(),
      amount: amt,
      currency,
      krwAmount: krw && isFinite(krw) ? krw : null,
      note: note.trim(),
      createdAt: Date.now(),
    };
    await db.expenses.put(row);
    setTitle('');
    setAmount('');
    setKrwAmount('');
    setNote('');
    setError('');
    toast('경비를 추가했습니다', 'success');
    onAdded?.();
  };

  return (
    <div className="card card-tint card-pad-sm">
      <div className="form-grid-3">
        {!fixedTripId && (
          <div className="field">
            <label htmlFor="ex-trip">여행</label>
            <select id="ex-trip" value={tripId} onChange={(e) => setTripId(e.target.value)}>
              {trips.length === 0 && <option value="">먼저 여행 앨범을 만드세요</option>}
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="ex-date">날짜</label>
          <input id="ex-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ex-cat">분류</label>
          <select id="ex-cat" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_META[c].emoji} {c}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ex-title">내용</label>
          <input id="ex-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 도톤보리 저녁" />
        </div>
        <div className="field">
          <label htmlFor="ex-amt">금액</label>
          <input id="ex-amt" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        </div>
        <div className="field">
          <label htmlFor="ex-cur">통화</label>
          <select id="ex-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        {currency !== 'KRW' && (
          <div className="field">
            <label htmlFor="ex-krw">원화 환산 (₩)</label>
            <input id="ex-krw" type="number" inputMode="decimal" value={krwAmount} onChange={(e) => setKrwAmount(e.target.value)} placeholder="예산 합계에 반영할 원화 금액" />
          </div>
        )}
        <div className="field">
          <label htmlFor="ex-note">메모</label>
          <input id="ex-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="선택" />
        </div>
      </div>
      {error && <div className="notice notice-danger mt-8">{error}</div>}
      <div className="mt-16">
        <button className="btn btn-amber btn-sm" onClick={add} type="button" data-testid="expense-add">
          <Icon name="plus" /> 경비 추가
        </button>
        {currency !== 'KRW' && <span className="muted small" style={{ marginLeft: 10 }}>외화 경비는 원화 환산액을 입력하면 합계에 반영됩니다.</span>}
      </div>
    </div>
  );
}

export function ExpenseList({ expenses, showTrip, trips }: { expenses: Expense[]; showTrip?: boolean; trips?: Trip[] }) {
  const toast = useToast();
  const [delId, setDelId] = useState<string | null>(null);
  const sorted = useMemo(() => [...expenses].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt)), [expenses]);
  const delTarget = sorted.find((e) => e.id === delId);

  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        {sorted.length === 0 && <div className="muted small">아직 기록된 경비가 없습니다.</div>}
        {sorted.map((e) => {
          const trip = showTrip ? trips?.find((t) => t.id === e.tripId) : null;
          return (
            <div className="expense-row" key={e.id} data-testid="expense-row">
              <div className="expense-cat-ico" style={{ background: `${EXPENSE_META[e.category].color}22` }}>
                {EXPENSE_META[e.category].emoji}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="expense-title">{e.title}</div>
                <div className="expense-meta">
                  {fmtDot(e.date)} · {e.category}
                  {trip ? ` · ${trip.title}` : ''}
                  {e.note ? ` · ${e.note}` : ''}
                </div>
              </div>
              <div className="expense-amt">
                {e.currency === 'KRW' ? fmtKRW(e.amount) : (
                  <>
                    {fmtCurrency(e.amount, e.currency)}
                    <div className="expense-meta" style={{ fontWeight: 600 }}>{e.krwAmount ? `≈ ${fmtKRW(e.krwAmount)}` : '환산 전'}</div>
                  </>
                )}
              </div>
              <button className="icon-btn" style={{ width: 34, height: 34, borderRadius: 11 }} onClick={() => setDelId(e.id)} aria-label="경비 삭제">
                <Icon name="trash" />
              </button>
            </div>
          );
        })}
      </div>
      {delTarget && (
        <ConfirmDialog
          title="이 경비를 삭제할까요?"
          danger
          confirmLabel="삭제"
          onCancel={() => setDelId(null)}
          onConfirm={async () => {
            await db.expenses.delete(delTarget.id);
            setDelId(null);
            toast('경비를 삭제했습니다', 'success');
          }}
        >
          “{delTarget.title}” · {fmtKRW(expenseKRW(delTarget))} 항목이 삭제됩니다.
        </ConfirmDialog>
      )}
    </>
  );
}
