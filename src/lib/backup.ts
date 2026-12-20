import JSZip from 'jszip';
import { db, TABLE_NAMES, clearAllData, type DataTableName } from '../db/db';
import type { Discovery, Expense, ItineraryItem, KV, Photo, Place, Settings, Story, Trip, TripNote } from '../types';
import { placeholderThumbBlob } from './exif';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../settings';

export const BACKUP_FORMAT = 'tlog-backup';
export const BACKUP_VERSION = 1;

type PhotoMeta = Omit<Photo, 'blob' | 'thumb' | 'preview'> & {
  blobMissing?: boolean;
  hasBlob?: boolean;
  blobFile?: string | null;
  previewFile?: string | null;
  thumbFile?: string | null;
};

export interface BackupData {
  trips: Trip[];
  photos: PhotoMeta[];
  itinerary: ItineraryItem[];
  expenses: Expense[];
  notes: TripNote[];
  places: Place[];
  discoveries: Discovery[];
  stories: Story[];
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  version: number;
  kind: 'json' | 'zip';
  app: 'T-Log';
  exportedAt: number;
  counts: Record<string, number>;
  settings?: Settings;
  data: BackupData;
}

function photoMeta(p: Photo, kind: 'json' | 'zip'): PhotoMeta {
  const { blob, thumb, preview, ...rest } = p;
  return {
    ...rest,
    hasBlob: kind === 'zip' ? true : !p.blobMissing,
    blobMissing: kind === 'json' ? false : undefined,
    blobFile: kind === 'zip' ? `photos/${p.id}.bin` : null,
    previewFile: kind === 'zip' && preview ? `photos/${p.id}.preview.bin` : null,
    thumbFile: kind === 'zip' ? `thumbs/${p.id}.bin` : null,
  };
}

async function collectData(kind: 'json' | 'zip'): Promise<{ manifest: BackupManifest; photoRows: Photo[] }> {
  const [trips, photos, itinerary, expenses, notes, places, discoveries, stories] = await Promise.all([
    db.trips.toArray(),
    db.photos.toArray(),
    db.itinerary.toArray(),
    db.expenses.toArray(),
    db.notes.toArray(),
    db.places.toArray(),
    db.discoveries.toArray(),
    db.stories.toArray(),
  ]);
  const metas = photos.map((p) => photoMeta(p, kind));
  const data: BackupData = { trips, photos: metas, itinerary, expenses, notes, places, discoveries, stories };
  const counts = {
    photos: photos.length,
    photosWithBlob: photos.filter((p) => !p.blobMissing && p.blob && p.blob.size > 0).length,
    trips: trips.length,
    itinerary: itinerary.length,
    expenses: expenses.length,
    notes: notes.length,
    places: places.length,
    stories: stories.length,
  };
  return {
    manifest: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      kind,
      app: 'T-Log',
      exportedAt: Date.now(),
      counts,
      settings: loadSettings(),
      data,
    },
    photoRows: photos,
  };
}

export async function exportJSONBlob(): Promise<{ blob: Blob; manifest: BackupManifest }> {
  const { manifest } = await collectData('json');
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  return { blob, manifest };
}

export async function exportZIPBlob(onProgress?: (pct: number, label: string) => void): Promise<{ blob: Blob; manifest: BackupManifest }> {
  const { manifest, photoRows } = await collectData('zip');
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify(manifest, null, 2));
  const total = photoRows.length * 3 || 1;
  let done = 0;
  for (const p of photoRows) {
    if (p.blob && p.blob.size > 0) zip.file(`photos/${p.id}.bin`, p.blob);
    done++;
    if (p.preview) zip.file(`photos/${p.id}.preview.bin`, p.preview);
    done++;
    zip.file(`thumbs/${p.id}.bin`, p.thumb && p.thumb.size > 0 ? p.thumb : placeholderThumbBlob());
    done++;
    if (onProgress && done % 15 === 0) onProgress(Math.round((done / total) * 60), `사진 ${Math.min(photoRows.length, Math.round(done / 3))}/${photoRows.length} 묶는 중`);
    await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(70, 'ZIP 파일 압축 중…');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) => {
    onProgress?.(70 + Math.round((meta.percent || 0) * 0.3), 'ZIP 파일 압축 중…');
  });
  onProgress?.(100, '완료');
  return { blob, manifest };
}

export interface ValidationSummary {
  trips: number;
  photos: number;
  photosWithBlob: number;
  itinerary: number;
  expenses: number;
  notes: number;
  places: number;
  stories: number;
  totalBytes: number;
}

export interface ValidationResult {
  ok: boolean;
  kind: 'json' | 'zip' | 'unknown';
  fileName: string;
  errors: string[];
  summary: ValidationSummary | null;
  exportedAt: number | null;
  manifest?: BackupManifest;
  zip?: JSZip;
  missingFiles: string[];
}

function isArr(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

function validateManifestShape(raw: unknown): { errors: string[]; manifest?: BackupManifest } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { errors: ['백업 파일이 JSON 객체가 아닙니다.'] };
  const m = raw as Partial<BackupManifest> & Record<string, unknown>;
  if (m.format !== BACKUP_FORMAT) errors.push('T-Log 백업 파일 형식(format)이 아닙니다.');
  if (typeof m.version !== 'number') errors.push('백업 버전(version) 정보가 없습니다.');
  else if (m.version > BACKUP_VERSION) errors.push(`이 백업은 더 새로운 버전(v${m.version})입니다. 이 앱은 v${BACKUP_VERSION}까지 지원합니다.`);
  if (m.kind !== 'json' && m.kind !== 'zip') errors.push('백업 종류(kind)가 json 또는 zip이 아닙니다.');
  const d = m.data as Partial<BackupData> | undefined;
  if (!d || typeof d !== 'object') {
    errors.push('백업 데이터(data)가 없습니다.');
    return { errors };
  }
  for (const t of TABLE_NAMES) {
    if (!isArr((d as Record<string, unknown>)[t])) errors.push(`데이터 테이블 '${t}'가 없거나 배열이 아닙니다.`);
  }
  if (isArr(d.trips)) {
    d.trips.forEach((t, i) => {
      if (!t || typeof t !== 'object' || !(t as Trip).id || !(t as Trip).title || !(t as Trip).startDate) {
        if (errors.length < 12) errors.push(`trips[${i}] 항목에 id/title/startDate가 없습니다.`);
      }
    });
  }
  if (isArr(d.photos)) {
    d.photos.forEach((p, i) => {
      if (!p || typeof p !== 'object' || !(p as PhotoMeta).id || !(p as PhotoMeta).hash) {
        if (errors.length < 12) errors.push(`photos[${i}] 항목에 id/hash가 없습니다.`);
      }
    });
  }
  if (errors.length) return { errors };
  return { errors: [], manifest: m as BackupManifest };
}

export async function validateJSONFile(file: File): Promise<ValidationResult> {
  const base: ValidationResult = { ok: false, kind: 'json', fileName: file.name, errors: [], summary: null, exportedAt: null, missingFiles: [] };
  let raw: unknown;
  try {
    const text = await file.text();
    raw = JSON.parse(text);
  } catch {
    return { ...base, errors: ['JSON을 읽을 수 없습니다. 파일이 손상되었거나 JSON 형식이 아닙니다.'] };
  }
  const { errors, manifest } = validateManifestShape(raw);
  if (errors.length || !manifest) return { ...base, errors };
  const d = manifest.data;
  const summary: ValidationSummary = {
    trips: d.trips.length,
    photos: d.photos.length,
    photosWithBlob: 0,
    itinerary: d.itinerary.length,
    expenses: d.expenses.length,
    notes: d.notes.length,
    places: d.places.length,
    stories: d.stories.length,
    totalBytes: file.size,
  };
  return { ...base, ok: true, summary, exportedAt: manifest.exportedAt || null, manifest };
}

export async function validateZIPFile(file: File): Promise<ValidationResult> {
  const base: ValidationResult = { ok: false, kind: 'zip', fileName: file.name, errors: [], summary: null, exportedAt: null, missingFiles: [] };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    return { ...base, errors: ['ZIP 파일을 열 수 없습니다. 파일이 손상되었거나 ZIP 형식이 아닙니다.'] };
  }
  const entry = zip.file('backup.json');
  if (!entry) return { ...base, errors: ['ZIP 안에 backup.json 매니페스트가 없습니다. T-Log ZIP 백업 파일이 아닙니다.'] };
  let raw: unknown;
  try {
    raw = JSON.parse(await entry.async('string'));
  } catch {
    return { ...base, errors: ['backup.json을 해석할 수 없습니다.'] };
  }
  const { errors, manifest } = validateManifestShape(raw);
  if (errors.length || !manifest) return { ...base, errors };
  if (manifest.kind !== 'zip') return { ...base, errors: ['이 파일은 ZIP 백업(kind: zip)이 아닙니다.'] };
  const missing: string[] = [];
  let withBlob = 0;
  for (const p of manifest.data.photos) {
    if (p.hasBlob !== false && p.blobFile) {
      if (!zip.file(p.blobFile)) missing.push(p.blobFile);
      else withBlob++;
    }
    if (p.thumbFile && !zip.file(p.thumbFile)) missing.push(p.thumbFile);
    if (p.previewFile && !zip.file(p.previewFile)) missing.push(p.previewFile);
  }
  if (missing.length) {
    return {
      ...base,
      errors: [`ZIP에 필요한 파일 ${missing.length}개가 누락되었습니다: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ' …' : ''}`],
      missingFiles: missing,
      manifest,
    };
  }
  const d = manifest.data;
  const summary: ValidationSummary = {
    trips: d.trips.length,
    photos: d.photos.length,
    photosWithBlob: withBlob,
    itinerary: d.itinerary.length,
    expenses: d.expenses.length,
    notes: d.notes.length,
    places: d.places.length,
    stories: d.stories.length,
    totalBytes: file.size,
  };
  return { ...base, ok: true, summary, exportedAt: manifest.exportedAt || null, manifest, zip };
}

export async function validateBackupFile(file: File): Promise<ValidationResult> {
  const isZip = /\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
  const looksJson = /\.json$/i.test(file.name) || file.type === 'application/json';
  if (isZip) return validateZIPFile(file);
  if (looksJson) return validateJSONFile(file);
  // sniff
  const head = await file.slice(0, 4).arrayBuffer();
  const bytes = new Uint8Array(head);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return validateZIPFile(file);
  return validateJSONFile(file);
}

export type RestoreMode = 'replace' | 'merge';

export async function restoreBackup(
  v: ValidationResult,
  mode: RestoreMode,
  onProgress?: (label: string) => void,
): Promise<{ photos: number; trips: number; skipped: number }> {
  if (!v.ok || !v.manifest) throw new Error('검증되지 않은 백업 파일은 복원할 수 없습니다.');
  const d = v.manifest.data;
  onProgress?.('복원 데이터 준비 중…');

  const photos: Photo[] = [];
  let skippedPhotos = 0;
  const existingPhotos = mode === 'merge' ? await db.photos.toArray() : [];
  const existingIds = new Set(existingPhotos.map((p) => p.id));
  const existingHashes = new Set(existingPhotos.map((p) => p.hash));

  for (let i = 0; i < d.photos.length; i++) {
    const meta = d.photos[i];
    if (mode === 'merge' && (existingIds.has(meta.id) || existingHashes.has(meta.hash))) {
      skippedPhotos++;
      continue;
    }
    const { blobFile, previewFile, thumbFile, hasBlob, blobMissing, ...rest } = meta;
    let blob: Blob;
    let preview: Blob | null = null;
    let thumb: Blob;
    let missing = false;
    if (v.kind === 'zip' && v.zip && blobFile && v.zip.file(blobFile)) {
      blob = await v.zip.file(blobFile)!.async('blob');
      if (previewFile && v.zip.file(previewFile)) preview = await v.zip.file(previewFile)!.async('blob');
      if (thumbFile && v.zip.file(thumbFile)) thumb = await v.zip.file(thumbFile)!.async('blob');
      else thumb = placeholderThumbBlob();
    } else {
      missing = true;
      blob = new Blob([]);
      thumb = placeholderThumbBlob();
    }
    const photo: Photo = {
      ...(rest as Omit<Photo, 'blob' | 'thumb' | 'preview'>),
      blob,
      preview,
      thumb,
      thumbMime: missing ? 'image/svg+xml' : (rest.thumbMime || 'image/jpeg'),
      blobMissing: missing ? true : undefined,
      heic: !!rest.heic,
      caption: rest.caption || '',
      tripId: rest.tripId ?? null,
      countryCode: rest.countryCode ?? null,
      countryName: rest.countryName ?? null,
      city: rest.city ?? null,
      lat: typeof rest.lat === 'number' ? rest.lat : null,
      lng: typeof rest.lng === 'number' ? rest.lng : null,
      camera: rest.camera ?? null,
      isCover: !!rest.isCover,
    };
    photos.push(photo);
    if (i % 25 === 0) {
      onProgress?.(`사진 복원 중… ${i + 1}/${d.photos.length}`);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const enrichTrip = (t: Trip): Trip => ({
    ...t,
    cities: Array.isArray(t.cities) ? t.cities : [],
    tags: Array.isArray(t.tags) ? t.tags : [],
    checklist: Array.isArray(t.checklist) ? t.checklist : [],
    companions: t.companions || '',
    lodgingNote: t.lodgingNote || '',
    flightNote: t.flightNote || '',
    summary: t.summary || '',
    coverPhotoId: t.coverPhotoId ?? null,
    budget: typeof t.budget === 'number' ? t.budget : null,
    lat: typeof t.lat === 'number' ? t.lat : null,
    lng: typeof t.lng === 'number' ? t.lng : null,
    source: t.source || 'manual',
    status: t.status || 'past',
    createdAt: t.createdAt || Date.now(),
    updatedAt: t.updatedAt || Date.now(),
  });

  const trips = d.trips.map(enrichTrip);
  const itinerary = d.itinerary.map((i) => ({ ...i, time: i.time || '', note: i.note || '', type: i.type || 'other', order: i.order ?? 0 }));
  const expenses = d.expenses.map((e) => ({ ...e, note: e.note || '', krwAmount: typeof e.krwAmount === 'number' ? e.krwAmount : null, currency: e.currency || 'KRW' }));
  const notes = d.notes.map((n) => ({ ...n, date: n.date || '', title: n.title || '', body: n.body || '', createdAt: n.createdAt || Date.now(), updatedAt: n.updatedAt || Date.now() }));
  const places = d.places.map((p) => ({ ...p, city: p.city || '', note: p.note || '', createdAt: p.createdAt || Date.now() }));
  const discoveries = d.discoveries.map((x) => ({ ...x, tripId: x.tripId ?? null, cities: x.cities || [], photoIds: x.photoIds || [], reasons: x.reasons || [] }));
  const stories = d.stories.map((s) => ({ ...s, tripId: s.tripId ?? null, engine: s.engine || 'local', createdAt: s.createdAt || Date.now() }));

  onProgress?.('데이터베이스에 기록 중…');
  if (mode === 'replace') {
    await clearAllData();
    await db.transaction(
      'rw',
      [db.photos, db.trips, db.itinerary, db.expenses, db.notes, db.places, db.discoveries, db.stories],
      async () => {
        await db.trips.bulkPut(trips);
        await db.photos.bulkPut(photos);
        await db.itinerary.bulkPut(itinerary);
        await db.expenses.bulkPut(expenses);
        await db.notes.bulkPut(notes);
        await db.places.bulkPut(places);
        await db.discoveries.bulkPut(discoveries);
        await db.stories.bulkPut(stories);
      },
    );
    if (v.manifest.settings) {
      saveSettings({ ...DEFAULT_SETTINGS, ...v.manifest.settings });
    }
    return { photos: photos.length, trips: trips.length, skipped: skippedPhotos };
  }

  // merge: keep existing, add only records whose id does not exist yet
  const existingTripIds = new Set((await db.trips.toArray()).map((t) => t.id));
  const existingItIds = new Set((await db.itinerary.toArray()).map((i) => i.id));
  const existingExIds = new Set((await db.expenses.toArray()).map((e) => e.id));
  const existingNoteIds = new Set((await db.notes.toArray()).map((n) => n.id));
  const existingPlaceIds = new Set((await db.places.toArray()).map((p) => p.id));
  const existingDiscIds = new Set((await db.discoveries.toArray()).map((d) => d.id));
  const existingStoryIds = new Set((await db.stories.toArray()).map((s) => s.id));
  await db.transaction(
    'rw',
    [db.photos, db.trips, db.itinerary, db.expenses, db.notes, db.places, db.discoveries, db.stories],
    async () => {
      await db.trips.bulkPut(trips.filter((t) => !existingTripIds.has(t.id)));
      await db.photos.bulkPut(photos);
      await db.itinerary.bulkPut(itinerary.filter((i) => !existingItIds.has(i.id)));
      await db.expenses.bulkPut(expenses.filter((e) => !existingExIds.has(e.id)));
      await db.notes.bulkPut(notes.filter((n) => !existingNoteIds.has(n.id)));
      await db.places.bulkPut(places.filter((p) => !existingPlaceIds.has(p.id)));
      await db.discoveries.bulkPut(discoveries.filter((x) => !existingDiscIds.has(x.id)));
      await db.stories.bulkPut(stories.filter((s) => !existingStoryIds.has(s.id)));
    },
  );
  return { photos: photos.length, trips: trips.filter((t) => !existingTripIds.has(t.id)).length, skipped: skippedPhotos };
}

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function backupFileName(kind: 'json' | 'zip'): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  return `t-log-backup-${stamp}.${kind}`;
}

export async function getStorageInfo(): Promise<{ supported: boolean; usage: number; quota: number; pct: number; persisted: boolean | null }> {
  try {
    if (!navigator.storage || !navigator.storage.estimate) return { supported: false, usage: 0, quota: 0, pct: 0, persisted: null };
    const est = await navigator.storage.estimate();
    const usage = est.usage || 0;
    const quota = est.quota || 0;
    let persisted: boolean | null = null;
    try {
      if (navigator.storage.persisted) persisted = await navigator.storage.persisted();
    } catch {
      /* noop */
    }
    return { supported: true, usage, quota, pct: quota ? (usage / quota) * 100 : 0, persisted };
  } catch {
    return { supported: false, usage: 0, quota: 0, pct: 0, persisted: null };
  }
}

export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    /* noop */
  }
  return null;
}

export function fmtBytes(bytes: number): string {
  if (!isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export type { DataTableName, KV };
