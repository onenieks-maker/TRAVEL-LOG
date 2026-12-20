import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { Discovery, Expense, ItineraryItem, Photo, Place, Story, Trip, TripNote } from '../types';

export function useTrips(): Trip[] {
  return useLiveQuery(() => db.trips.toArray(), [], [] as Trip[]) || [];
}
export function usePhotos(): Photo[] {
  return useLiveQuery(() => db.photos.toArray(), [], [] as Photo[]) || [];
}
export function useItinerary(): ItineraryItem[] {
  return useLiveQuery(() => db.itinerary.toArray(), [], [] as ItineraryItem[]) || [];
}
export function useExpenses(): Expense[] {
  return useLiveQuery(() => db.expenses.toArray(), [], [] as Expense[]) || [];
}
export function useNotes(): TripNote[] {
  return useLiveQuery(() => db.notes.toArray(), [], [] as TripNote[]) || [];
}
export function usePlaces(): Place[] {
  return useLiveQuery(() => db.places.toArray(), [], [] as Place[]) || [];
}
export function useDiscoveries(): Discovery[] {
  return useLiveQuery(() => db.discoveries.toArray(), [], [] as Discovery[]) || [];
}
export function useStories(): Story[] {
  return useLiveQuery(() => db.stories.toArray(), [], [] as Story[]) || [];
}
export function useTrip(id: string | undefined): Trip | undefined | null {
  return useLiveQuery(async () => {
    if (!id) return null;
    return (await db.trips.get(id)) || null;
  }, [id]);
}

export interface ArchiveData {
  trips: Trip[];
  photos: Photo[];
  itinerary: ItineraryItem[];
  expenses: Expense[];
  notes: TripNote[];
  places: Place[];
  discoveries: Discovery[];
  stories: Story[];
}

export function useArchive(): ArchiveData {
  return {
    trips: useTrips(),
    photos: usePhotos(),
    itinerary: useItinerary(),
    expenses: useExpenses(),
    notes: useNotes(),
    places: usePlaces(),
    discoveries: useDiscoveries(),
    stories: useStories(),
  };
}
