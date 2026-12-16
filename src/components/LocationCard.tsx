import { Edit3, Navigation, Pin, Trash2 } from 'lucide-react';
import {
  bearingToCardinal,
  calculateBearingDegrees,
  calculateHaversineMeters,
  formatDistance,
  type LatLng,
  type SavedLocation,
} from '../types/location';

interface LocationCardProps {
  location: SavedLocation;
  currentPosition: LatLng | null;
  unit: 'metric' | 'imperial';
  isSelected: boolean;
  isNavigating: boolean;
  onSelect: (loc: SavedLocation) => void;
  onNavigate: (loc: SavedLocation) => void;
  onEdit: (loc: SavedLocation) => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onSelectTag: (tag: string) => void;
}

function formatDateLabel(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return `Today ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function LocationCard({
  location,
  currentPosition,
  unit,
  isSelected,
  isNavigating,
  onSelect,
  onNavigate,
  onEdit,
  onTogglePin,
  onDelete,
  onSelectTag,
}: LocationCardProps) {
  const meters = currentPosition
    ? calculateHaversineMeters(currentPosition, { lat: location.lat, lng: location.lng })
    : null;
  const bearing = currentPosition
    ? calculateBearingDegrees(currentPosition, { lat: location.lat, lng: location.lng })
    : null;

  return (
    <article
      onClick={() => onNavigate(location)}
      className={`group rounded-xl border p-3.5 transition-colors cursor-pointer ${
        isNavigating
          ? 'bg-teal-50/50 border-teal-300'
          : isSelected
            ? 'bg-white border-slate-400'
            : 'bg-white border-slate-200 hover:border-teal-300'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNavigate(location);
          }}
          className="text-left min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30 rounded-md"
        >
          <h3 className="font-display text-sm font-semibold text-slate-900 group-hover:text-teal-800 truncate transition-colors">
            {location.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums">
            <span>{formatDateLabel(location.createdAt)}</span>
            {meters !== null && bearing !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">
                  {formatDistance(meters, unit)} {bearingToCardinal(bearing)}
                </span>
              </>
            )}
            {location.isPinned && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">Pinned</span>
              </>
            )}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(location.id);
            }}
            title={location.isPinned ? 'Unpin from remembered spots' : 'Pin spot'}
            aria-label={location.isPinned ? 'Unpin spot' : 'Pin spot'}
            className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors ${
              location.isPinned
                ? 'text-amber-600 bg-amber-50 hover:bg-amber-100'
                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(location);
            }}
            title="Edit tags and notes"
            aria-label="Edit tags and notes"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(location.id);
            }}
            title="Delete from history"
            aria-label="Delete from history"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {location.address && (
        <p className="mt-1.5 text-xs text-slate-600 truncate">{location.address}</p>
      )}

      {location.notes && (
        <p className="mt-1.5 text-xs text-slate-700 line-clamp-2 leading-relaxed">
          {location.notes}
        </p>
      )}

      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 text-xs">
          {location.tags.length > 0 ? (
            location.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTag(tag);
                }}
                className="text-slate-600 hover:text-teal-800 hover:underline font-medium whitespace-nowrap"
              >
                #{tag}
              </button>
            ))
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit(location);
              }}
              className="text-slate-400 hover:text-slate-700 whitespace-nowrap"
            >
              + Add tag or note
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNavigate(location);
          }}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            isNavigating
              ? 'bg-teal-800 text-white'
              : 'bg-teal-700 hover:bg-teal-800 text-white'
          }`}
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>{isNavigating ? 'Navigating' : 'Navigate'}</span>
        </button>
      </div>
    </article>
  );
}
