import { useCallback, useEffect, useRef, useState } from 'react';
import { useArchive } from '../db/hooks';
import { clearAllData, db } from '../db/db';
import {
  backupFileName,
  downloadBlob,
  exportJSONBlob,
  exportZIPBlob,
  fmtBytes,
  getStorageInfo,
  requestPersistence,
  restoreBackup,
  validateBackupFile,
  type RestoreMode,
  type ValidationResult,
} from '../lib/backup';
import { ConfirmDialog, Modal, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { useSettings } from '../settings';
import { Link } from 'react-router-dom';



export default function BackupPage() {
  const { trips, photos } = useArchive();
  const { settings, update } = useSettings();
  const toast = useToast();

  const [storage, setStorage] = useState<{ supported: boolean; usage: number; quota: number; pct: number; persisted: boolean | null } | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [progressPct, setProgressPct] = useState<number>(0);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [mode, setMode] = useState<RestoreMode>('replace');
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetChecked, setResetChecked] = useState(false);
  const [proxyUrl, setProxyUrl] = useState(settings.proxyUrl);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [lastBackup, setLastBackup] = useState<string>('');
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const refreshStorage = useCallback(async () => {
    const s = await getStorageInfo();
    setStorage(s);
  }, []);

  useEffect(() => {
    refreshStorage();
  }, [refreshStorage, photos.length, trips.length]);

  const doJSONBackup = async () => {
    try {
      setBusy('JSON 백업 생성 중…');
      const { blob, manifest } = await exportJSONBlob();
      await downloadBlob(blob, backupFileName('json'));
      setLastBackup(`JSON 백업 · 사진 ${manifest.counts.photos}장 메타데이터 · 여행 ${manifest.counts.trips}개 (${fmtBytes(blob.size)})`);
      toast('JSON 백업 파일을 내려받았습니다 (사진 원본 제외)', 'success');
    } catch (e) {
      toast('JSON 백업 실패: ' + (e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const doZIPBackup = async () => {
    try {
      setBusy('ZIP 백업 준비 중…');
      setProgressPct(0);
      const { blob, manifest } = await exportZIPBlob((pct, label) => {
        setProgressPct(pct);
        setBusy(label);
      });
      await downloadBlob(blob, backupFileName('zip'));
      setLastBackup(`ZIP 백업 · 사진 원본 ${manifest.counts.photosWithBlob}장 포함 · 여행 ${manifest.counts.trips}개 (${fmtBytes(blob.size)})`);
      toast('ZIP 백업 파일을 내려받았습니다 (사진 원본 포함)', 'success');
    } catch (e) {
      toast('ZIP 백업 실패: ' + (e as Error).message, 'error');
    } finally {
      setBusy('');
      setProgressPct(0);
    }
  };

  const onPickRestoreFile = async (file: File | null | undefined) => {
    if (!file) return;
    setValidating(true);
    setValidation(null);
    try {
      const res = await validateBackupFile(file);
      setValidation(res);
      if (res.ok) toast('백업 파일 검증을 통과했습니다', 'success');
      else toast('백업 파일에 문제가 있어 복원할 수 없습니다', 'error');
    } catch (e) {
      setValidation({ ok: false, kind: 'unknown', fileName: file.name, errors: ['파일을 읽는 중 오류: ' + (e as Error).message], summary: null, exportedAt: null, missingFiles: [] });
    } finally {
      setValidating(false);
    }
  };

  const runRestore = async () => {
    if (!validation || !validation.ok) return;
    setConfirmRestore(false);
    try {
      setBusy('복원 중…');
      const res = await restoreBackup(validation, mode, (label) => setBusy(label));
      toast(`복원 완료 · 사진 ${res.photos}장 · 여행 ${res.trips}개${res.skipped ? ` (중복 제외 ${res.skipped}장)` : ''}`, 'success');
      setValidation(null);
      setLastBackup(`복원 완료: ${validation.fileName}`);
      setFileInputKey((k) => k + 1);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
      await refreshStorage();
    } catch (e) {
      toast('복원 실패: ' + (e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const backupCurrentFirst = async () => {
    await doJSONBackup();
  };

  const doReset = async () => {
    await clearAllData();
    setConfirmReset(false);
    setResetChecked(false);
    toast('모든 데이터를 초기화했습니다', 'success');
    await refreshStorage();
  };

  const saveSettingsForm = () => {
    const url = proxyUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      toast('프록시 URL은 https:// 로 시작해야 합니다', 'error');
      return;
    }
    update({ proxyUrl: url, ownerName: ownerName.trim() || 'JU:GU' });
    toast('설정을 저장했습니다 (localStorage)', 'success');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">BACKUP & SETTINGS</div>
          <h1 className="display">
            백업 · 복원 <em>safe archive</em>
          </h1>
          <p className="page-sub">소중한 사진과 기록은 이 기기의 IndexedDB에만 있습니다. 기기 변경·브라우저 초기화에 대비해 정기적으로 백업하세요.</p>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card" data-testid="storage-card">
          <div className="eyebrow teal">STORAGE</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>💾 저장 공간</h3>
          {storage ? (
            storage.supported ? (
              <>
                <div className="row-between mt-16">
                  <span className="small muted">사용 중</span>
                  <b>
                    {fmtBytes(storage.usage)} / {fmtBytes(storage.quota)}
                  </b>
                </div>
                <div className="progress-track mt-8">
                  <div className={`progress-bar ${storage.pct > 80 ? 'coral' : storage.pct > 60 ? 'amber' : ''}`} style={{ width: `${Math.min(100, Math.max(1, storage.pct))}%` }} />
                </div>
                <div className="small muted mt-8">
                  전체의 {storage.pct.toFixed(1)}% 사용 중 · 영구 저장 권한: {storage.persisted === true ? '허용됨' : storage.persisted === false ? '미허용' : '확인 불가'}
                </div>
                {storage.pct > 80 && (
                  <div className="notice notice-danger mt-16">
                    <Icon name="alert" />
                    <div>저장 공간이 80%를 넘었습니다. 사진을 더 가져오기 전에 ZIP 백업을 받고 오래된 사진을 정리하거나, 공간을 비워 주세요.</div>
                  </div>
                )}
                <div className="row wrap mt-16">
                  <button
                    className="btn btn-soft btn-sm"
                    onClick={async () => {
                      const ok = await requestPersistence();
                      toast(ok ? '영구 저장이 허용되었습니다' : '이 브라우저는 영구 저장 요청을 지원하지 않거나 거부되었습니다', ok ? 'success' : 'info');
                      refreshStorage();
                    }}
                  >
                    <Icon name="shield" /> 영구 저장 권한 요청
                  </button>
                  <button className="btn btn-white btn-sm" onClick={refreshStorage}>
                    <Icon name="refresh" /> 새로고침
                  </button>
                </div>
              </>
            ) : (
              <div className="notice notice-warn mt-16">이 브라우저는 저장 공간 확인(navigator.storage.estimate)을 지원하지 않습니다.</div>
            )
          ) : (
            <div className="muted small mt-16">저장 공간을 확인하는 중…</div>
          )}
          <div className="divider" />
          <div className="kv">
            <span className="k">저장된 사진</span>
            <span className="v">{photos.length.toLocaleString()}장</span>
          </div>
          <div className="kv">
            <span className="k">여행 앨범</span>
            <span className="v">{trips.length}개</span>
          </div>
          <div className="kv">
            <span className="k">저장 위치</span>
            <span className="v">이 기기 IndexedDB (tlog-db) · 서버 전송 없음</span>
          </div>
        </section>

        <section className="card">
          <div className="eyebrow amber">BACKUP</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>📦 백업 내보내기</h3>
          <p className="small muted mt-8">
            <b>ZIP</b>은 사진 원본 Blob과 모든 메타데이터를 함께 담습니다. <b>JSON</b>은 여행·일정·경비·메모·사진 메타데이터만 담고 사진 원본은 포함하지 않습니다.
          </p>
          <div className="row wrap mt-16">
            <button className="btn btn-white" onClick={doJSONBackup} disabled={!!busy} data-testid="backup-json">
              <Icon name="download" /> JSON 백업
            </button>
            <button className="btn btn-primary" onClick={doZIPBackup} disabled={!!busy} data-testid="backup-zip">
              <Icon name="download" /> ZIP 백업 (사진 원본 포함)
            </button>
          </div>
          {busy && (
            <div className="mt-16">
              <div className="row-between small">
                <b>{busy}</b>
                {progressPct > 0 && <span className="muted">{progressPct}%</span>}
              </div>
              <div className="progress-track mt-8">
                <div className="progress-bar" style={{ width: `${Math.max(4, progressPct)}%` }} />
              </div>
            </div>
          )}
          {lastBackup && (
            <div className="notice notice-success mt-16" data-testid="last-backup">
              <Icon name="check" />
              <div>{lastBackup}</div>
            </div>
          )}
          <div className="small muted mt-16">
            내려받은 파일은 이 기기의 ‘다운로드’ 폴더에 저장됩니다. ZIP에는 사진 원본·썸네일·backup.json(매니페스트)이 들어 있습니다.
          </div>
        </section>
      </div>

      <section className="card mt-24" data-testid="restore-card">
        <div className="eyebrow coral">RESTORE</div>
        <h3 className="section-title" style={{ marginTop: 4 }}>♻️ 백업 복원</h3>
        <p className="small muted mt-8">
          ZIP 또는 JSON 백업 파일을 선택하면 <b>먼저 내용을 검증</b>합니다. 잘못된 파일은 기존 데이터를 절대 건드리지 않으며, 복원 전에는 현재 데이터를 먼저 백업하실 것을 권장합니다.
        </p>

        <div className="notice notice-warn mt-16">
          <Icon name="alert" />
          <div>
            복원(전체 교체)은 지금 이 기기에 있는 데이터를 덮어씁니다. 복원 전에 위의 <b>JSON 백업</b> 버튼으로 현재 데이터를 먼저 받아 두세요.
          </div>
        </div>

        <div className="row wrap mt-16">
          <input
            key={fileInputKey}
            ref={restoreInputRef}
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={(e) => onPickRestoreFile(e.target.files?.[0])}
            data-testid="restore-file"
            style={{ maxWidth: 360 }}
          />
          {validating && <span className="muted small">백업 파일 검증 중…</span>}
        </div>

        {validation && (
          <div className="mt-16" data-testid="restore-validation">
            {validation.ok && validation.summary ? (
              <div className="card card-pad-sm" style={{ background: '#f6fffb', border: '1px solid #a7f3d0' }}>
                <div className="row wrap">
                  <span className="chip chip-emerald">✅ 검증 통과</span>
                  <span className="chip chip-sky">{validation.kind === 'zip' ? 'ZIP 백업 (사진 원본 포함)' : 'JSON 백업 (메타데이터)'}</span>
                  <span className="small muted">
                    {validation.fileName} · {fmtBytes(validation.summary.totalBytes)}
                    {validation.exportedAt ? ` · ${new Date(validation.exportedAt).toLocaleString('ko-KR')} 생성` : ''}
                  </span>
                </div>
                <div className="fact-row" style={{ marginBottom: 0 }}>
                  <div className="fact">
                    <div className="f-label">TRIPS</div>
                    <div className="f-val">{validation.summary.trips}</div>
                  </div>
                  <div className="fact">
                    <div className="f-label">PHOTOS</div>
                    <div className="f-val">
                      {validation.summary.photos}
                      <span style={{ fontSize: 11, fontFamily: 'var(--sans)', display: 'block', color: 'var(--mute)' }}>원본 포함 {validation.summary.photosWithBlob}장</span>
                    </div>
                  </div>
                  <div className="fact">
                    <div className="f-label">ITINERARY</div>
                    <div className="f-val">{validation.summary.itinerary}</div>
                  </div>
                  <div className="fact">
                    <div className="f-label">EXPENSES</div>
                    <div className="f-val">{validation.summary.expenses}</div>
                  </div>
                  <div className="fact">
                    <div className="f-label">NOTES · PLACES</div>
                    <div className="f-val">{validation.summary.notes} · {validation.summary.places}</div>
                  </div>
                </div>
                {validation.kind === 'json' && validation.summary.photos > 0 && (
                  <div className="notice notice-info mt-16">
                    <Icon name="info" />
                    <div>JSON 백업에는 사진 원본이 없습니다. 복원하면 사진은 메타데이터와 placeholder로 표시되며, 원본 사진은 ZIP 백업으로 복원해야 합니다.</div>
                  </div>
                )}
                <div className="row wrap mt-16">
                  <label className="check-row">
                    <input type="radio" name="restore-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} data-testid="restore-mode-replace" />
                    기존 데이터 전체 교체
                  </label>
                  <label className="check-row">
                    <input type="radio" name="restore-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} data-testid="restore-mode-merge" />
                    기존 데이터에 병합 (중복 제외)
                  </label>
                </div>
                <div className="row wrap mt-16">
                  <button className="btn btn-white btn-sm" onClick={backupCurrentFirst} disabled={!!busy} data-testid="backup-before-restore">
                    <Icon name="download" /> 현재 데이터 먼저 JSON 백업
                  </button>
                  <button className="btn btn-coral" onClick={() => setConfirmRestore(true)} disabled={!!busy} data-testid="restore-run">
                    <Icon name="refresh" /> {mode === 'replace' ? '전체 교체로 복원' : '병합으로 복원'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="notice notice-danger" data-testid="restore-errors">
                <Icon name="alert" />
                <div>
                  <b>백업 파일 검증 실패 — 복원할 수 없습니다.</b> 기존 데이터는 변경되지 않았습니다.
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {validation.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid-2 mt-24" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="eyebrow violet">SETTINGS</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>⚙️ 설정 <span className="muted small" style={{ fontFamily: 'var(--sans)', fontWeight: 600 }}>(localStorage)</span></h3>
          <div className="stack mt-16">
            <div className="field">
              <label htmlFor="st-ai">AI 서버리스 프록시 URL</label>
              <input id="st-ai" type="url" value={proxyUrl} onChange={(e) => setProxyUrl(e.target.value)} placeholder="https://your-proxy.example.com/api/ai-story" data-testid="settings-proxy" />
              <span className="hint">비워 두면 AI 서버 없이 로컬 에디토리얼 스토리로 생성됩니다. API 키는 프런트엔드에 저장하지 않으며 서버 환경변수에만 두세요.</span>
            </div>
            <div className="field">
              <label htmlFor="st-owner">소유자 이름</label>
              <input id="st-owner" type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
            </div>
            <div className="row wrap">
              <button className="btn btn-primary btn-sm" onClick={saveSettingsForm} data-testid="settings-save">
                <Icon name="check" /> 설정 저장
              </button>
              <span className="muted small">여권 정보는 <Link to="/passport" className="link-btn">PASSPORT</Link>에서 편집</span>
            </div>
            <div className="notice notice-info">
              <Icon name="shield" />
              <div>
                브라우저 코드에는 AI API 키가 <b>0건</b>입니다. 서버리스 프록시 예시는 저장소의 <code>serverless/ai-proxy.example.ts</code>를 참고하세요. (키는 <code>process.env.AI_API_KEY</code> 환경변수)
              </div>
            </div>
          </div>
        </section>

        <section className="card" style={{ border: '1px solid #fecdd3', background: 'linear-gradient(160deg,#fffafa,#fff5f5)' }}>
          <div className="eyebrow coral">DANGER ZONE</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>🗑️ 모든 데이터 초기화</h3>
          <p className="small muted mt-8">
            이 기기의 T-Log 데이터(사진 원본·앨범·일정·경비·메모·여권·스토리)를 모두 삭제합니다. 되돌릴 수 없습니다.
          </p>
          <div className="mt-16">
            <button className="btn btn-danger" onClick={() => { setResetChecked(false); setConfirmReset(true); }} data-testid="reset-all">
              <Icon name="trash" /> 모든 데이터 삭제
            </button>
          </div>
        </section>
      </div>

      {confirmRestore && validation && validation.ok && (
        <ConfirmDialog
          title={mode === 'replace' ? '기존 데이터를 모두 덮어쓰고 복원할까요?' : '기존 데이터에 백업을 병합할까요?'}
          danger={mode === 'replace'}
          confirmLabel="복원 실행"
          onCancel={() => setConfirmRestore(false)}
          onConfirm={runRestore}
          testId="restore-confirm"
        >
          <div className="stack">
            <div>
              {mode === 'replace'
                ? `지금 이 기기의 여행 ${trips.length}개 · 사진 ${photos.length}장과 모든 기록이 삭제되고, ‘${validation.fileName}’의 내용으로 교체됩니다.`
                : `기존 데이터는 유지한 채, ‘${validation.fileName}’에서 겹치지 않는 항목만 추가합니다.`}
            </div>
            <div className="notice notice-warn">
              <Icon name="alert" />
              <div>현재 데이터를 먼저 백업하셨나요? ‘현재 데이터 먼저 JSON 백업’ 버튼으로 안전하게 받아 둘 수 있습니다.</div>
            </div>
          </div>
        </ConfirmDialog>
      )}

      {confirmReset && (
        <Modal
          title="정말 모든 데이터를 삭제할까요?"
          subtitle="이 작업은 되돌릴 수 없습니다"
          onClose={() => setConfirmReset(false)}
          testId="reset-dialog"
          footer={
            <>
              <button className="btn btn-white" onClick={() => setConfirmReset(false)}>
                취소
              </button>
              <button className="btn btn-danger-solid" onClick={doReset} disabled={!resetChecked} data-testid="reset-confirm">
                <Icon name="trash" /> 영구 삭제
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="notice notice-danger">
              <Icon name="alert" />
              <div>
                사진 원본 <b>{photos.length}장</b>, 여행 앨범 <b>{trips.length}개</b>, 일정·경비·메모·장소·스토리·여권 설정이 모두 삭제됩니다. 삭제 후에는 BACKUP 파일이 있어야 복구할 수 있습니다.
              </div>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={resetChecked} onChange={(e) => setResetChecked(e.target.checked)} data-testid="reset-check" />
              백업을 완료했거나, 모든 데이터가 영구 삭제되는 것을 이해했습니다
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
