import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import AIStoryPanel from '../components/AIStoryPanel';
import { Icon } from '../components/Icon';
import { useSettings } from '../settings';
import { fmtRange } from '../lib/format';

export default function StoryPage() {
  const { trips, photos, itinerary, expenses, notes, places, stories } = useArchive();
  const { settings } = useSettings();
  const [scope, setScope] = useState<string>('__archive__');

  const trip = useMemo(() => trips.find((t) => t.id === scope) || null, [trips, scope]);
  const sortedTrips = useMemo(() => [...trips].sort((a, b) => (a.startDate < b.startDate ? 1 : -1)), [trips]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow violet">AI TRAVEL STORY</div>
          <h1 className="display">
            여행 스토리 <em>editorial</em>
          </h1>
          <p className="page-sub">사진과 기록을 바탕으로 여행 전체 요약·날짜별 기록·가족 이야기·에세이·SNS 후기 5가지 글을 만듭니다. 모든 생성은 전송 동의 모달을 먼저 거칩니다.</p>
        </div>
        <div className="chip-row">
          <span className={`chip ${settings.proxyUrl ? 'chip-violet' : 'chip-teal'}`}>
            <Icon name={settings.proxyUrl ? 'sparkles' : 'shield'} />
            {settings.proxyUrl ? 'AI 프록시 URL 설정됨' : '로컬 에디토리얼 엔진 (오프라인 OK)'}
          </span>
        </div>
      </div>

      <div className="card card-pad-sm mb-16">
        <div className="row wrap">
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label htmlFor="story-scope">스토리 대상</label>
            <select id="story-scope" value={scope} onChange={(e) => setScope(e.target.value)} data-testid="story-scope">
              <option value="__archive__">🌏 전체 여행 아카이브 ({trips.filter((t) => t.status === 'past').length}개 여행)</option>
              {sortedTrips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.status === 'upcoming' ? '✈️ ' : '🧳 '}
                  {t.title} · {fmtRange(t.startDate, t.endDate)}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label>안내</label>
            <div className="small muted">
              AI 서버가 없어도 로컬 엔진이 실제 데이터로 글을 씁니다. 외부 AI를 쓰려면{' '}
              <Link to="/backup" className="link-btn">
                BACKUP & SETTINGS
              </Link>
              에서 서버리스 프록시 URL만 설정하세요. (프런트엔드 API 키 저장 없음)
            </div>
          </div>
        </div>
      </div>

      <AIStoryPanel trip={trip} trips={trips} photos={photos} itinerary={itinerary} expenses={expenses} notes={notes} places={places} stories={stories} />
    </div>
  );
}
