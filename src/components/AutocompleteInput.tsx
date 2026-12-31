import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface AutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  placeholder?: string;
  ariaLabel?: string;
  /**
   * When true, autocompletes the trailing comma-separated token while
   * preserving earlier values (ideal for Genre and Style).
   */
  multiValue?: boolean;
  maxResults?: number;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

function getActiveSegment(value: string, multiValue: boolean): { prefix: string; query: string; selectedSet: Set<string> } {
  if (!multiValue) {
    return { prefix: '', query: value, selectedSet: new Set() };
  }
  const lastComma = value.lastIndexOf(',');
  if (lastComma === -1) {
    return { prefix: '', query: value, selectedSet: new Set() };
  }
  const before = value.slice(0, lastComma + 1);
  const query = value.slice(lastComma + 1);
  const selectedSet = new Set(
    value
      .slice(0, lastComma)
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return { prefix: `${before.trimEnd()} `, query, selectedSet };
}

export function AutocompleteInput({
  value,
  onChange,
  options,
  placeholder,
  ariaLabel,
  multiValue = false,
  maxResults = 45,
  disabled = false,
  compact = false,
  className = '',
}: AutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [showAllOnToggle, setShowAllOnToggle] = useState(false);

  const { prefix, query, selectedSet } = useMemo(
    () => getActiveSegment(value, multiValue),
    [value, multiValue]
  );

  const filteredOptions = useMemo(() => {
    const normalizedQuery = showAllOnToggle ? '' : query.trim().toLowerCase();
    const startsWith: string[] = [];
    const contains: string[] = [];

    for (const opt of options) {
      const lower = opt.toLowerCase();
      if (multiValue && selectedSet.has(lower)) continue;
      if (!normalizedQuery) {
        startsWith.push(opt);
      } else if (lower.startsWith(normalizedQuery)) {
        startsWith.push(opt);
      } else if (lower.includes(normalizedQuery)) {
        contains.push(opt);
      }
    }

    // If the user's single value already exactly matches one option, still show
    // the full list so they can easily switch to another option on focus/click.
    if (
      !multiValue &&
      !showAllOnToggle &&
      normalizedQuery &&
      startsWith.length === 1 &&
      contains.length === 0 &&
      startsWith[0].toLowerCase() === normalizedQuery
    ) {
      return options.slice(0, maxResults);
    }

    return [...startsWith, ...contains].slice(0, maxResults);
  }, [options, query, multiValue, selectedSet, showAllOnToggle, maxResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const itemEl = listRef.current.children[activeIndex] as HTMLElement | undefined;
    itemEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
      setShowAllOnToggle(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowAllOnToggle(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const applyOption = (option: string) => {
    const nextValue = multiValue ? `${prefix}${option}` : option;
    onChange(nextValue);
    setOpen(false);
    setShowAllOnToggle(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === 'Enter' && open && filteredOptions[activeIndex]) {
      e.preventDefault();
      applyOption(filteredOptions[activeIndex]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setShowAllOnToggle(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={!disabled && open && filteredOptions.length > 0}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-activedescendant={
          !disabled && open && filteredOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        value={value}
        disabled={disabled}
        onChange={(e) => {
          if (disabled) return;
          onChange(e.target.value);
          setShowAllOnToggle(false);
          setOpen(true);
        }}
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!disabled) handleKeyDown(e);
        }}
        placeholder={placeholder}
        autoComplete="off"
        className={`w-full pl-3.5 pr-9 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] ${
          compact ? 'text-xs' : 'text-sm'
        } text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] disabled:opacity-65 disabled:cursor-not-allowed disabled:bg-[#0D0F12]/60`}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={open ? 'Hide suggestions' : 'Show suggestions'}
        onMouseDown={(e) => {
          e.preventDefault();
          if (disabled) return;
          if (open) {
            setOpen(false);
            setShowAllOnToggle(false);
          } else {
            setShowAllOnToggle(true);
            setOpen(true);
            inputRef.current?.focus();
          }
        }}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[#667085] hover:text-[#F1F3F5] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180 text-[#D99B26]' : ''}`} />
      </button>

      {!disabled && open && filteredOptions.length > 0 && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-56 overflow-y-auto rounded-lg bg-[#151920] border border-[#2C3340] shadow-xl py-1"
        >
          {filteredOptions.map((opt, idx) => {
            const isHighlighted = idx === activeIndex;
            const isSelected = !multiValue && value.trim().toLowerCase() === opt.toLowerCase();
            return (
              <li
                key={opt}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyOption(opt);
                }}
                className={`px-3 py-1.5 ${compact ? 'text-xs' : 'text-sm'} cursor-pointer flex items-center justify-between gap-2 ${
                  isHighlighted
                    ? 'bg-[#1C212A] text-[#F1F3F5]'
                    : 'text-[#D0D5DD] hover:bg-[#1C212A]'
                }`}
              >
                <span className="truncate">{opt}</span>
                {isSelected && <span className="text-[11px] text-[#D99B26] shrink-0">Current</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
