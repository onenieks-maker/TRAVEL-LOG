import { db } from '../db/db';
import type { Photo } from '../types';

function byTakenAt(a: Photo, b: Photo): number {
  return (a.takenAt || Number.MAX_SAFE_INTEGER) - (b.takenAt || Number.MAX_SAFE_INTEGER);
}

/** Pick a stable next cover for a trip: keep the current cover if it still exists, else first remaining photo. */
function nextCoverId(tripCoverId: string | null, remaining: Photo[]): string | null {
  const sorted = [...remaining].sort(byTakenAt);
  if (tripCoverId && sorted.some((p) => p.id === tripCoverId)) return tripCoverId;
  const flagged = sorted.find((p) => p.isCover);
  return flagged ? flagged.id : sorted[0] ? sorted[0].id : null;
}

/** Normalize isCover flags + trip.coverPhotoId for one trip after photos changed. */
async function repairTripCover(tripId: string): Promise<boolean> {
  const trip = await db.trips.get(tripId);
  if (!trip) return false;
  const remaining = await db.photos.where('tripId').equals(tripId).toArray();
  const coverId = nextCoverId(trip.coverPhotoId, remaining);
  for (const p of remaining) {
    const should = p.id === coverId;
    if (!!p.isCover !== should) await db.photos.update(p.id, { isCover: should });
  }
  if ((trip.coverPhotoId ?? null) !== (coverId ?? null)) {
    await db.trips.update(tripId, { coverPhotoId: coverId, updatedAt: Date.now() });
    return true;
  }
  return false;
}

/** Permanently remove photos from IndexedDB and repair trip covers + discovery references. */
export async function deletePhotosPermanently(ids: string[]): Promise<{ deleted: number }> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { deleted: 0 };
  const idSet = new Set(unique);
  await db.transaction('rw', [db.photos, db.trips, db.discoveries], async () => {
    const targets = await db.photos.where('id').anyOf(unique).toArray();
    const affectedTrips = new Set<string>();
    for (const p of targets) if (p.tripId) affectedTrips.add(p.tripId);
    // a trip might point to a deleted photo as its cover even if the photo's tripId differs
    const trips = await db.trips.toArray();
    for (const t of trips) if (t.coverPhotoId && idSet.has(t.coverPhotoId)) affectedTrips.add(t.id);
    await db.photos.bulkDelete(targets.map((p) => p.id));
    for (const tid of affectedTrips) await repairTripCover(tid);
    // keep AUTO DISCOVERY candidates consistent with the photos that remain
    const discoveries = await db.discoveries.toArray();
    for (const d of discoveries) {
      if (d.photoIds && d.photoIds.some((pid) => idSet.has(pid))) {
        const left = d.photoIds.filter((pid) => !idSet.has(pid));
        if (d.status === 'pending' && left.length === 0) await db.discoveries.delete(d.id);
        else await db.discoveries.update(d.id, { photoIds: left });
      }
    }
  });
  return { deleted: unique.length };
}

/** Remove photos from a trip album without deleting the originals (moves them to 미분류). */
export async function detachPhotosFromTrip(ids: string[], tripId: string): Promise<{ detached: number }> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { detached: 0 };
  await db.transaction('rw', [db.photos, db.trips], async () => {
    const targets = await db.photos.where('id').anyOf(unique).toArray();
    for (const p of targets) {
      if (p.tripId === tripId) await db.photos.update(p.id, { tripId: null, isCover: false });
      else await db.photos.update(p.id, { isCover: false });
    }
    await repairTripCover(tripId);
  });
  return { detached: unique.length };
}
