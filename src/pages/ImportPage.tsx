import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import JSZip from 'jszip';
import { useArchive } from '../db/hooks';
import { db, uid } from '../db/db';
import type { PendingPhoto, Photo } from '../types';
import { analyzeFile, placeholderThumbBlob, isHeicFile } from '../lib/exif';
import { findCityByName, koreanCountryName, estimatePlace } from '../lib/geo';
import { CITIES } from '../lib/cities';
import { fmtBytes, getStorageInfo } from '../lib/backup';
import { fromDateStr, fmtDot, toDateStr } from '../lib/format';
import { BlobImage } from '../components/BlobImage';
import { Icon } from '../components/Icon';
import { Modal, useToast } from '../components/ui';

type Phase = 'idle' | 'analyzing' | 'ready' | 'importing' | 'done';
type FilterTab = 'all' | 'exif' | 'noexif' | 'dup';

const PAGE = 48;

// Direct picks accept any image the browser reports plus common photo extensions.
const DIRECT_IMAGE_EXT = /\.(heic|heif|jpe?g|png|webp|gif|bmp|tiff?)$/i;
// Inside a photo .zip only these photo formats are extracted.
const ZIP_IMAGE_EXT = /\.(jpe?g|png|heic|heif|webp)$/i;

function isDirectImageFile(f: File): boolean {
  return /^image\//i.test(f.type) || DIRECT_IMAGE_EXT.test(f.name);
}

function mimeFromName(name: string): string {
  const n = name.toLowerCase();
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.heic')) return 'image/heic';
  if (n.endsWith('.heif')) return 'image/heif';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.bmp')) return 'image/bmp';
  if (n.endsWith('.tif') || n.endsWith('.tiff')) return 'image/tiff';
  return 'application/octet-stream';
}

function isZipLike(f: File): boolean {
  return /\.zip$/i.test(f.name) || /^application\/(x-)?zip(-compressed)?$/i.test(f.type);
}

async function looksLikeZip(f: File): Promise<boolean> {
  if (f.size < 4) return false;
  try {
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
  } catch {
    return false;
  }
}

function isZipSystemOrHidden(path: string): boolean {
  const segs = path.split('/');
  return segs.some((s) => s.startsWith('.') || s === '__MACOSX') || /(^|\/)Thumbs\.db$/i.test(path);
}

function isZipImageEntry(path: string): boolean {
  if (!path || path.endsWith('/')) return false;
  if (isZipSystemOrHidden(path)) return false;
  const base = path.split('/').pop() || '';
  if (base.startsWith('._')) return false;
  return ZIP_IMAGE_EXT.test(base);
}

/** Re-mark in-batch duplicates after the user removes a card from the pending list. */
function recomputeBatchDuplicates(list: PendingPhoto[]): PendingPhoto[] {
  const seen = new Set<string>();
  return list.map((it) => {
    if (it.error) return it;
    const dup = seen.has(it.hash);
    if (!dup) seen.add(it.hash);
    if (it.duplicateInBatch === dup) return it;
    return { ...it, duplicateInBatch: dup };
  });
}

export default function ImportPage() {
  const { trips } = useArchive();
  const navigate = useNavigate();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [items, setItems] = useState<PendingPhoto[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '', sub: '' });
  const [dupMode, setDupMode] = useState<'skip' | 'include'>('skip');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [visible, setVisible] = useState(PAGE);
  const [defaultTripId, setDefaultTripId] = useState('');
  const [importResult, setImportResult] = useState<{ added: number; skippedDup: number; failed: number } | null>(null);
  const [manualId, setManualId] = useState<string | null>(null);
  const [mDate, setMDate] = useState('');
  const [mCity, setMCity] = useState('');
  const [mLat, setMLat] = useState('');
  const [mLng, setMLng] = useState('');
  const [bulkDate, setBulkDate] = useState('');
  const [bulkCity, setBulkCity] = useState('');
  const [drag, setDrag] = useState(false);
  const [quotaWarn, setQuotaWarn] = useState('');

  const counts = useMemo(() => {
    const dup = items.filter((i) => i.duplicateInBatch || i.duplicateInDb).length;
    const noexif = items.filter((i) => i.dateSource === 'none').length;
    const manual = items.filter((i) => i.dateSource === 'manual').length;
    const exif = items.filter((i) => i.dateSource === 'exif').length;
    const gps = items.filter((i) => i.lat !== null).length;
    const heic = items.filter((i) => i.isHeic).length;
    const errors = items.filter((i) => i.error).length;
    return { dup, noexif, manual, exif, gps, heic, errors };
  }, [items]);

  const toImport = useMemo(
    () => items.filter((i) => !i.error && (dupMode === 'include' || (!i.duplicateInBatch && !i.duplicateInDb))),
    [items, dupMode],
  );
  const skippedDup = items.filter((i) => !i.error && (i.duplicateInBatch || i.duplicateInDb)).length;

  const filtered = useMemo(() => {
    if (filterTab === 'exif') return items.filter((i) => i.dateSource === 'exif' || i.dateSource === 'manual');
    if (filterTab === 'noexif') return items.filter((i) => i.dateSource === 'none');
    if (filterTab === 'dup') return items.filter((i) => i.duplicateInBatch || i.duplicateInDb);
    return items;
  }, [items, filterTab]);

  const handleFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const allFiles = Array.from(fileList);
    if (!allFiles.length) return;

    setPhase('analyzing');
    setItems([]);
    setImportResult(null);
    setQuotaWarn('');
    setFilterTab('all');
    setVisible(PAGE);
    setTotalFiles(0);
    setProgress({ done: 0, total: 100, label: '파일을 확인하는 중…', sub: '사진과 ZIP 파일을 구분하고 있습니다' });

    const directImages: File[] = [];
    const zipFiles: File[] = [];
    let excluded = 0;
    for (const f of allFiles) {
      if (isDirectImageFile(f)) directImages.push(f);
      else if (isZipLike(f) || (await looksLikeZip(f))) zipFiles.push(f);
      else excluded++;
    }

    // ---- Expand .zip files: pull out original image bytes and tag T-Log backup ZIPs ----
    const files: File[] = [...directImages];
    let zipImageCount = 0;
    let zipInnerSkipped = 0;
    let backupZips = 0;
    let badZips = 0;
    let noImageZips = 0;
    let firstBackupName = '';

    for (let zi = 0; zi < zipFiles.length; zi++) {
      const zf = zipFiles[zi];
      setProgress({
        done: Math.round((zi / zipFiles.length) * 100),
        total: 100,
        label: `📦 ZIP 압축 해제 중… (${zi + 1}/${zipFiles.length}) ${zf.name}`,
        sub: `ZIP에서 이미지 ${zipImageCount}장을 찾았습니다`,
      });
      await new Promise((r) => setTimeout(r, 0));
      try {
        const zip = await JSZip.loadAsync(zf);
        // A T-Log backup ZIP carries backup.json with format 'tlog-backup' — not a photo ZIP.
        const manifestEntry = zip.file('backup.json');
        if (manifestEntry) {
          let isBackup = false;
          try {
            const raw = JSON.parse(await manifestEntry.async('string')) as { format?: string };
            if (raw && raw.format === 'tlog-backup') isBackup = true;
          } catch {
            /* backup.json이 T-Log 매니페스트가 아니면 일반 사진 ZIP으로 처리 */
          }
          if (isBackup) {
            backupZips++;
            if (!firstBackupName) firstBackupName = zf.name;
            continue;
          }
        }
        const entries = Object.values(zip.files).filter((e) => !e.dir);
        const imgEntries = entries.filter((e) => isZipImageEntry(e.name));
        for (const e of entries) {
          if (isZipImageEntry(e.name)) continue;
          if (!isZipSystemOrHidden(e.name)) zipInnerSkipped++;
        }
        if (!imgEntries.length) {
          noImageZips++;
          continue;
        }
        imgEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        for (let k = 0; k < imgEntries.length; k++) {
          const entry = imgEntries[k];
          try {
            // 원본 바이트 그대로 추출 — EXIF(GPS·촬영일)가 손상되지 않습니다
            const bytes = await entry.async('uint8array');
            const base = (entry.name.split('/').pop() || entry.name).trim();
            files.push(new File([bytes], base, { type: mimeFromName(base), lastModified: zf.lastModified || Date.now() }));
            zipImageCount++;
          } catch {
            zipInnerSkipped++;
          }
          if (imgEntries.length > 25 ? k % 4 === 0 || k === imgEntries.length - 1 : true) {
            setProgress({
              done: Math.round(((zi + (k + 1) / imgEntries.length) / zipFiles.length) * 100),
              total: 100,
              label: `📦 ZIP 압축 해제 중… (${zi + 1}/${zipFiles.length}) ${zf.name}`,
              sub: `ZIP에서 이미지 ${zipImageCount}장을 찾았습니다`,
            });
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      } catch {
        badZips++;
      }
    }

    if (!files.length) {
      if (noImageZips > 0) toast(`ZIP 안에 가져올 이미지 파일(.jpg/.png/.heic/.heif/.webp)이 없습니다${noImageZips > 1 ? ` (${noImageZips}개 ZIP)` : ''}`, 'error');
      if (backupZips > 0) toast(`T-Log 백업 ZIP${backupZips > 1 ? ` ${backupZips}개` : ''}은 BACKUP & RESTORE에서 복원하세요${firstBackupName && backupZips === 1 ? ` (${firstBackupName})` : ''}`, 'info');
      if (badZips > 0) toast(`ZIP 파일 ${badZips}개를 열 수 없습니다`, 'error');
      if (excluded > 0 && !noImageZips && !backupZips && !badZips) toast(`이미지 파일이 없어 가져올 수 없습니다 (${excluded}개 파일 제외)`, 'error');
      else if (excluded > 0) toast(`이미지·ZIP이 아닌 ${excluded}개 파일은 제외했습니다`, 'info');
      else if (!noImageZips && !backupZips && !badZips) toast('지원되는 이미지 파일(JPG·PNG·HEIC 등)이나 사진 ZIP을 선택해 주세요', 'error');
      setPhase('idle');
      setProgress({ done: 0, total: 0, label: '', sub: '' });
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    if (zipImageCount > 0) toast(`📦 ZIP에서 사진 ${zipImageCount}장을 꺼냈습니다`, 'success');
    if (excluded > 0) toast(`이미지·ZIP이 아닌 ${excluded}개 파일은 제외했습니다`, 'info');
    if (zipInnerSkipped > 0) toast(`ZIP 안의 이미지가 아닌 ${zipInnerSkipped}개 항목은 제외했습니다`, 'info');
    if (backupZips > 0) toast(`T-Log 백업 ZIP${backupZips > 1 ? ` ${backupZips}개` : ''}은 BACKUP & RESTORE에서 복원하세요`, 'info');
    if (badZips > 0) toast(`ZIP 파일 ${badZips}개를 열 수 없습니다`, 'error');

    setTotalFiles(files.length);
    setProgress({ done: 0, total: files.length, label: '사진 분석 준비 중…', sub: '' });

    const existingHashes = new Set((await db.photos.toArray()).map((p) => p.hash));
    const batchHashes = new Set<string>();
    const results: (PendingPhoto | undefined)[] = new Array(files.length);
    let cursor = 0;
    let done = 0;
    const updateEvery = Math.max(1, Math.min(20, Math.floor(files.length / 30) || 1));
    const ZERO = new Uint8Array(32);

    const worker = async () => {
      while (cursor < files.length) {
        const myIdx = cursor++;
        const file = files[myIdx];
        try {
          const a = await analyzeFile(file);
          const dupInBatch = batchHashes.has(a.hash);
          batchHashes.add(a.hash);
          const dupInDb = existingHashes.has(a.hash);
          results[myIdx] = {
            id: `pend-${myIdx}-${Date.now()}`,
            file,
            name: file.name,
            size: file.size,
            mime: file.type || 'image/jpeg',
            hash: a.hash,
            isHeic: a.isHeic || isHeicFile(file),
            heicConvertFailed: a.heicConvertFailed,
            thumb: a.thumb,
            thumbMime: a.thumbMime,
            previewBlob: a.previewBlob,
            width: a.width,
            height: a.height,
            takenAt: a.takenAt,
            takenDate: a.takenDate,
            dateSource: a.dateSource,
            lat: a.lat,
            lng: a.lng,
            gpsSource: a.lat !== null ? 'exif' : 'none',
            countryCode: a.countryCode,
            countryName: a.countryName,
            city: a.city,
            camera: a.camera,
            duplicateInBatch: dupInBatch,
            duplicateInDb: dupInDb,
          };
        } catch (e) {
          const h = new Uint8Array(32);
          h[0] = myIdx % 251;
          h[1] = 0xee;
          results[myIdx] = {
            id: `pend-${myIdx}-${Date.now()}`,
            file,
            name: file.name,
            size: file.size,
            mime: file.type || 'application/octet-stream',
            hash: 'err-' + myIdx + '-' + file.size + '-' + h[0],
            isHeic: isHeicFile(file),
            heicConvertFailed: true,
            thumb: placeholderThumbBlob(),
            thumbMime: 'image/svg+xml',
            previewBlob: null,
            width: 0,
            height: 0,
            takenAt: null,
            takenDate: '',
            dateSource: 'none',
            lat: null,
            lng: null,
            gpsSource: 'none',
            countryCode: null,
            countryName: null,
            city: null,
            camera: null,
            duplicateInBatch: false,
            duplicateInDb: false,
            error: (e as Error).message || '파일을 분석하지 못했습니다',
          };
        }
        void ZERO;
        done++;
        if (done % updateEvery === 0 || done === files.length) {
          const snapshot = results.slice(0, files.length).filter(Boolean) as PendingPhoto[];
          setItems(snapshot);
          setProgress({ done, total: files.length, label: `EXIF·위치 분석 및 썸네일 생성 중… ${done} / ${files.length}`, sub: '' });
        }
        // yield to the UI thread
        await new Promise((r) => setTimeout(r, 0));
      }
    };

    const conc = Math.min(4, files.length);
    await Promise.all(Array.from({ length: conc }, () => worker()));

    const finalItems = results.filter(Boolean) as PendingPhoto[];
    // deterministic duplicate flag: keep the first file in selection order, flag later copies
    const seenHashes = new Set<string>();
    for (const it of finalItems) {
      if (it.error) continue;
      if (seenHashes.has(it.hash)) it.duplicateInBatch = true;
      else {
        it.duplicateInBatch = false;
        seenHashes.add(it.hash);
      }
    }
    setItems([...finalItems]);
    setPhase('ready');
    setProgress({ done: files.length, total: files.length, label: '', sub: '' });

    try {
      const est = await getStorageInfo();
      const totalBytes = finalItems.reduce((a, i) => a + i.size, 0);
      if (est.supported && est.quota > 0 && est.usage + totalBytes > est.quota * 0.9) {
        setQuotaWarn(`저장 공간이 부족할 수 있습니다. 예상 추가 용량 ${fmtBytes(totalBytes)} · 남은 공간 ${fmtBytes(Math.max(0, est.quota - est.usage))}. 일부만 가져오거나 BACKUP에서 정리 후 다시 시도하세요.`);
      }
    } catch {
      /* ignore */
    }
  };

  const resetAll = () => {
    setPhase('idle');
    setItems([]);
    setImportResult(null);
    setProgress({ done: 0, total: 0, label: '', sub: '' });
    setQuotaWarn('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const removePending = (id: string) => {
    const next = recomputeBatchDuplicates(items.filter((it) => it.id !== id));
    if (!next.length) {
      resetAll();
      toast('목록을 모두 비웠습니다', 'info');
      return;
    }
    setItems(next);
    toast('사진 1장을 목록에서 뺐습니다', 'info');
  };

  const clearAllPending = () => {
    const n = items.length;
    resetAll();
    toast(`선택한 ${n}장을 목록에서 모두 비웠습니다`, 'info');
  };

  const applyManual = () => {
    if (!manualId) return;
    const lat = mLat.trim() === '' ? null : Number(mLat);
    const lng = mLng.trim() === '' ? null : Number(mLng);
    let patch: Partial<PendingPhoto> = {};
    if (mDate) {
      const d = fromDateStr(mDate);
      patch.takenAt = d.getTime();
      patch.takenDate = toDateStr(d);
      patch.dateSource = 'manual';
    }
    if (mCity.trim()) {
      const c = findCityByName(mCity);
      if (c) {
        patch = { ...patch, lat: c.lat, lng: c.lng, gpsSource: 'manual', countryCode: c.country, countryName: koreanCountryName(c.country), city: c.name };
      } else if (lat !== null && lng !== null && isFinite(lat) && isFinite(lng)) {
        const est = estimatePlace(lat, lng);
        patch = { ...patch, lat, lng, gpsSource: 'manual', countryCode: est.countryCode, countryName: est.countryName, city: mCity.trim() };
      } else {
        patch = { ...patch, city: mCity.trim() };
      }
    } else if (lat !== null && lng !== null && isFinite(lat) && isFinite(lng)) {
      const est = estimatePlace(lat, lng);
      patch = { ...patch, lat, lng, gpsSource: 'manual', countryCode: est.countryCode, countryName: est.countryName, city: est.city };
    } else if (mCity.trim() === '' && mLat.trim() === '' && mLng.trim() === '') {
      // keep
    }
    setItems((prev) => prev.map((it) => (it.id === manualId ? { ...it, ...patch } : it)));
    setManualId(null);
    toast('사진 정보를 수정했습니다', 'success');
  };

  const applyBulk = () => {
    if (!bulkDate && !bulkCity.trim()) {
      toast('일괄 적용할 날짜나 도시를 입력해 주세요', 'error');
      return;
    }
    const city = bulkCity.trim() ? findCityByName(bulkCity) : null;
    let changed = 0;
    setItems((prev) =>
      prev.map((it) => {
        if (it.error) return it;
        const patch: Partial<PendingPhoto> = {};
        if (bulkDate && it.dateSource === 'none') {
          const d = fromDateStr(bulkDate);
          patch.takenAt = d.getTime();
          patch.takenDate = toDateStr(d);
          patch.dateSource = 'manual';
        }
        if (bulkCity.trim() && it.lat === null) {
          if (city) {
            patch.lat = city.lat;
            patch.lng = city.lng;
            patch.gpsSource = 'manual';
            patch.countryCode = city.country;
            patch.countryName = koreanCountryName(city.country);
            patch.city = city.name;
          } else {
            patch.city = bulkCity.trim();
          }
        }
        if (Object.keys(patch).length) changed++;
        return Object.keys(patch).length ? { ...it, ...patch } : it;
      }),
    );
    setBulkDate('');
    setBulkCity('');
    toast(changed ? `${changed}장에 일괄 적용했습니다` : '적용할 사진이 없습니다', changed ? 'success' : 'info');
  };

  const runImport = async () => {
    if (!toImport.length) {
      toast('가져올 사진이 없습니다', 'error');
      return;
    }
    setPhase('importing');
    const total = toImport.length;
    setProgress({ done: 0, total, label: '사진을 저장하는 중…', sub: '' });
    let added = 0;
    let failed = 0;
    const pickedTrip = trips.find((t) => t.id === defaultTripId) || null;
    let firstNewId: string | null = null;
    const CHUNK = 40;
    for (let i = 0; i < toImport.length; i += CHUNK) {
      const chunk = toImport.slice(i, i + CHUNK);
      const rows: Photo[] = [];
      for (const it of chunk) {
        try {
          const takenAt = it.takenAt ?? it.file.lastModified ?? Date.now();
          const dateSource = it.takenAt !== null ? it.dateSource : 'file';
          const row: Photo = {
            id: uid(),
            hash: it.hash,
            name: it.name,
            size: it.size,
            mime: it.mime,
            blob: it.file,
            preview: it.previewBlob || null,
            thumb: it.thumb,
            thumbMime: it.thumbMime,
            width: it.width,
            height: it.height,
            takenAt,
            takenDate: toDateStr(takenAt),
            dateSource: dateSource === 'none' ? 'file' : dateSource,
            lat: it.lat,
            lng: it.lng,
            gpsSource: it.gpsSource,
            countryCode: it.countryCode,
            countryName: it.countryName,
            city: it.city,
            tripId: pickedTrip ? pickedTrip.id : null,
            caption: '',
            isCover: false,
            camera: it.camera,
            heic: it.isHeic,
            addedAt: Date.now(),
          };
          rows.push(row);
          if (!firstNewId) firstNewId = row.id;
        } catch {
          failed++;
        }
      }
      try {
        await db.photos.bulkPut(rows);
        added += rows.length;
      } catch (e) {
        failed += rows.length;
        toast('저장 중 오류: ' + (e as Error).message, 'error');
      }
      setProgress({ done: Math.min(total, i + chunk.length), total, label: `IndexedDB에 저장 중… ${Math.min(total, i + chunk.length)} / ${total}`, sub: '' });
      await new Promise((r) => setTimeout(r, 0));
    }
    if (pickedTrip && firstNewId && !pickedTrip.coverPhotoId) {
      await db.photos.update(firstNewId, { isCover: true });
      await db.trips.update(pickedTrip.id, { coverPhotoId: firstNewId, updatedAt: Date.now() });
    }
    setImportResult({ added, skippedDup: dupMode === 'skip' ? skippedDup : 0, failed });
    setPhase('done');
    setItems([]); // release preview memory
    if (inputRef.current) inputRef.current.value = '';
    toast(`${added}장의 사진을 저장했습니다`, 'success');
  };

  const manualItem = items.find((i) => i.id === manualId) || null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">PHOTO IMPORT</div>
          <h1 className="display">
            사진 가져오기 <em>photo engine</em>
          </h1>
          <p className="page-sub">휴대폰 갤러리에서 사진을 여러 장 고르거나, 사진을 압축한 .zip 파일을 한 번에 선택하세요. ZIP은 브라우저 안에서 자동으로 풀리고, EXIF 촬영 날짜와 GPS 좌표를 읽어 위치·국가를 추정하며 중복 사진은 자동으로 걸러 냅니다.</p>
        </div>
      </div>

      {phase === 'idle' && (
        <>
          <div
            className={`dropzone ${drag ? 'drag' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              handleFiles(e.dataTransfer.files);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            data-testid="dropzone"
            role="button"
            tabIndex={0}
          >
            <div className="dz-ico">
              <Icon name="upload" />
            </div>
            <div className="dz-title">사진이나 ZIP을 한 번에 가져오세요</div>
            <div className="dz-sub">JPG · PNG · HEIC/HEIF · WEBP · ZIP 지원 · 여러 장 동시 선택 · 1,000장 이상 대량 가져오기 최적화</div>
            <div className="mt-16 dz-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg dz-pick-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
                data-testid="pick-btn"
              >
                {'📷 사진 · ZIP 한 번에 선택'}
              </button>
            </div>
            <div className="dz-hint" data-testid="unified-hint">
              {'사진이나 .zip 파일을 한 번에 고르세요 (안드로이드에서 위치가 빠질 땐 .zip 압축 후 선택)'}
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="*/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
            data-testid="file-input"
          />
          <div className="grid-3 mt-24">
            <div className="card card-pad-sm">
              <div className="eyebrow">STEP 1</div>
              <div className="section-title" style={{ fontSize: 17, marginTop: 4 }}>📷 사진·ZIP 자동 해제</div>
              <p className="small muted mt-8">사진은 바로, .zip은 브라우저 안에서 풀어 이미지만 꺼냅니다. 촬영 날짜와 GPS 좌표를 읽어 국가·도시를 오프라인으로 추정합니다. EXIF가 없어도 오류 없이 수동 입력으로 처리됩니다.</p>
            </div>
            <div className="card card-pad-sm">
              <div className="eyebrow coral">STEP 2</div>
              <div className="section-title" style={{ fontSize: 17, marginTop: 4 }}>🔁 중복 탐지</div>
              <p className="small muted mt-8">파일의 SHA-256 해시로 이미 저장된 사진과 이번 선택 안의 중복을 찾아냅니다.</p>
            </div>
            <div className="card card-pad-sm">
              <div className="eyebrow teal">STEP 3</div>
              <div className="section-title" style={{ fontSize: 17, marginTop: 4 }}>💾 IndexedDB 저장</div>
              <p className="small muted mt-8">사진 원본 Blob과 썸네일을 이 기기에 저장합니다. 가져온 뒤 AUTO DISCOVERY로 과거 여행을 찾아 보세요.</p>
            </div>
          </div>
        </>
      )}

      {phase === 'analyzing' && (
        <div className="card" data-testid="analyzing-card">
          <div className="row-between">
            <div>
              <div className="eyebrow">ANALYZING</div>
              <h3 className="section-title" style={{ marginTop: 4 }}>{progress.label || '사진을 분석하는 중…'}</h3>
            </div>
            <div className="display" style={{ fontSize: 30, color: 'var(--sky)' }}>
              {progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%
            </div>
          </div>
          <div className="progress-track mt-16">
            <div className="progress-bar" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%` }} />
          </div>
          <div className="muted small mt-8">
            {progress.sub ? `${progress.sub} · ` : `${progress.done} / ${progress.total}장 · `}대량 사진도 화면이 멈추지 않도록 배치로 처리합니다
          </div>
        </div>
      )}

      {phase === 'ready' && (
        <div className="stack" style={{ gap: 16 }} data-testid="import-preview">
          <div className="card card-pad-sm">
            <div className="row-between">
              <div className="chip-row">
                <span className="chip chip-sky">전체 {items.length}장</span>
                <span className="chip chip-teal">EXIF 날짜 {counts.exif}장</span>
                {counts.manual > 0 && <span className="chip chip-sky">수동 입력 {counts.manual}장</span>}
                <span className="chip chip-emerald">위치 있음 {counts.gps}장</span>
                <span className="chip chip-amber">EXIF 없음 {counts.noexif}장</span>
                <span className="chip chip-coral">중복 {counts.dup}장</span>
                {counts.heic > 0 && <span className="chip chip-violet">HEIC {counts.heic}장</span>}
              </div>
              <div className="row wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn btn-danger btn-sm" onClick={clearAllPending} data-testid="pending-clear-all">
                  <Icon name="trash" /> 전체 비우기
                </button>
              </div>
            </div>
            <div className="progress-track mt-16" style={{ height: 6 }}>
              <div className="progress-bar" style={{ width: '100%' }} />
            </div>
          </div>

          {quotaWarn && (
            <div className="notice notice-danger" data-testid="quota-warning">
              <Icon name="alert" />
              <div>{quotaWarn}</div>
            </div>
          )}

          <div className="card card-pad-sm">
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor="imp-trip">가져온 사진을 여행에 연결 (선택)</label>
                <select id="imp-trip" value={defaultTripId} onChange={(e) => setDefaultTripId(e.target.value)} data-testid="import-trip-select">
                  <option value="">미분류로 두기 (나중에 AUTO DISCOVERY로 정리)</option>
                  {trips.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="imp-dup">중복 사진 처리</label>
                <select id="imp-dup" value={dupMode} onChange={(e) => setDupMode(e.target.value as 'skip' | 'include')} data-testid="import-dup-mode">
                  <option value="skip">중복 {counts.dup}장 제외하고 가져오기 (권장)</option>
                  <option value="include">중복도 포함해서 모두 가져오기</option>
                </select>
              </div>
              <div className="field">
                <label>가져올 사진</label>
                <div style={{ paddingTop: 8 }}>
                  <b style={{ fontSize: 18, color: 'var(--sky)' }}>{toImport.length}장</b>
                  <span className="muted small"> 저장 예정 · 중복 제외 {dupMode === 'skip' ? skippedDup : 0}장 · 오류 {counts.errors}장</span>
                </div>
              </div>
            </div>

            {counts.noexif > 0 && (
              <div className="notice notice-warn mt-16" style={{ flexDirection: 'column' }}>
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <Icon name="alert" />
                  <div style={{ flex: 1 }}>
                    <b>EXIF가 없는 사진이 {counts.noexif}장 있습니다.</b> 아래에서 사진별로 날짜·위치를 입력하거나, 날짜를 모르면 파일 수정 날짜가 ‘파일 날짜’로 저장됩니다 (오류 없음).
                  </div>
                </div>
                <div className="form-grid-3 mt-8" style={{ width: '100%' }}>
                  <div className="field">
                    <label htmlFor="bulk-date">EXIF 없는 사진 일괄 촬영일</label>
                    <input id="bulk-date" type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="bulk-city">EXIF 없는 사진 일괄 도시</label>
                    <input id="bulk-city" type="text" list="imp-city-dl" value={bulkCity} onChange={(e) => setBulkCity(e.target.value)} placeholder="예: 서울" />
                    <datalist id="imp-city-dl">
                      {CITIES.map((c) => (
                        <option key={c.country + c.name} value={c.name} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn btn-amber btn-sm" onClick={applyBulk} type="button" data-testid="bulk-apply">
                      일괄 적용
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="row wrap mt-16">
              <button className="btn btn-primary btn-lg" onClick={runImport} disabled={!toImport.length} data-testid="import-run">
                <Icon name="download" /> {toImport.length}장 가져오기
              </button>
              <span className="muted small">사진 원본은 이 브라우저의 IndexedDB에만 저장됩니다</span>
            </div>
          </div>

          <div className="row wrap">
            {(
              [
                ['all', `전체 ${items.length}`],
                ['exif', `날짜 있음 ${counts.exif + counts.manual}`],
                ['noexif', `EXIF 없음 ${counts.noexif}`],
                ['dup', `중복 ${counts.dup}`],
              ] as [FilterTab, string][]
            ).map(([k, label]) => (
              <button key={k} className={`chip-btn ${filterTab === k ? 'active' : ''}`} onClick={() => { setFilterTab(k); setVisible(PAGE); }}>
                {label}
              </button>
            ))}
          </div>

          <div className="grid-2" style={{ gap: 10 }} data-testid="pending-grid">
            {filtered.slice(0, visible).map((it) => {
              const isDup = it.duplicateInBatch || it.duplicateInDb;
              return (
                <div className="import-card" key={it.id} style={{ opacity: isDup && dupMode === 'skip' ? 0.6 : 1 }} data-testid="pending-item">
                  <div className="import-thumb">
                    <BlobImage source={it.thumb} alt={it.name} />
                  </div>
                  <div className="import-info">
                    <div className="import-name">{it.name}</div>
                    <div className="import-meta">
                      {it.error ? (
                        <span className="chip chip-coral">오류: {it.error}</span>
                      ) : (
                        <>
                          <span className={`chip ${it.dateSource === 'exif' ? 'chip-teal' : it.dateSource === 'manual' ? 'chip-sky' : 'chip-amber'}`}>
                            {it.dateSource === 'exif' ? '📅 ' + fmtDot(it.takenDate) : it.dateSource === 'manual' ? '📅 ' + fmtDot(it.takenDate) + ' (수동)' : '📅 날짜 없음'}
                          </span>
                          {it.lat !== null ? (
                            <span className="chip chip-emerald">
                              📍 {it.countryName || ''} {it.city ? '· ' + it.city : ''}
                            </span>
                          ) : (
                            <span className="chip">📍 위치 없음</span>
                          )}
                          {it.duplicateInDb && <span className="chip chip-coral">이미 저장됨 · 중복</span>}
                          {it.duplicateInBatch && <span className="chip chip-coral">선택 내 중복</span>}
                          {it.isHeic && <span className="chip chip-violet">{it.heicConvertFailed ? 'HEIC 변환 실패(원본 보관)' : 'HEIC 변환됨'}</span>}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="import-actions">
                    {!it.error && (
                      <button
                        className="btn btn-white btn-sm"
                        onClick={() => {
                          setManualId(it.id);
                          setMDate(it.takenDate || '');
                          setMCity(it.city || '');
                          setMLat(it.lat !== null ? String(it.lat) : '');
                          setMLng(it.lng !== null ? String(it.lng) : '');
                        }}
                        data-testid="pending-edit"
                      >
                        <Icon name="edit" /> 수정
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => removePending(it.id)}
                      data-testid="pending-remove"
                      aria-label={`${it.name} 목록에서 빼기`}
                      title="목록에서 빼기"
                    >
                      🗑️ 빼기
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {filtered.length > visible && (
            <div className="load-more">
              <button className="btn btn-white" onClick={() => setVisible((n) => n + PAGE)} data-testid="pending-more">
                더 보기 ({Math.min(filtered.length, visible)} / {filtered.length})
              </button>
            </div>
          )}
          {filtered.length === 0 && <div className="muted small">이 조건에 해당하는 사진이 없습니다.</div>}
        </div>
      )}

      {phase === 'importing' && (
        <div className="card" data-testid="importing-card">
          <div className="eyebrow">SAVING TO INDEXEDDB</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>{progress.label}</h3>
          <div className="progress-track mt-16">
            <div className="progress-bar" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%` }} />
          </div>
          <div className="muted small mt-8">
            {progress.done} / {progress.total}장
          </div>
        </div>
      )}

      {phase === 'done' && importResult && (
        <div className="card" data-testid="import-done" style={{ background: 'linear-gradient(140deg,#f0fdf9,#eef8ff)' }}>
          <div className="row" style={{ alignItems: 'center', gap: 14 }}>
            <div style={{ width: 56, height: 56, borderRadius: 18, background: 'var(--grad-mint)', display: 'grid', placeItems: 'center', color: '#fff', fontSize: 26 }}>✅</div>
            <div>
              <div className="eyebrow teal">IMPORT COMPLETE</div>
              <h3 className="section-title" style={{ marginTop: 4 }}>
                {importResult.added.toLocaleString()}장의 사진을 저장했습니다
              </h3>
            </div>
          </div>
          <div className="chip-row mt-16">
            <span className="chip chip-emerald">저장 완료 {importResult.added}장</span>
            {importResult.skippedDup > 0 && <span className="chip chip-amber">중복 제외 {importResult.skippedDup}장</span>}
            <span className="chip">오류 {importResult.failed}장</span>
          </div>
          <div className="row wrap mt-16">
            <button className="btn btn-coral" onClick={() => navigate('/discovery')} data-testid="go-discovery">
              <Icon name="compass" /> AUTO DISCOVERY로 과거 여행 찾기
            </button>
            <button className="btn btn-primary" onClick={() => navigate('/trips')}>
              <Icon name="image" /> TRIP ALBUM 보기
            </button>
            <button className="btn btn-white" onClick={resetAll} data-testid="import-again">
              <Icon name="upload" /> 사진 더 가져오기
            </button>
          </div>
        </div>
      )}

      {manualItem && (
        <Modal
          title="사진 정보 수동 입력"
          subtitle={manualItem.name}
          onClose={() => setManualId(null)}
          testId="manual-modal"
          footer={
            <>
              <button className="btn btn-white" onClick={() => setManualId(null)}>
                취소
              </button>
              <button className="btn btn-primary" onClick={applyManual} data-testid="manual-save">
                적용
              </button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field">
              <label htmlFor="m-date">촬영 날짜</label>
              <input id="m-date" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-city">도시 (자동 좌표)</label>
              <input id="m-city" type="text" list="m-city-dl" value={mCity} onChange={(e) => setMCity(e.target.value)} placeholder="예: 서울" />
              <datalist id="m-city-dl">
                {CITIES.map((c) => (
                  <option key={c.country + c.name} value={c.name} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="m-lat">위도 (선택)</label>
              <input id="m-lat" type="number" step="0.0001" value={mLat} onChange={(e) => setMLat(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-lng">경도 (선택)</label>
              <input id="m-lng" type="number" step="0.0001" value={mLng} onChange={(e) => setMLng(e.target.value)} />
            </div>
          </div>
          <div className="small muted mt-16">도시를 입력하면 위도·경도가 자동으로 채워지고 국가·도시가 추정됩니다. 날짜를 비우면 가져올 때 파일 수정 날짜가 사용됩니다.</div>
        </Modal>
      )}
    </div>
  );
}
