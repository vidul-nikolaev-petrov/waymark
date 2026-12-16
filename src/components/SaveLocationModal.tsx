import { useEffect, useState } from 'react';
import { LocateFixed, MapPin, Pin, X } from 'lucide-react';
import { formatCoordinates, LOCATION_LIMITS, type LatLng } from '../types/location';
import { TagEditor } from './TagEditor';

interface SaveLocationModalProps {
  isOpen: boolean;
  coords: LatLng | null;
  accuracy: number;
  initialTitle: string;
  initialAddress: string;
  isGeocoding: boolean;
  isMapDrop: boolean;
  existingUserTags: string[];
  onClose: () => void;
  onSetAsCurrentOrigin?: (coords: LatLng) => void;
  onSave: (data: {
    title: string;
    address: string;
    notes: string;
    tags: string[];
    lat: number;
    lng: number;
    accuracy: number;
    isPinned: boolean;
  }) => Promise<void>;
}

export function SaveLocationModal({
  isOpen,
  coords,
  accuracy,
  initialTitle,
  initialAddress,
  isGeocoding,
  isMapDrop,
  existingUserTags,
  onClose,
  onSetAsCurrentOrigin,
  onSave,
}: SaveLocationModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [address, setAddress] = useState(initialAddress);
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [isPinned, setIsPinned] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle);
      setAddress(initialAddress);
      setNotes('');
      setTags([]);
      setIsPinned(true);
    }
  }, [isOpen, initialTitle, initialAddress]);

  if (!isOpen || !coords) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await onSave({
        title: title.trim() || 'Remembered Spot',
        address: address.trim(),
        notes: notes.trim(),
        tags,
        lat: coords.lat,
        lng: coords.lng,
        accuracy,
        isPinned,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 popup-backdrop-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-location-heading"
        className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col popup-sheet-in"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 id="save-location-heading" className="font-display text-base font-semibold text-slate-900">
              {isMapDrop ? 'Save pinned spot' : 'Save spot'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono tabular-nums text-slate-700 truncate">
                {formatCoordinates(coords.lat, coords.lng)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 truncate">
                {isGeocoding
                  ? 'Looking up street address...'
                  : address || 'Exact coordinates captured'}
                {accuracy > 0 ? ` · ±${accuracy} m` : ''}
              </p>
            </div>
            {isMapDrop && onSetAsCurrentOrigin && (
              <button
                type="button"
                onClick={() => {
                  onSetAsCurrentOrigin(coords);
                  onClose();
                }}
                className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5 text-sky-600" />
                <span>Set as my position</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="spot-title" className="block text-xs font-medium text-slate-700">
              Location name
            </label>
            <input
              id="spot-title"
              type="text"
              required
              maxLength={LOCATION_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Parked Car Level 2, North Trailhead..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="spot-address" className="block text-xs font-medium text-slate-700">
              Address or landmark
            </label>
            <input
              id="spot-address"
              type="text"
              maxLength={LOCATION_LIMITS.ADDRESS_MAX}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street address or area description"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <TagEditor tags={tags} existingUserTags={existingUserTags} onChange={setTags} />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="spot-notes" className="text-xs font-medium text-slate-700">
                Notes
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {notes.length}/{LOCATION_LIMITS.NOTES_MAX}
              </span>
            </div>
            <textarea
              id="spot-notes"
              rows={3}
              maxLength={LOCATION_LIMITS.NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add helpful context to find your way back (e.g. Gate code, Pillar B4, near oak tree)..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <Pin className="w-3.5 h-3.5 text-amber-600" />
            <span className="text-sm text-slate-700">
              Pin as active remembered location for quick return
            </span>
          </label>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !title.trim()}
              className="min-h-[42px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              {isSubmitting ? 'Saving...' : 'Save Location'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
