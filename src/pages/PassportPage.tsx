import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { computeArchiveStats, computeBadges } from '../lib/stats';
import { BRIGHT } from '../lib/palette';
import { fmtDot, fmtRange, fmtLongKo } from '../lib/format';
import { flagEmoji } from '../lib/geo';
import { Modal, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { useSettings } from '../settings';
import { Link } from 'react-router-dom';

export default function PassportPage() {
  const { trips, photos, expenses, places } = useArchive();
  const navigate = useNavigate();
  const { settings, update } = useSettings();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [passportNo, setPassportNo] = useState(settings.passportNo);
  const [passportIssued, setPassportIssued] = useState(settings.passportIssued);

  const stats = useMemo(() => computeArchiveStats(trips, photos, expenses, places), [trips, photos, expenses, places]);
  const badges = useMemo(() => computeBadges(trips, photos, expenses, places), [trips, photos, expenses, places]);
  const unlocked = badges.filter((b) => b.unlocked).length;
  const past = stats.pastTrips;

  const saveInfo = () => {
    update({
      ownerName: ownerName.trim() || 'JU:GU',
      passportNo: passportNo.trim() || 'TL 0000 0000',
      passportIssued: passportIssued || settings.passportIssued,
    });
    setEditing(false);
    toast('여권 정보를 저장했습니다', 'success');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow amber">PASSPORT</div>
          <h1 className="display">
            디지털 여행 여권 <em>passport</em>
          </h1>
          <p className="page-sub">다녀온 여행이 하나씩 스탬프로 찍히고, 조건을 달성하면 방문 국가 배지가 열립니다.</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-white" onClick={() => { setOwnerName(settings.ownerName); setPassportNo(settings.passportNo); setPassportIssued(settings.passportIssued); setEditing(true); }}>
            <Icon name="edit" /> 여권 정보 편집
          </button>
        </div>
      </div>

      <section className="passport-book" data-testid="passport-book">
        <div className="passport-top">
          <div>
            <div className="passport-kind">T-LOG TRAVEL PASSPORT</div>
            <div className="passport-country">Journey Passport</div>
            <div className="passport-code">Every Journey Becomes a Story</div>
          </div>
          <div className="passport-globe">🌏</div>
        </div>
        <div className="passport-fields">
          <div className="passport-field">
            <div className="pf-label">HOLDER · 소유자</div>
            <div className="pf-val">{settings.ownerName || 'JU:GU'}</div>
          </div>
          <div className="passport-field">
            <div className="pf-label">PASSPORT NO.</div>
            <div className="pf-val">{settings.passportNo || 'TL 0000 0000'}</div>
          </div>
          <div className="passport-field">
            <div className="pf-label">ISSUED · 발급일</div>
            <div className="pf-val">{fmtDot(settings.passportIssued) || '—'}</div>
          </div>
        </div>
        <div className="passport-fields" style={{ marginTop: 18 }}>
          <div className="passport-field">
            <div className="pf-label">COUNTRIES · 방문 국가</div>
            <div className="pf-val">{stats.visitedCountries.length}</div>
          </div>
          <div className="passport-field">
            <div className="pf-label">STAMPS · 스탬프</div>
            <div className="pf-val">{past.length}</div>
          </div>
          <div className="passport-field">
            <div className="pf-label">BADGES · 배지</div>
            <div className="pf-val">
              {unlocked} / {badges.length}
            </div>
          </div>
        </div>
      </section>

      <div className="section-head">
        <h2 className="section-title">🛂 여행 스탬프 <span className="muted" style={{ fontSize: 14, fontFamily: 'var(--sans)', fontWeight: 700 }}>{past.length}개</span></h2>
        {past.length > 0 && <span className="muted small">스탬프를 누르면 해당 여행 앨범으로 이동합니다</span>}
      </div>
      {past.length === 0 ? (
        <div className="empty">
          <div className="em-ico">🛂</div>
          <div className="em-title">아직 찍힌 스탬프가 없어요</div>
          <div className="em-sub">여행 앨범을 완성하면 다녀온 여행마다 여권 스탬프가 찍힙니다.</div>
          <Link to="/import" className="btn btn-primary">
            <Icon name="upload" /> 사진 가져오기
          </Link>
        </div>
      ) : (
        <div className="stamp-grid" data-testid="stamp-grid">
          {past.map((t, i) => {
            const color = BRIGHT[i % BRIGHT.length];
            const rot = [-7, 4, -3, 6, -5, 3][i % 6];
            return (
              <div className="stamp-card" key={t.id} onClick={() => navigate(`/trips/${t.id}`)} role="button" tabIndex={0} style={{ ['--si' as string]: color, ['--sr' as string]: `${rot}deg` }}>
                <div className="stamp-ink">
                  <div className="si-flag">{t.countryCode ? flagEmoji(t.countryCode) : '✈️'}</div>
                  <div className="si-country">{t.countryName || 'JOURNEY'}</div>
                  <div className="si-date">{fmtDot(t.startDate).slice(2)}</div>
                </div>
                <div className="stamp-title">{t.title}</div>
                <div className="stamp-sub">
                  {fmtRange(t.startDate, t.endDate)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="section-head">
        <h2 className="section-title">🏅 방문 국가 배지 <span className="muted" style={{ fontSize: 14, fontFamily: 'var(--sans)', fontWeight: 700 }}>{unlocked} / {badges.length} 획득</span></h2>
      </div>
      <div className="badge-grid" data-testid="badge-grid">
        {badges.map((b) => (
          <div className={`badge-card ${b.unlocked ? '' : 'locked'}`} key={b.id} data-testid={`badge-${b.id}`}>
            {!b.unlocked && <span className="badge-lock">🔒</span>}
            <div className="badge-medal" style={{ ['--bc' as string]: b.color }}>
              {b.emoji}
            </div>
            <div className="badge-name">{b.name}</div>
            <div className="badge-desc">{b.desc}</div>
            <div className="badge-progress">
              <span style={{ width: `${Math.min(100, (b.current / b.target) * 100)}%` }} />
            </div>
            <div className="badge-num">
              {b.current.toLocaleString()} / {b.target.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <Modal
          title="여권 정보 편집"
          subtitle="디지털 여권에 표시되는 이름과 번호를 바꿉니다 (이 기기에만 저장)"
          onClose={() => setEditing(false)}
          footer={
            <>
              <button className="btn btn-white" onClick={() => setEditing(false)}>취소</button>
              <button className="btn btn-primary" onClick={saveInfo}>저장</button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field span-2">
              <label htmlFor="pp-owner">소유자 이름</label>
              <input id="pp-owner" type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pp-no">여권 번호 (표시용)</label>
              <input id="pp-no" type="text" value={passportNo} onChange={(e) => setPassportNo(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pp-issued">발급일</label>
              <input id="pp-issued" type="date" value={passportIssued} onChange={(e) => setPassportIssued(e.target.value)} />
            </div>
          </div>
          <div className="small muted mt-16">
            실제 여권번호가 아닌 표시용 번호입니다. 각오: 방문 국가 {stats.visitedCountries.length}개국 · 최장 여행은 {fmtLongKo(past[0]?.startDate)}
          </div>
        </Modal>
      )}
    </div>
  );
}
