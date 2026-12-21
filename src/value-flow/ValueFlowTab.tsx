import { useEffect, useState, type ReactNode } from 'react';
import { criticalClass } from './rules';
import { unplaced } from './tree';
import type { ValueFlowState } from '../setup/useSetup';
import { Sheet } from '../ui/Sheet';
import { FlowBoard } from './FlowBoard';

interface Props {
  state: ValueFlowState;
  martIcons: Record<string, string | null>;
  panel: (classId: string, close: () => void, onOpenSetup?: () => void) => ReactNode;
  /** Switches Settings to the Setup tab; the target metric's fact and plan are set there. */
  onOpenSetup?: () => void;
}

/** The Value flow tab: the tree of classes and links, ending at the Company level critical class, with the selected class edited in a sheet. */
export function ValueFlowTab({ state, martIcons, panel, onOpenSetup }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const { open } = state;
  useEffect(() => { open(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { flow } = state.draft;
  const { target } = state;
  const current = selected && flow.classes.some((c) => c.id === selected) ? selected : null;
  const criticalId = criticalClass(flow, state.goal)?.id ?? null;
  // every class but the critical one is still in the tray: say what to do with them
  const allInTray = !state.readOnly && criticalId !== null && flow.classes.length > 1 && unplaced(flow, criticalId).length === flow.classes.length - 1;
  const flowWarnings = state.warnings.filter((w) => w.classId === null);

  return (
    <div className="gy-vf">
      <div className="gy-vf-main">
        {state.notice && <p className="gy-vf-note">{state.notice}</p>}
        {state.skipped.map((t) => <p key={t} className="gy-vf-note gy-vf-warntxt">Not added: {t} has no single primary key</p>)}
        {flowWarnings.map((w, i) => <p key={i} className="gy-vf-note gy-vf-warntxt">{w.text}</p>)}
        {allInTray && <p className="gy-vf-note">Drag each class onto the class it leads to</p>}
        <FlowBoard
          flow={flow} target={target} criticalId={criticalId} graph={state.graph} warnings={state.warnings} readOnly={state.readOnly} selectedId={current} martIcons={martIcons}
          onSelect={setSelected} onChange={(next) => state.edit({ flow: next })}
        >
          <span className="gy-vf-hint">{state.readOnly ? 'Click a card to see its metrics.' : 'Drag a class onto the class it leads to, or drag either end of an arrow to another card. Click a card to edit it.'}</span>
          <div className="gy-vf-legend">
            <span>Dots per metric: <i className="gy-vf-dot" />Fact <i className="gy-vf-dot" />Plan <i className="gy-vf-dot gy-vf-fc" />Forecast</span>
            <span><i className="gy-vf-dot gy-vf-no" />Not set</span>
            <span><span className="gy-vf-star">★</span>Target metric</span>
          </div>
        </FlowBoard>
      </div>
      {current && (
        <Sheet
          title={flow.classes.find((c) => c.id === current)?.name ?? ''}
          description={current === criticalId ? 'Company level critical class' : 'Class of the value tree'}
          // the card may have moved between the free zone and the tree meanwhile, or be gone after Remove class
          returnTo={() => document.querySelector<HTMLElement>(`[data-class-id="${current}"]`) ?? document.querySelector<HTMLElement>('.gy-vf-loose .gy-vf-add')}
          onClose={() => setSelected(null)}
        >
          {panel(current, () => setSelected(null), onOpenSetup)}
        </Sheet>
      )}
    </div>
  );
}
