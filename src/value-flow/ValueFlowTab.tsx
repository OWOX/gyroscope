import { useEffect, useState, type ReactNode } from 'react';
import { criticalClass, goalSlotText } from './rules';
import type { ValueFlowState } from '../setup/useSetup';
import { Sheet } from '../ui/Sheet';
import { FlowBoard } from './FlowBoard';

interface Props {
  state: ValueFlowState;
  martIcons: Record<string, string | null>;
  panel: (classId: string, close: () => void, onOpenSetup?: () => void) => ReactNode;
  /** Switches Settings to the Setup tab; the critical number's fact and plan are set there. */
  onOpenSetup?: () => void;
}

/** The Funnel tab: the tree of classes and links, ending at the goal class, with the selected class edited in a sheet. */
export function ValueFlowTab({ state, martIcons, panel, onOpenSetup }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const { open } = state;
  useEffect(() => { open(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { flow } = state.draft;
  const { target } = state;
  const current = selected && flow.classes.some((c) => c.id === selected) ? selected : null;
  const criticalId = criticalClass(flow, state.goal)?.id ?? null;
  const flowWarnings = state.warnings.filter((w) => w.classId === null);

  return (
    <div className="gy-vf">
      <div className="gy-vf-main">
        {state.notice && <p className="gy-vf-note">{state.notice}</p>}
        {state.skipped.map((t) => <p key={t} className="gy-vf-note gy-vf-warntxt">Not added: {t} has no primary key</p>)}
        {flowWarnings.map((w, i) => <p key={i} className="gy-vf-note gy-vf-warntxt">{w.text}</p>)}
        <FlowBoard
          flow={flow} target={target} criticalId={criticalId} emptyText={goalSlotText(state.goal, state.savedGoal === undefined ? state.goal : state.savedGoal, state.graph)} graph={state.graph} quality={state.quality} projectId={state.projectId} onOpen={state.openPath} warnings={state.warnings} readOnly={state.readOnly} selectedId={current} martIcons={martIcons}
          onSelect={setSelected} onChange={(next) => state.edit({ flow: next })}
        />
      </div>
      {current && (
        <Sheet
          title={flow.classes.find((c) => c.id === current)?.name ?? ''}
          description={current === criticalId ? 'Goal of the funnel' : 'Class of the value tree'}
          // the card may have moved between the row and the tree meanwhile, or be gone after Remove class
          returnTo={() => document.querySelector<HTMLElement>(`[data-class-id="${current}"]`) ?? document.querySelector<HTMLElement>('.gy-vf-row .gy-vf-add')}
          onClose={() => setSelected(null)}
        >
          {panel(current, () => setSelected(null), onOpenSetup)}
        </Sheet>
      )}
    </div>
  );
}
