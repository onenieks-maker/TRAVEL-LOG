import Dexie, { type Table } from 'dexie';
import type {
  Discovery,
  Expense,
  ItineraryItem,
  KV,
  Photo,
  Place,
  Story,
  Trip,
  TripNote,
} from '../types';

export class TLogDB extends Dexie {
  photos!: Table<Photo, string>;
  trips!: Table<Trip, string>;
  itinerary!: Table<ItineraryItem, string>;
  expenses!: Table<Expense, string>;
  notes!: Table<TripNote, string>;
  places!: Table<Place, string>;
  discoveries!: Table<Discovery, string>;
  stories!: Table<Story, string>;
  kv!: Table<KV, string>;

  constructor() {
    super('tlog-db');
    this.version(1).stores({
      photos: 'id, hash, tripId, takenDate, takenAt, countryCode, addedAt',
      trips: 'id, startDate, endDate, status, createdAt',
      itinerary: 'id, tripId, date, order',
      expenses: 'id, tripId, date, category',
      notes: 'id, tripId, createdAt',
      places: 'id, tripId, name',
      discoveries: 'id, status, startDate',
      stories: 'id, tripId, type, createdAt',
      kv: 'key',
    });
  }
}

export const db = new TLogDB();

export const uid = (): string => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
};

export const TABLE_NAMES = [
  'photos',
  'trips',
  'itinerary',
  'expenses',
  'notes',
  'places',
  'discoveries',
  'stories',
] as const;

export type DataTableName = (typeof TABLE_NAMES)[number];

export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [db.photos, db.trips, db.itinerary, db.expenses, db.notes, db.places, db.discoveries, db.stories, db.kv],
    async () => {
      await Promise.all([
        db.photos.clear(),
        db.trips.clear(),
        db.itinerary.clear(),
        db.expenses.clear(),
        db.notes.clear(),
        db.places.clear(),
        db.discoveries.clear(),
        db.stories.clear(),
        db.kv.clear(),
      ]);
    },
  );
}
