import { useEffect, useState } from 'react';
import { Check, Copy, Navigation, Pin, Trash2, X } from 'lucide-react';
import { formatCoordinates, LOCATION_LIMITS, type SavedLocation } from '../types/location';
import { TagEditor } from './TagEditor';

interface LocationDetailDrawerProps {
  location: SavedLocation | null;
  existingUserTags: string[];
  onClose: () => void;
  onSave: (
    id: string,
    updates: {
      title: string;
      address: string;
      notes: string;
      tags: string[];
      isPinned: boolean;
    }
  ) => Promise<void>;
  onNavigate: (loc: SavedLocation) => void;
  onDelete: (id: string) => void | Promise<void>;
}

export function LocationDetailDrawer({
  location,
  existingUserTags,
  onClose,
  onSave,
  onNavigate,
  onDelete,
}: LocationDetailDrawerProps) {
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (location) {
      setTitle(location.title);
      setAddress(location.address);
      setNotes(location.notes);
      setTags(location.tags);
      setIsPinned(location.isPinned);
      setCopied(false);
    }
  }, [location]);

  if (!location) return null;

  const handleCopyCoords = async () => {
    try {
      await navigator.clipboard.writeText(`${location.lat}, ${location.lng}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(location.id, {
        title: title.trim() || 'Saved Spot',
        address: address.trim(),
        notes: notes.trim(),
        tags,
        isPinned,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 popup-backdrop-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-location-heading"
        className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col popup-sheet-in"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="edit-location-heading" className="font-display text-base font-semibold text-slate-900">
            Edit saved spot
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-mono tabular-nums text-slate-700">
                {formatCoordinates(location.lat, location.lng)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                Saved {new Date(location.createdAt).toLocaleString()}
                {location.accuracy > 0 ? ` · ±${location.accuracy} m` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCoords}
              className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy GPS</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-title" className="block text-xs font-medium text-slate-700">
              Location name
            </label>
            <input
              id="edit-title"
              type="text"
              required
              maxLength={LOCATION_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-address" className="block text-xs font-medium text-slate-700">
              Address or landmark
            </label>
            <input
              id="edit-address"
              type="text"
              maxLength={LOCATION_LIMITS.ADDRESS_MAX}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <TagEditor tags={tags} existingUserTags={existingUserTags} onChange={setTags} />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="edit-notes" className="text-xs font-medium text-slate-700">
                Notes
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {notes.length}/{LOCATION_LIMITS.NOTES_MAX}
              </span>
            </div>
            <textarea
              id="edit-notes"
              rows={4}
              maxLength={LOCATION_LIMITS.NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write detailed notes about this place..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <Pin className="w-3.5 h-3.5 text-amber-600" />
            <span className="text-sm text-slate-700">Pin to top of remembered spots</span>
          </label>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onDelete(location.id)}
                className="min-h-[40px] px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate(location);
                  onClose();
                }}
                className="min-h-[40px] px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1.5 transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Navigate</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="min-h-[40px] px-5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
