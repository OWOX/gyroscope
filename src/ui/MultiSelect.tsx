import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { useBelow } from './anchor';

export interface MultiOption<T> {
  value: T; label: string; group?: string;
  /** A small muted line over the label in the list, searchable. Unlike `group` it repeats on every item and makes no heading. */
  caption?: string;
}

/**
 * OWOX's MultiSelect: a field showing the picks as badges, over a list where each option toggles. Built like `Select`
 * (a combobox on the field, the list below it). Arrow keys, Home and End move the highlight, Enter or Space toggles it,
 * Escape closes. The list stays open while picking. With `max` set, once that many are picked the others are disabled and
 * the list says so. Options carrying a `group` are listed under that heading, in the order given.
 * Picks are reported in the order they were made; the badges show them in the options' order.
 * With `searchPlaceholder` the field holds a text input: typing filters the list by label, caption and group, Enter toggles the
 * highlighted result and Space types.
 */
export function MultiSelect<T extends string | number>({ label, value, options: all, onChange, placeholder = 'Select…', max, maxShown = 3, describedBy, searchPlaceholder }: {
  label: string; value: T[]; options: MultiOption<T>[]; onChange: (next: T[]) => void; placeholder?: string;
  max?: number; maxShown?: number; describedBy?: string; searchPlaceholder?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeValue, setActiveValue] = useState<T | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const style = useBelow(anchor, open);
  const byKeys = useRef(false);
  const full = max !== undefined && value.length >= max;
  const term = query.trim().toLowerCase();
  const options = term ? all.filter((o) => [o.label, o.caption, o.group].some((t) => t?.toLowerCase().includes(term))) : all;
  const picked = (o: MultiOption<T>) => value.includes(o.value);
  const enabled = (i: number) => !!options[i] && (picked(options[i]!) || !full);
  const optId = (i: number) => `${id}-o${i}`;
  const at = options.findIndex((o) => o.value === activeValue);
  const active = at >= 0 && enabled(at) ? at : term ? options.findIndex((_, i) => enabled(i)) : -1;
  const shown = all.filter(picked);
  useEffect(() => { if (open && active >= 0 && byKeys.current) document.getElementById(`${id}-o${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [open, active, id]);

  const close = () => { setOpen(false); setQuery(''); };
  const filter = (text: string) => { byKeys.current = true; setActiveValue(null); setQuery(text); };
  const toggle = (v: T) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const show = () => {
    byKeys.current = true;
    setOpen(true);
    const first = options.findIndex((o, i) => picked(o) && enabled(i));
    const any = options.findIndex((_, i) => enabled(i));
    setActiveValue(options[first >= 0 ? first : any]?.value ?? null);
  };
  const seek = (from: number, d: number) => { for (let i = from + d; i >= 0 && i < options.length; i += d) if (enabled(i)) return i; return from; };
  const step = (i: number) => { if (!enabled(i)) return; byKeys.current = true; setActiveValue(options[i]!.value); };
  const pick = (i: number) => { if (enabled(i)) toggle(options[i]!.value); };

  const groups: { name: string | undefined; from: number }[] = [];
  options.forEach((o, i) => { if (i === 0 || o.group !== options[i - 1]!.group) groups.push({ name: o.group, from: i }); });

  const badges = shown.length <= maxShown ? shown : shown.slice(0, 1);
  const remove = (v: T) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); toggle(v); };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) show();
      else if (active < 0) step(e.key === 'ArrowDown' ? seek(-1, 1) : seek(options.length, -1));
      else step(seek(active, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Home' || e.key === 'End') {
      if (!open || searchPlaceholder) return;
      e.preventDefault();
      step(e.key === 'Home' ? seek(-1, 1) : seek(options.length, -1));
    } else if (e.key === 'Enter' || (e.key === ' ' && (!searchPlaceholder || !open))) {
      e.preventDefault();
      if (!open) show();
      else if (active >= 0) pick(active);
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); close(); }
    } else if (searchPlaceholder && !open && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); show(); filter(e.key);
    }
  };
  const control = {
    role: 'combobox', 'aria-label': label, 'aria-haspopup': 'listbox' as const, 'aria-expanded': open,
    'aria-controls': open ? `${id}-list` : undefined, 'aria-activedescendant': open && active >= 0 ? optId(active) : undefined,
    'aria-describedby': describedBy, onKeyDown,
  };
  const badgeEls = (
    <>
      {badges.map((o) => (
        <span key={String(o.value)} className="gy-tag">
          {o.label}
          <span className="gy-tag-x" aria-hidden="true" onClick={remove(o.value)} onMouseDown={(e) => e.preventDefault()}><X size={10} /></span>
        </span>
      ))}
      {shown.length > maxShown && <span className="gy-tag gy-tag-more">+{shown.length - 1}</span>}
    </>
  );
  const chevron = <ChevronsUpDown size={12} aria-hidden="true" className="gy-pick-chev" />;

  return (
    <>
      {searchPlaceholder ? (
        <div ref={anchor} className="gy-input gy-pick gy-multi gy-pick-search"
          onMouseDown={(e) => { if (e.target !== searchInput.current) e.preventDefault(); }}
          onClick={(e) => {
            if (open && e.target === searchInput.current) return;
            searchInput.current?.focus();
            if (open) close(); else show();
          }}
        >
          <span className="gy-multi-vals">
            {badgeEls}
            <input {...control} ref={searchInput} className="gy-multi-search" type="text" aria-autocomplete="list" autoComplete="off" spellCheck={false}
              readOnly={!open} placeholder={open ? searchPlaceholder : shown.length === 0 ? placeholder : ''} value={open ? query : ''}
              onBlur={close} onChange={(e) => filter(e.target.value)} />
          </span>
          {chevron}
        </div>
      ) : (
        <div {...control} ref={anchor} tabIndex={0} className="gy-input gy-pick gy-multi" onClick={() => (open ? close() : show())} onBlur={close}>
          <span className="gy-multi-vals">
            {shown.length === 0 && <span className="gy-multi-ph">{placeholder}</span>}
            {badgeEls}
          </span>
          {chevron}
        </div>
      )}
      {open && (
        // mousedown would blur the combobox before the click lands
        <div id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable="true" className="gy-combo-list gy-combo-flat gy-multi-list" style={style} onMouseDown={(e) => e.preventDefault()}>
          {groups.map((g, gi) => {
            const end = gi + 1 < groups.length ? groups[gi + 1]!.from : options.length;
            return (
              <div key={g.name ?? gi} role="group" aria-label={g.name}>
                {g.name && <div className="gy-combo-head" aria-hidden="true">{g.name}</div>}
                {options.slice(g.from, end).map((o, k) => {
                  const i = g.from + k;
                  const on = picked(o);
                  return (
                    <div
                      key={String(o.value)} id={optId(i)} role="option" aria-label={o.caption ? `${o.caption} · ${o.label}` : undefined} aria-selected={on} aria-disabled={!enabled(i) || undefined}
                      className={`gy-combo-opt gy-multi-opt${!enabled(i) ? ' gy-combo-off' : ''}${active === i ? ' gy-combo-active' : ''}`}
                      onMouseEnter={() => { if (enabled(i)) { byKeys.current = false; setActiveValue(o.value); } }} onClick={() => pick(i)}
                    >
                      <Check size={12} aria-hidden="true" className="gy-multi-check" data-on={on} />
                      {o.caption ? <span className="gy-multi-text"><span className="gy-combo-group" aria-hidden="true">{o.caption}</span><span className="gy-combo-label">{o.label}</span></span> : o.label}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {searchPlaceholder && options.length === 0 && <div role="status" className="gy-combo-empty">No matching options</div>}
          {max !== undefined && <div className="gy-combo-note" aria-live="polite">{value.length} of {max} picked{full ? ', the most allowed' : ''}</div>}
        </div>
      )}
    </>
  );
}
