import { useMemo, useState } from 'react';
import type { Expense, ItineraryItem, Photo, Place, Story, StoryType, Trip, TripNote } from '../types';
import { db, uid } from '../db/db';
import { buildAIPayload, buildLocalStory, consentSummary, requestAIStory, STORY_TYPES, type StoryContext } from '../lib/story';
import { Modal, ConfirmDialog, useToast } from './ui';
import { Icon } from './Icon';
import { useSettings } from '../settings';
import { fmtDateTime, fmtDot } from '../lib/format';

interface Props {
  trip: Trip | null;
  trips: Trip[];
  photos: Photo[];
  itinerary: ItineraryItem[];
  expenses: Expense[];
  notes: TripNote[];
  places: Place[];
  stories: Story[];
  onGoBackup?: () => void;
}

const ENGINE_LABEL: Record<string, { label: string; cls: string }> = {
  ai: { label: 'AI 서버 생성', cls: 'chip-violet' },
  local: { label: '로컬 에디토리얼 생성', cls: 'chip-teal' },
  'local-fallback': { label: '로컬 대체 생성 (AI 서버 연결 실패)', cls: 'chip-amber' },
};

export default function AIStoryPanel({ trip, trips, photos, itinerary, expenses, notes, places, stories }: Props) {
  const { settings } = useSettings();
  const toast = useToast();
  const [type, setType] = useState<StoryType>('summary');
  const [consent, setConsent] = useState<StoryType | null>(null);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<Story | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [delId, setDelId] = useState<string | null>(null);

  const ctx: StoryContext = useMemo(
    () => ({ trip, allTrips: trips, photos, itinerary, expenses, notes, places }),
    [trip, trips, photos, itinerary, expenses, notes, places],
  );

  const scopedStories = useMemo(() => {
    const list = trip ? stories.filter((s) => s.tripId === trip.id) : stories;
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }, [stories, trip]);

  const consentInfo = useMemo(() => consentSummary(ctx), [ctx]);
  const hasProxy = !!settings.proxyUrl.trim();
  const typeMeta = STORY_TYPES.find((t) => t.id === type) || STORY_TYPES[0];

  const runGenerate = async (t: StoryType) => {
    setConsent(null);
    setBusy(true);
    setNotice('');
    let story: Story;
    let localNotice = '';
    const now = Date.now();
    if (hasProxy) {
      try {
        const payload = buildAIPayload(t, ctx);
        const res = await requestAIStory(settings.proxyUrl.trim(), payload);
        story = {
          id: uid(),
          tripId: trip?.id || null,
          tripTitle: trip?.title || '전체 여행 아카이브',
          type: t,
          title: res.title,
          body: res.body,
          engine: 'ai',
          createdAt: now,
        };
      } catch (err) {
        const local = buildLocalStory(t, ctx);
        localNotice = `AI 서버에 연결하지 못했습니다 (${(err as Error).message}). 대신 기기 안에서 로컬 에디토리얼 스토리를 생성했습니다.`;
        story = {
          id: uid(),
          tripId: trip?.id || null,
          tripTitle: trip?.title || '전체 여행 아카이브',
          type: t,
          title: local.title,
          body: local.body,
          engine: 'local-fallback',
          createdAt: now,
        };
      }
    } else {
      const local = buildLocalStory(t, ctx);
      story = {
        id: uid(),
        tripId: trip?.id || null,
        tripTitle: trip?.title || '전체 여행 아카이브',
        type: t,
        title: local.title,
        body: local.body,
        engine: 'local',
        createdAt: now,
      };
    }
    await db.stories.put(story);
    setNotice(localNotice);
    setCurrent(story);
    setBusy(false);
    toast('여행 스토리를 완성했습니다', 'success');
  };

  const copyStory = async (s: Story) => {
    const text = `${s.title}\n\n${s.body}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('스토리를 클립보드에 복사했습니다', 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        toast('스토리를 클립보드에 복사했습니다', 'success');
      } catch {
        toast('복사에 실패했습니다', 'error');
      }
      ta.remove();
    }
  };

  const delTarget = scopedStories.find((s) => s.id === delId);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="card">
        <div className="row-between mb-16">
          <div>
            <div className="eyebrow violet">AI TRAVEL STORY</div>
            <h3 className="section-title" style={{ marginTop: 4 }}>
              {trip ? `‘${trip.title}’ 이야기 쓰기` : '나의 여행 아카이브 이야기 쓰기'}
            </h3>
            <p className="small muted mt-8">
              글의 종류를 고르고 생성을 누르면, 실제 여행 데이터(사진 날짜·장소·일정·메모·경비)를 바탕으로 스토리를 씁니다. {hasProxy ? 'AI 서버 프록시가 설정되어 있습니다.' : '현재는 AI 서버 미연결 상태로, 기기 안 로컬 에디토리얼 엔진이 작성합니다.'}
            </p>
          </div>
          <span className={`chip ${hasProxy ? 'chip-violet' : 'chip-teal'}`}>
            <Icon name={hasProxy ? 'sparkles' : 'shield'} /> {hasProxy ? 'AI 프록시 연결됨' : '오프라인 로컬 엔진'}
          </span>
        </div>

        <div className="story-type-grid">
          {STORY_TYPES.map((t) => (
            <button key={t.id} type="button" className={`story-type ${type === t.id ? 'active' : ''}`} onClick={() => setType(t.id)} data-testid={`story-type-${t.id}`}>
              <div className="st-emoji" style={{ background: t.color }}>
                {t.emoji}
              </div>
              <div className="st-en">{t.en}</div>
              <div className="st-label">{t.label}</div>
              <div className="st-desc">{t.desc}</div>
            </button>
          ))}
        </div>

        <div className="row wrap mt-16">
          <button className="btn btn-berry btn-lg" onClick={() => setConsent(type)} disabled={busy} data-testid="story-generate">
            <Icon name="sparkles" /> {busy ? '스토리 작성 중…' : `‘${typeMeta.label}’ 생성하기`}
          </button>
          {trip && (
            <span className="muted small">
              대상: {trip.title} · 사진 {photos.filter((p) => p.tripId === trip.id).length}장
            </span>
          )}
        </div>
        {busy && (
          <div className="mt-16">
            <div className="progress-track">
              <div className="progress-bar" style={{ width: '70%' }} />
            </div>
          </div>
        )}
      </div>

      {notice && (
        <div className="notice notice-warn" data-testid="story-notice">
          <Icon name="alert" />
          <div>{notice}</div>
        </div>
      )}

      {current && (
        <article className="story-paper" data-testid="story-result">
          <div className="sp-eyebrow">
            T-LOG EDITORIAL · {STORY_TYPES.find((t) => t.id === current.type)?.en}
          </div>
          <h2 className="sp-title">{current.title}</h2>
          <div className="sp-meta">
            <span className="chip chip-sky">{current.tripTitle}</span>
            <span className={`chip ${ENGINE_LABEL[current.engine].cls}`}>{ENGINE_LABEL[current.engine].label}</span>
            <span>{fmtDateTime(current.createdAt)}</span>
          </div>
          <div className="sp-body">{current.body}</div>
          <hr className="divider" />
          <div className="row wrap">
            <button className="btn btn-white btn-sm" onClick={() => copyStory(current)} data-testid="story-copy">
              <Icon name="copy" /> 복사하기
            </button>
            <span className="muted small">자동으로 저장되었습니다</span>
          </div>
        </article>
      )}

      {scopedStories.length > 0 && (
        <div>
          <div className="section-head" style={{ marginTop: 10 }}>
            <h3 className="section-title">📚 저장된 스토리</h3>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {scopedStories.map((s) => (
              <div className="note-card" key={s.id} data-testid="saved-story">
                <div className="row-between">
                  <div style={{ minWidth: 0 }}>
                    <div className="note-title">{s.title}</div>
                    <div className="row wrap small muted mt-8">
                      <span className="chip">{STORY_TYPES.find((t) => t.id === s.type)?.label}</span>
                      <span className={`chip ${ENGINE_LABEL[s.engine].cls}`}>{ENGINE_LABEL[s.engine].label}</span>
                      <span>{s.tripTitle}</span>
                      <span>{fmtDot(s.createdAt)}</span>
                    </div>
                  </div>
                  <div className="row" style={{ flexShrink: 0 }}>
                    <button className="btn btn-soft btn-sm" onClick={() => { setCurrent(s); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                      <Icon name="eye" /> 보기
                    </button>
                    <button className="btn btn-white btn-sm" onClick={() => copyStory(s)}>
                      <Icon name="copy" />
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={() => setDelId(s.id)}>
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {consent && (
        <Modal
          title={hasProxy ? '여행 정보를 AI 서버로 전송할까요?' : '기기 안에서 스토리를 만들까요?'}
          subtitle={hasProxy ? '동의한 정보만 서버리스 프록시로 전송됩니다' : '외부로 전송되는 데이터가 없습니다'}
          onClose={() => setConsent(null)}
          testId="story-consent-modal"
          footer={
            <>
              <button className="btn btn-white" onClick={() => setConsent(null)} type="button">
                취소
              </button>
              <button className={`btn ${hasProxy ? 'btn-berry' : 'btn-primary'}`} onClick={() => runGenerate(consent)} type="button" data-testid="story-consent-ok">
                {hasProxy ? '동의하고 AI 스토리 생성' : '로컬 스토리 생성'}
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="notice notice-info">
              <Icon name="shield" />
              <div>
                사진 <b>원본 이미지</b>와 <b>GPS 좌표</b>는 전송하지 않습니다. API 키는 서버 환경변수에만 보관되며, 이 앱(프런트엔드)에는 어떤 키도 포함되어 있지 않습니다.
              </div>
            </div>
            <div>
              <div className="eyebrow">전송 항목</div>
              <div className="card card-pad-sm mt-8" style={{ background: '#fbfcfd' }}>
                {consentInfo.lines.map((l, i) => (
                  <div className="kv" key={i}>
                    <span className="k">·</span>
                    <span className="v" style={{ fontWeight: 600, textAlign: 'left' }}>
                      {l}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="small muted">
              선택한 글 유형: <b>{STORY_TYPES.find((t) => t.id === consent)?.label}</b>
              {hasProxy ? ' · 서버 연결에 실패하면 자동으로 로컬 스토리로 대체됩니다.' : ' · 현재 AI 프록시 URL이 설정되어 있지 않아 로컬 엔진으로 생성됩니다.'}
            </div>
          </div>
        </Modal>
      )}

      {delTarget && (
        <ConfirmDialog
          title="저장된 스토리를 삭제할까요?"
          danger
          confirmLabel="삭제"
          onCancel={() => setDelId(null)}
          onConfirm={async () => {
            await db.stories.delete(delTarget.id);
            if (current?.id === delTarget.id) setCurrent(null);
            setDelId(null);
            toast('스토리를 삭제했습니다', 'success');
          }}
        >
          “{delTarget.title}” 스토리가 삭제됩니다.
        </ConfirmDialog>
      )}
    </div>
  );
}
