import { useMemo, useRef, useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';
import {
  MAX_ITEM_TAGS,
  MAX_TAG_LENGTH,
  VaultTagStat,
  dedupeTags,
  normalizeTag,
  normalizeTagKey,
} from '../lib/tags';

interface TagPickerProps {
  tags: string[];
  onChange: (nextTags: string[]) => void;
  availableTags: VaultTagStat[];
}

export function TagPicker({ tags, onChange, availableTags }: TagPickerProps) {
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedKeys = useMemo(() => new Set(tags.map((t) => normalizeTagKey(t))), [tags]);
  const atLimit = tags.length >= MAX_ITEM_TAGS;

  const suggestions = useMemo(() => {
    const q = draft.trim().toLowerCase();
    return availableTags
      .filter((entry) => !selectedKeys.has(entry.key))
      .filter((entry) => (!q ? true : entry.key.includes(q)))
      .slice(0, 12);
  }, [availableTags, selectedKeys, draft]);

  const quickPickTags = useMemo(
    () => availableTags.filter((entry) => !selectedKeys.has(entry.key)).slice(0, 8),
    [availableTags, selectedKeys]
  );

  const addTagsFromRaw = (raw: string) => {
    const parts = raw
      .split(',')
      .map((p) => normalizeTag(p))
      .filter(Boolean);
    if (parts.length === 0) return;
    const next = dedupeTags([...tags, ...parts]);
    onChange(next);
    setDraft('');
    setActiveIndex(0);
  };

  const removeTag = (keyToRemove: string) => {
    onChange(tags.filter((t) => normalizeTagKey(t) !== keyToRemove));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter' || e.key === ',') {
      if (draft.trim()) {
        e.preventDefault();
        addTagsFromRaw(draft);
      } else if (e.key === 'Enter' && open && suggestions[activeIndex]) {
        e.preventDefault();
        addTagsFromRaw(suggestions[activeIndex].tag);
      }
    } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
      removeTag(normalizeTagKey(tags[tags.length - 1]));
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const normalizedDraft = normalizeTag(draft);
  const canCreateDraft =
    !atLimit &&
    Boolean(normalizedDraft) &&
    !selectedKeys.has(normalizeTagKey(normalizedDraft)) &&
    !suggestions.some((s) => s.key === normalizeTagKey(normalizedDraft));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#98A2B3]">
          <Tag className="w-3.5 h-3.5 text-[#D99B26]" />
          Tags
        </label>
        <span className="font-mono tabular-nums text-[11px] text-[#667085]">
          {tags.length} / {MAX_ITEM_TAGS}
        </span>
      </div>

      {/* Selected tag pills + inline input */}
      <div className="relative">
        <div
          onClick={() => inputRef.current?.focus()}
          className="min-h-[42px] flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] focus-within:border-[#D99B26] transition-colors"
        >
          {tags.map((tag) => {
            const key = normalizeTagKey(tag);
            return (
              <span
                key={key}
                className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-[#D99B26]/15 border border-[#D99B26]/45 text-xs font-medium text-[#E6AC3C]"
              >
                <span className="max-w-[180px] truncate">{tag}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeTag(key);
                  }}
                  aria-label={`Remove tag ${tag}`}
                  className="p-0.5 rounded-full text-[#E6AC3C]/80 hover:text-[#F1F3F5] hover:bg-[#D99B26]/25 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}

          {!atLimit && (
            <input
              ref={inputRef}
              type="text"
              value={draft}
              maxLength={MAX_TAG_LENGTH}
              onFocus={() => setOpen(true)}
              onBlur={() => window.setTimeout(() => setOpen(false), 120)}
              onChange={(e) => {
                const val = e.target.value;
                if (val.includes(',')) {
                  addTagsFromRaw(val);
                  return;
                }
                setDraft(val);
                setActiveIndex(0);
                setOpen(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder={tags.length === 0 ? 'Add tags (e.g. signed, favorite, first edition)…' : 'Add tag…'}
              aria-label="Add custom tag"
              className="flex-1 min-w-[140px] bg-transparent text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none px-1 py-0.5"
            />
          )}

          {!atLimit && draft.trim() && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                addTagsFromRaw(draft);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#D99B26]" />
              Add
            </button>
          )}
        </div>

        {/* Autocomplete dropdown */}
        {open && !atLimit && (suggestions.length > 0 || canCreateDraft) && (
          <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 rounded-lg bg-[#151920] border border-[#2C3340] shadow-xl py-1 max-h-48 overflow-y-auto">
            {canCreateDraft && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addTagsFromRaw(normalizedDraft);
                }}
                className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 text-[#E6AC3C] hover:bg-[#1C212A] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create tag &ldquo;{normalizedDraft}&rdquo;
              </button>
            )}
            {suggestions.map((entry, idx) => (
              <button
                key={entry.key}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  addTagsFromRaw(entry.tag);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer ${
                  idx === activeIndex && !canCreateDraft
                    ? 'bg-[#1C212A] text-[#F1F3F5]'
                    : 'text-[#D0D5DD] hover:bg-[#1C212A]'
                }`}
              >
                <span className="truncate">{entry.tag}</span>
                <span className="font-mono tabular-nums text-[11px] text-[#667085] shrink-0">
                  {entry.count}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Quick-pick existing vault tags */}
      {!atLimit && quickPickTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#667085] mr-0.5">Quick add:</span>
          {quickPickTags.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => addTagsFromRaw(entry.tag)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#151920] border border-[#252B36] text-[11px] text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5 text-[#D99B26]" />
              {entry.tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
