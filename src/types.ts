export type DateSource = 'exif' | 'filename' | 'file' | 'manual';
export type GpsSource = 'exif' | 'manual' | 'none';

export interface Photo {
  id: string;
  hash: string;
  name: string;
  size: number;
  mime: string;
  /** original file blob (HEIC stays HEIC; preview holds converted JPEG when applicable) */
  blob: Blob;
  /** converted displayable image for HEIC (or equals blob) */
  preview?: Blob | null;
  /** small thumbnail blob used in grids */
  thumb: Blob;
  thumbMime: string;
  width: number;
  height: number;
  takenAt: number; // epoch ms
  takenDate: string; // local YYYY-MM-DD
  dateSource: DateSource;
  lat: number | null;
  lng: number | null;
  gpsSource: GpsSource;
  countryCode: string | null; // ISO alpha-2
  countryName: string | null; // Korean name
  city: string | null;
  /** 역지오코딩/검색으로 보강한 상세 지명 (예: 경기도 용인시 수지구 동천동). 기존 데이터에는 없을 수 있음 */
  placeName?: string | null;
  tripId: string | null;
  caption: string;
  isCover: boolean;
  camera: string | null;
  heic: boolean;
  /** true when restored from a metadata-only JSON backup (no original blob) */
  blobMissing?: boolean;
  addedAt: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export type TripStatus = 'past' | 'upcoming';

export interface Trip {
  id: string;
  title: string;
  countryCode: string | null;
  countryName: string;
  cities: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string;
  coverPhotoId: string | null;
  summary: string;
  status: TripStatus;
  source: 'manual' | 'discovery';
  tags: string[];
  companions: string;
  lodgingNote: string;
  flightNote: string;
  budget: number | null; // planned budget in KRW
  lat: number | null;
  lng: number | null;
  checklist: ChecklistItem[];
  createdAt: number;
  updatedAt: number;
}

export type ItineraryType = 'activity' | 'food' | 'move' | 'stay' | 'flight' | 'other';

export interface ItineraryItem {
  id: string;
  tripId: string;
  date: string;
  time: string;
  title: string;
  note: string;
  type: ItineraryType;
  order: number;
}

export type ExpenseCategory = '식비' | '교통' | '숙박' | '항공' | '입장료' | '쇼핑' | '기타';

export interface Expense {
  id: string;
  tripId: string;
  date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  currency: string;
  /** KRW converted amount. null when currency is KRW (use amount) */
  krwAmount: number | null;
  note: string;
  createdAt: number;
}

export interface TripNote {
  id: string;
  tripId: string;
  date: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface Place {
  id: string;
  tripId: string;
  name: string;
  lat: number;
  lng: number;
  city: string;
  note: string;
  createdAt: number;
}

export interface Discovery {
  id: string;
  title: string;
  countryCode: string | null;
  countryName: string;
  cities: string[];
  startDate: string;
  endDate: string;
  photoIds: string[];
  centroidLat: number | null;
  centroidLng: number | null;
  distanceFromHomeKm: number | null;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  status: 'pending' | 'approved' | 'dismissed';
  tripId: string | null;
  createdAt: number;
}

export type StoryType = 'summary' | 'daily' | 'family' | 'essay' | 'sns';

export interface Story {
  id: string;
  tripId: string | null;
  tripTitle: string;
  type: StoryType;
  title: string;
  body: string;
  engine: 'local' | 'ai' | 'local-fallback';
  createdAt: number;
}

export interface KV {
  key: string;
  value: unknown;
}

export interface Settings {
  lang: 'ko';
  proxyUrl: string;
  ownerName: string;
  passportNo: string;
  passportIssued: string;
  onboarded?: boolean;
}

export interface GeoInfo {
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
}

export interface PendingPhoto {
  id: string;
  file: File;
  name: string;
  size: number;
  mime: string;
  hash: string;
  isHeic: boolean;
  heicConvertFailed: boolean;
  thumb: Blob;
  thumbMime: string;
  thumbUrl?: string;
  previewBlob?: Blob | null;
  width: number;
  height: number;
  takenAt: number | null;
  takenDate: string;
  dateSource: DateSource | 'none';
  lat: number | null;
  lng: number | null;
  gpsSource: GpsSource;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  /** 역지오코딩으로 보강한 상세 지명 */
  placeName?: string | null;
  camera: string | null;
  /** GPSLatitude 태그는 있는데 OS가 0/0으로 값만 가린 사진 */
  gpsRedactedByOs?: boolean;
  /** 0바이트·읽기 시간 초과로 원본 File을 읽지 못한 경우의 짧은 진단 문구 */
  readError?: string | null;
  duplicateInBatch: boolean;
  duplicateInDb: boolean;
  error?: string;
}
