// The pieces of a funnel card below its title, after the Data Mart card of the Data Flow plugin (src/cards.tsx).
import { CalendarClock, ExternalLink, History, Link2, Share2, Users } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ContextIcon } from '../ui/MartIcon';
import { count, num, type MartFacts, type Party, type Person, type Tone } from './martFacts';

/** The link to the Data Mart's page in OWOX, at the right of the card's head. Beside the card when `beside`, for a card that is a button. */
export function OpenLink({ onOpen, path, beside }: { onOpen: (path: string) => void; path: string; beside?: boolean }) {
  return (
    <button type="button" className={`gy-vf-tool${beside ? ' gy-vf-tool-beside' : ''}`} aria-label="Open this Data Mart" title="Open this Data Mart" onClick={(e) => { e.stopPropagation(); onOpen(path); }}>
      <ExternalLink size={14} aria-hidden="true" />
    </button>
  );
}

/** The kind, fields, triggers and relationships of a Data Mart on one line; the one that does not fit loses its tail. */
export function Badges({ facts }: { facts: MartFacts }) {
  const { kind, fields, triggers, relationships } = facts;
  const Kind = kind?.icon;
  return (
    <div className="gy-vf-badges gy-vf-badges-row">
      {kind && <span className="gy-vf-badge">{Kind && <Kind size={12} aria-hidden="true" />} {kind.label}</span>}
      <span className="gy-vf-badge">{num(fields)} {fields === 1 ? 'field' : 'fields'}</span>
      {triggers > 0 && <span className="gy-vf-badge gy-vf-badge-shrink" title={count(triggers, 'trigger')}><CalendarClock size={12} aria-hidden="true" /> {count(triggers, 'trigger')}</span>}
      {relationships > 0 && <span className="gy-vf-badge gy-vf-badge-shrink" title={count(relationships, 'relationship')}><Link2 size={12} aria-hidden="true" /> {count(relationships, 'relationship')}</span>}
    </div>
  );
}

/**
 * A status glyph whose words show on hover. A mark that leads somewhere is a link and a tab stop. The others are for the pointer only: their
 * words reach assistive technology through the card's description, so they are neither a tab stop nor a role.
 */
function Mark({ name, tone, lines, className = '', onOpen, path, children }: { name: string; tone: Tone; lines: string[]; className?: string; onOpen?: (path: string) => void; path?: string; children: ReactNode }) {
  const cls = `gy-vf-mark${className ? ` ${className}` : ''}`;
  const body = <>{children}<span className="gy-vf-bubble gy-vf-mark-body" aria-hidden="true">{lines.map((l) => <span key={l}>{l}</span>)}</span></>;
  return onOpen && path
    ? <button type="button" className={cls} data-mark={name} data-tone={tone} aria-label={lines.join('. ')} onClick={(e) => { e.stopPropagation(); onOpen(path); }}>{body}</button>
    : <span className={cls} data-mark={name} data-tone={tone} tabIndex={-1} {...(name === 'quality' ? { role: 'img', 'aria-label': lines.join('. ') } : {})}>{body}</span>;
}

/**
 * The contexts on one line, each under its picked icon. Named while the names fit; once they would spill they fold into one chip, a count
 * beside the context icon, whose bubble names them all. Whether they fit is read off an invisible named copy, so the answer never depends on
 * which form is drawn.
 */
function Contexts({ contexts }: { contexts: MartFacts['contexts'] }) {
  const row = useRef<HTMLSpanElement>(null);
  const named = useRef<HTMLSpanElement>(null);
  const [bare, setBare] = useState(false);
  // a new list with the same ids and names is the same contexts, so the observer is not rebuilt for it
  const key = JSON.stringify(contexts.map((c) => [c.id, c.name]));
  useLayoutEffect(() => {
    const el = row.current; const copy = named.current;
    if (!el || !copy) return;
    const judge = () => setBare(copy.offsetWidth > el.clientWidth);
    judge();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(judge);
    watch.observe(el);
    return () => watch.disconnect();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (contexts.length === 0) return null;
  const chip = (c: MartFacts['contexts'][number], probe = false) => (
    <span key={c.id} className="gy-vf-badge" title={probe ? undefined : `Context: ${c.name}`}><ContextIcon icon={c.icon} size={12} aria-hidden="true" /> {c.name}</span>
  );
  // the folded chip wears the icon they all share, and the plain context icon when they differ
  const shared = contexts.every((c) => c.icon === contexts[0]!.icon) ? contexts[0]!.icon : undefined;
  return (
    <span ref={row} className={`gy-vf-contexts${bare ? ' gy-vf-contexts-bare' : ''}`} data-mark="contexts">
      <span className="gy-vf-contexts-probe" aria-hidden="true"><span ref={named} className="gy-vf-contexts-measure">{contexts.map((c) => chip(c, true))}</span></span>
      {bare ? (
        <span className="gy-vf-badge gy-vf-mark gy-vf-contexts-count" tabIndex={-1}>
          {contexts.length > 1 && num(contexts.length)}
          <ContextIcon icon={shared} size={12} aria-hidden="true" />
          <span className="gy-vf-bubble gy-vf-mark-body" aria-hidden="true">
            <span>{count(contexts.length, 'context')}</span>
            {contexts.map((c) => <span key={c.id} className="gy-vf-contexts-line"><ContextIcon icon={c.icon} size={12} aria-hidden="true" />{c.name}</span>)}
          </span>
        </span>
      ) : contexts.map((c) => chip(c))}
    </span>
  );
}

const initials = (name: string) => name.split(/[^a-z0-9]+/i).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
/** A person's picture when OWOX has one, their initials when it does not. */
const Face = ({ who }: { who: Person }) => (who.avatar && /^(https?:|data:)/.test(who.avatar) ? <img className="gy-vf-face" src={who.avatar} alt="" width={18} height={18} /> : <span className="gy-vf-face" aria-hidden="true">{initials(who.name)}</span>);

/** Whoever made the Data Mart and whoever owns it, on hover. Nothing when it records nobody. */
function People({ people }: { people: Party[] }) {
  if (people.length === 0) return null;
  return (
    <span className="gy-vf-mark gy-vf-people" data-mark="people" data-tone="idle" tabIndex={-1}>
      <Users size={14} aria-hidden="true" />
      <span className="gy-vf-bubble gy-vf-people-body" aria-hidden="true">
        {people.map((p) => (
          <span className="gy-vf-party" key={p.role}>
            <span className="gy-vf-party-role">{p.role}</span>
            {p.who.map((w) => <span className="gy-vf-person" key={w.id || w.name}><Face who={w} />{w.name}</span>)}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * The foot of a card: data quality (once read), freshness (once measured), contexts, then what it is shared for and whose it is.
 * For a card that is a button the quality link can't sit inside it: the foot keeps a slot and `QualityLink` is placed over it beside the card.
 */
export function Foot({ facts, onOpen, projectId, martId, slot }: { facts: MartFacts; onOpen?: (path: string) => void; projectId?: string; martId: string; slot?: boolean }) {
  const { quality, freshness, contexts, sharing, people } = facts;
  return (
    <div className="gy-vf-foot">
      {quality && (slot
        ? <span className="gy-vf-qslot" data-mark="quality" aria-hidden="true" />
        : <QualityMark facts={facts} onOpen={onOpen} projectId={projectId} martId={martId} />)}
      {freshness.length > 0 && <Mark name="freshness" tone="idle" lines={freshness}><History size={14} aria-hidden="true" /></Mark>}
      <Contexts contexts={contexts} />
      {sharing && <Mark name="shared" tone="idle" lines={[sharing]} className="gy-vf-shared"><Share2 size={14} aria-hidden="true" /></Mark>}
      <People people={people} />
    </div>
  );
}

/** The quality shield: a link to the quality page when the host can open it. */
export function QualityMark({ facts, onOpen, projectId, martId, beside }: { facts: MartFacts; onOpen?: (path: string) => void; projectId?: string; martId: string; beside?: boolean }) {
  const q = facts.quality;
  if (!q) return null;
  const Shield = q.icon;
  return (
    <Mark name="quality" tone={q.tone} lines={q.lines} className={beside ? 'gy-vf-qlink' : ''} onOpen={onOpen} path={projectId ? `/ui/${projectId}/data-marts/${martId}/quality` : undefined}>
      <Shield size={14} className={q.spin ? 'gy-vf-spin' : undefined} aria-hidden="true" />
    </Mark>
  );
}
