import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { LOCATION_LIMITS, SUGGESTED_TAGS } from '../types/location';

interface TagEditorProps {
  tags: string[];
  existingUserTags?: string[];
  onChange: (nextTags: string[]) => void;
}

export function TagEditor({ tags, existingUserTags = [], onChange }: TagEditorProps) {
  const [draft, setDraft] = useState('');

  const addTag = (raw: string) => {
    const clean = raw.trim().slice(0, LOCATION_LIMITS.TAG_MAX);
    if (!clean) return;
    if (tags.includes(clean)) {
      setDraft('');
      return;
    }
    if (tags.length >= LOCATION_LIMITS.TAGS_MAX_COUNT) return;
    onChange([...tags, clean]);
    setDraft('');
  };

  const removeTag = (target: string) => {
    onChange(tags.filter((t) => t !== target));
  };

  const quickOptions = Array.from(new Set([...existingUserTags, ...SUGGESTED_TAGS])).filter(
    (t) => !tags.includes(t)
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-slate-700">
          Custom tags
        </label>
        <span className="text-xs font-mono tabular-nums text-slate-400">
          {tags.length}/{LOCATION_LIMITS.TAGS_MAX_COUNT}
        </span>
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => removeTag(tag)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-md text-xs font-medium transition-colors"
              title={`Remove ${tag}`}
            >
              <span>{tag}</span>
              <X className="w-3 h-3 text-teal-700" />
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTag(draft);
            }
          }}
          maxLength={LOCATION_LIMITS.TAG_MAX}
          disabled={tags.length >= LOCATION_LIMITS.TAGS_MAX_COUNT}
          placeholder="Add custom tag (e.g. Level 3, Sunset)..."
          className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 disabled:bg-slate-50"
        />
        <button
          type="button"
          onClick={() => addTag(draft)}
          disabled={!draft.trim() || tags.length >= LOCATION_LIMITS.TAGS_MAX_COUNT}
          className="min-h-[38px] px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>

      {quickOptions.length > 0 && tags.length < LOCATION_LIMITS.TAGS_MAX_COUNT && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-0.5">
          <span className="text-xs text-slate-400">Quick add:</span>
          {quickOptions.slice(0, 8).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => addTag(opt)}
              className="px-2 py-0.5 text-xs text-slate-600 hover:text-teal-800 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              + {opt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
