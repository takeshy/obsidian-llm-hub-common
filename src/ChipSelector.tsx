import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "preact/compat";
import { createPortal } from "preact/compat";
import { Plus, Search, X } from "lucide-preact";
import type { StyleProps } from "./types.js";
import { t } from "./i18n/index.js";

/** `description` is required so every choice explains itself in the dropdown. */
export interface ChipChoice {
  id: string;
  name: string;
  description: ReactNode;
  chipTitle: string;
  badge?: ReactNode;
  group?: string;
  icon?: ReactNode;
  disabled?: boolean;
  removeTitle?: string;
  /** Present when the chip links somewhere; static chips (built-ins) leave it out. */
  open?: { title: string; onOpen: () => void };
  /** Extra text the dropdown filter matches; name and a string description always match. */
  searchText?: string;
}

/** The filter field appears once the list is long enough to need it. */
export const CHIP_FILTER_MIN_CHOICES = 6;

/** Choices whose name, string description or searchText contain every word of the query. */
export function filterChipChoices(choices: readonly ChipChoice[], query: string): ChipChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...choices];
  return choices.filter(choice => {
    const haystack = [choice.name, typeof choice.description === "string" ? choice.description : "", choice.searchText ?? ""]
      .join("\n").toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

export interface ChipSelectorProps extends StyleProps {
  /** Obsidian popout windows own their document, so hosts pass `activeDocument`. */
  ownerDocument: Document;
  /** Rendered inside the shared icon wrapper, so hosts pass a bare lucide icon. */
  icon: ReactNode;
  addLabel: string;
  choices: readonly ChipChoice[];
  actions?: readonly { label: string; run: () => void }[];
  onOpen?: () => void;
  onClose?: () => void;
  groups?: { label: string; all: string; options: readonly { id: string; label: string }[] };
  activeIds: readonly string[];
  onToggle: (id: string) => void;
  className?: string;
  disabled?: boolean;
}

/** Chips plus a portalled checklist, shared by skill and OKF selection. */
export function ChipSelector({ classPrefix: p, ownerDocument, icon, addLabel, choices, actions, onOpen, onClose, groups, activeIds, onToggle, className, disabled }: ChipSelectorProps) {
  const [showDropdown, setShowDropdownState] = useState(false);
  const radioName = useId();
  const [group, setGroup] = useState("");
  const [query, setQuery] = useState("");
  // Each opening starts unfiltered.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const setShowDropdown = useCallback((show: boolean) => {
    setShowDropdownState(show);
    if (!show) { setQuery(""); setGroup(""); closeRef.current?.(); }
  }, []);
  const selectorRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  /** Position the dropdown above the selector, matching its full width. */
  const updatePosition = useCallback(() => {
    const dropdown = dropdownRef.current, selector = selectorRef.current, view = ownerDocument.defaultView;
    if (!dropdown || !selector || !view) return;
    const rect = selector.getBoundingClientRect();
    dropdown.style.left = `${rect.left}px`;
    dropdown.style.width = `${rect.width}px`;
    dropdown.style.bottom = `${view.innerHeight - rect.top + 4}px`;
  }, [ownerDocument]);

  useEffect(() => {
    if (!showDropdown) return;
    const handleClick = (event: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(event.target as Node)
        && dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setShowDropdown(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setShowDropdown(false); }
    };
    const view = ownerDocument.defaultView;
    ownerDocument.addEventListener("mousedown", handleClick);
    ownerDocument.addEventListener("keydown", handleKey, true);
    view?.requestAnimationFrame(updatePosition);
    view?.addEventListener("resize", updatePosition);
    return () => {
      ownerDocument.removeEventListener("mousedown", handleClick);
      ownerDocument.removeEventListener("keydown", handleKey, true);
      view?.removeEventListener("resize", updatePosition);
    };
  }, [showDropdown, setShowDropdown, updatePosition, ownerDocument]);

  const availableGroups = groups?.options.filter(option => choices.some(choice => choice.group === option.id)) ?? [];
  const selectedGroup = availableGroups.length > 1 && availableGroups.some(option => option.id === group) ? group : "";
  const visibleChoices = filterChipChoices(choices, query).filter(choice => !selectedGroup || choice.group === selectedGroup);

  if (choices.length === 0 && !actions?.length) return null;
  return <div className={`${p}-skill-selector${className ? ` ${className}` : ""}`} ref={selectorRef}>
    <span className={`${p}-skill-icon`} title={addLabel} aria-hidden="true">{icon}</span>
    {choices.filter(choice => activeIds.includes(choice.id)).map(choice => <span key={choice.id} className={`${p}-skill-chip`} title={choice.chipTitle}>
      {choice.icon}
      {choice.open
        ? <span className={`${p}-skill-chip-name ${p}-tool-clickable`} onClick={choice.open.onOpen} title={choice.open.title}>{choice.name}</span>
        : <span className={`${p}-skill-chip-name is-static`}>{choice.name}</span>}
      <button className={`${p}-skill-chip-remove`} onClick={() => onToggle(choice.id)} disabled={disabled || choice.disabled} title={choice.removeTitle}><X size={10} /></button>
    </span>)}
    <button className={`${p}-skill-add-btn`} onClick={() => { if (!showDropdown) onOpen?.(); setShowDropdown(!showDropdown); }} disabled={disabled}
      title={addLabel} aria-expanded={showDropdown}><Plus size={12} /></button>
    {showDropdown && createPortal(
      <div className={`${p}-skill-dropdown`} ref={dropdownRef}>
        <div className={`${p}-skill-dropdown-header`}>
          {choices.length >= CHIP_FILTER_MIN_CHOICES &&
            <label className={`${p}-skill-dropdown-filter`}>
              <Search size={12} />
              <input type="search" value={query} placeholder={t("chipSelector.filter")} aria-label={t("chipSelector.filter")}
                // On mobile the keyboard would cover the list, so only desktop focuses it.
                autoFocus={!ownerDocument.body.classList?.contains("is-mobile")} onChange={event => setQuery((event.target as HTMLInputElement).value)} />
            </label>}
          <button className={`${p}-skill-dropdown-close`} onClick={() => setShowDropdown(false)} title={t("common.close")} aria-label={t("common.close")}><X size={14} /></button>
        </div>
        {groups && availableGroups.length > 1 && <div className={`${p}-chip-group-filter`} role="radiogroup" aria-label={groups.label}>
          {[{ id: "", label: groups.all }, ...availableGroups].map(option => <label key={option.id}>
            <input type="radio" name={radioName} checked={option.id === selectedGroup} onChange={() => setGroup(option.id)} />{option.label}
          </label>)}
        </div>}
        <div className={`${p}-skill-dropdown-list`}>
          {actions?.map(action => <button type="button" key={action.label} disabled={disabled}
            className="ontology-action" onClick={() => { setShowDropdown(false); action.run(); }}>
            <Plus size={12} />{action.label}
          </button>)}
          {visibleChoices.map(choice => <label key={choice.id} className={`${p}-skill-dropdown-item`}>
            <input type="checkbox" checked={activeIds.includes(choice.id)} onChange={() => onToggle(choice.id)} disabled={disabled || choice.disabled} />
            <div className={`${p}-skill-dropdown-info`}>
              <span className={`${p}-skill-dropdown-name`}>{choice.icon}{choice.name}{choice.badge && <span className={`${p}-skill-builtin-badge`}>{choice.badge}</span>}</span>
              {choice.description && <span className={`${p}-skill-dropdown-desc`}>{choice.description}</span>}
            </div>
          </label>)}
          {visibleChoices.length === 0 && <div className={`${p}-skill-dropdown-empty`}>{t("chipSelector.noMatches")}</div>}
        </div>
      </div>,
      ownerDocument.body,
    )}
  </div>;
}
