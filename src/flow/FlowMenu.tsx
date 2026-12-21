import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, CircleHelp, type LucideIcon } from 'lucide-react';
import { useBelow } from '../ui/anchor';

export type FlowMenuItem =
  | { kind: 'action'; label: string; icon: LucideIcon; hint?: string; disabled?: boolean; indent?: number; onSelect: () => void }
  | { kind: 'radio'; label: string; checked: boolean; disabled?: boolean; hint?: string; separatorBefore?: boolean; onSelect: () => void }
  | { kind: 'group'; label: string; icon: LucideIcon; items: FlowMenuItem[] }
  /** Replaces itself with `items`, after a separator, in the same list. */
  | { kind: 'expand'; label: string; items: FlowMenuItem[] };

/** The hover icon is for sighted users; screen readers get the same text from a description beside the item. */
const Hint = ({ text }: { text: string }) => (
  <span className="gy-hint gy-flow-hint" aria-hidden="true"><CircleHelp size={12} /><span className="gy-hint-body" role="tooltip">{text}</span></span>
);

/** One list of items; a group opens its own list beside it. */
function Level({ items, label, top, focusFirst, onBack, onClose, done }: { items: FlowMenuItem[]; label: string; top: boolean; focusFirst: boolean; onBack: () => void; onClose: () => void; done: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [open, setOpen] = useState<{ at: number; focus: boolean } | null>(null);
  // an expand item, once opened, is replaced by a separator and its items; the list is then the flat result
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const shownItems = items.flatMap((item, i): { item: FlowMenuItem; sep: boolean }[] =>
    (item.kind === 'expand' && expanded.has(`${i}|${item.label}`) ? item.items.map((x, j) => ({ item: x, sep: j === 0 })) : [{ item, sep: false }]));
  const expand = (i: number) => {
    const at = items[i];
    if (at?.kind !== 'expand') return;
    setFocusAt(shownItems.findIndex((x) => x.item === at));
    setExpanded(new Set([...expanded, `${i}|${at.label}`]));
  };
  const els = () => [...(list.current?.querySelectorAll<HTMLElement>(':scope > [role="none"] > [role^="menuitem"]') ?? [])];
  useEffect(() => { if (focusFirst) els()[0]?.focus(); }, [focusFirst]);
  useEffect(() => { if (focusAt !== null) { els()[focusAt]?.focus(); setFocusAt(null); } }, [focusAt]);

  const onKey = (e: KeyboardEvent) => {
    const all = els();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { e.preventDefault(); e.stopPropagation(); all[(i + all.length) % all.length]?.focus(); };
    const item = at >= 0 ? shownItems[at]?.item : undefined;
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'ArrowRight' && item?.kind === 'group') { e.preventDefault(); e.stopPropagation(); setOpen({ at, focus: true }); }
    else if (e.key === 'ArrowLeft' && !top) { e.preventDefault(); e.stopPropagation(); onBack(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (top) onClose(); else onBack(); }
    else if (e.key === 'Tab') onClose();
  };

  return (
    <div ref={list} role="menu" aria-label={label} className={top ? undefined : 'gy-menu gy-flow-sub'} onKeyDown={onKey}>
      {shownItems.map(({ item, sep }, i) => {
        const key = `${i}|${item.label}`;
        const close = () => setOpen(null);
        if (item.kind === 'group') {
          const shown = open?.at === i;
          return (
            <div key={key} role="none" className="gy-flow-group">
              <button
                type="button" role="menuitem" tabIndex={-1} className="gy-menu-item" aria-haspopup="menu" aria-expanded={shown}
                onMouseEnter={() => setOpen({ at: i, focus: false })}
                onClick={(e) => setOpen({ at: i, focus: e.detail === 0 })}
              >
                <item.icon size={16} aria-hidden="true" />{item.label}<ChevronRight size={14} aria-hidden="true" className="gy-flow-chev" />
              </button>
              {shown && (
                <Level
                  items={item.items} label={item.label} top={false} focusFirst={open.focus}
                  onBack={() => { close(); els()[i]?.focus(); }} onClose={onClose} done={done}
                />
              )}
            </div>
          );
        }
        if (item.kind === 'expand') {
          const own = items.indexOf(item);
          return (
            <div key={key} role="none">
              <button type="button" role="menuitem" tabIndex={-1} className="gy-menu-item" aria-expanded="false" onMouseEnter={close} onClick={() => expand(own)}>
                {item.label}<ChevronDown size={14} aria-hidden="true" className="gy-flow-chev" />
              </button>
            </div>
          );
        }
        const dim = item.disabled;
        return (
          <div key={key} role="none">
            {((item.kind === 'radio' && item.separatorBefore) || sep) && <div className="gy-menu-sep" role="separator" />}
            <button
              type="button" tabIndex={-1} className="gy-menu-item" aria-describedby={item.hint ? `${uid}-hint-${i}` : undefined}
              role={item.kind === 'radio' ? 'menuitemradio' : 'menuitem'}
              aria-checked={item.kind === 'radio' ? item.checked : undefined}
              aria-disabled={dim || undefined} data-dim={dim || undefined}
              style={item.kind === 'action' && item.indent ? { paddingLeft: `calc(0.5rem + ${item.indent} * 1rem)` } : undefined}
              onMouseEnter={close}
              onClick={() => { if (dim) return; done(); item.onSelect(); }}
            >
              {item.kind === 'radio' ? <span className="gy-flow-check" aria-hidden="true">{item.checked && <Check size={14} />}</span> : <item.icon size={16} aria-hidden="true" />}
              {item.label}
              {item.hint && <Hint text={item.hint} />}
            </button>
            {item.hint && <span id={`${uid}-hint-${i}`} className="gy-sr-only">{item.hint}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** A menu at `anchor`: a group opens its items beside it on hover, click, Enter or ArrowRight; ArrowLeft and Escape go back; Escape at the top or a click away calls onClose. */
export function FlowMenu({ anchor, label, items, onClose }: { anchor: Element; label: string; items: FlowMenuItem[]; onClose: () => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const anchorRef = useRef(anchor as HTMLElement);
  anchorRef.current = anchor as HTMLElement;
  const placed = useBelow(anchorRef, true);
  // a submenu opens beside its group, so the box itself must not clip it
  const style = placed && { ...placed, maxHeight: undefined, overflowY: undefined };
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [anchor, onClose]);
  const back = () => (anchor as HTMLElement).focus?.();
  return (
    <div ref={box} className="gy-menu gy-flow-menu" style={style}>
      <Level items={items} label={label} top focusFirst onBack={() => {}} onClose={() => { onClose(); back(); }} done={() => { onClose(); back(); }} />
    </div>
  );
}
