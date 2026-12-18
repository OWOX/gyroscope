import type { KeyboardEvent as ReactKey } from 'react';
import type { ClassNode } from '../types';
import type { MartInfo } from './Card';
import { MartIcon } from './MartIcon';

/** A class as a name and its icon only; the goal is larger and outlined in blue. */
export function OntologyCard({ cls, mart, goal, onPick }: { cls: ClassNode; mart?: MartInfo; goal: boolean; onPick?: () => void }) {
  const sel = !onPick ? {} : {
    role: 'button', tabIndex: 0,
    onClick: onPick,
    onKeyDown: (e: ReactKey<HTMLElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onPick();
    },
  };
  return (
    <div className="gy-ocard" data-class-id={cls.id} data-goal={String(goal)} {...sel}>
      <span className="gy-logo"><MartIcon icon={mart?.icon} size={goal ? 28 : 22} /></span>
      <span className="gy-ocard-title">{goal && <span className="gy-sr">Goal: </span>}{cls.title}</span>
    </div>
  );
}
