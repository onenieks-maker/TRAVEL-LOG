import { useNavigate } from 'react-router-dom';
import type { Photo, Trip } from '../types';
import { BlobImage } from './BlobImage';
import { flagEmoji } from '../lib/geo';
import { fmtDuration, fmtRange } from '../lib/format';
import { gradFor } from '../lib/palette';

export function coverPhotoOf(trip: Trip, photos: Photo[]): Photo | undefined {
  return (
    photos.find((p) => p.id === trip.coverPhotoId) ||
    photos.find((p) => p.tripId === trip.id && p.isCover) ||
    photos.find((p) => p.tripId === trip.id)
  );
}

export default function TripCard({ trip, photos }: { trip: Trip; photos: Photo[] }) {
  const navigate = useNavigate();
  const cover = coverPhotoOf(trip, photos);
  const count = photos.filter((p) => p.tripId === trip.id).length;
  const flag = trip.countryCode ? flagEmoji(trip.countryCode) : '🏳️';
  return (
    <button type="button" className="trip-card" onClick={() => navigate(`/trips/${trip.id}`)} data-testid={`trip-card-${trip.id}`}>
      <div className="trip-card-cover" style={{ background: gradFor(trip.countryCode || trip.title) }}>
        <BlobImage source={cover?.thumb} alt={trip.title} fallback="🌍" />
        <span className="tc-country">
          {flag} {trip.countryName || '미지정'}
          {trip.status === 'upcoming' ? ' · 예정' : ''}
        </span>
        <span className="tc-title">{trip.title}</span>
      </div>
      <div className="trip-card-body">
        <span className="tcb-date">
          {fmtRange(trip.startDate, trip.endDate)} · {fmtDuration(trip.startDate, trip.endDate)}
        </span>
        <span className="tcb-cities">
          {trip.cities.length ? trip.cities.join(', ') : `사진 ${count}장`}
        </span>
      </div>
    </button>
  );
}
