import { DecisionIcon } from '@/components/decisions/decision-icon';
import { ACTION_TRANSLATION_KEYS } from '@/components/polls/proposals/inline-proposal/proposal-metadata.constants';
import { type PollActionType } from '@/types/poll-action.types';
import { useTranslation } from 'react-i18next';

interface Props {
  action: PollActionType;
  current: number;
  total: number;
}

export const ProposalSteps = ({ action, current, total }: Props) => {
  const { t } = useTranslation();

  return (
    <div className="decision-surface flex items-center gap-3 rounded-2xl px-3 py-2">
      <DecisionIcon name={action} className="size-12" />
      <div className="min-w-0 flex-1 space-y-2 pr-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold">
          {t(ACTION_TRANSLATION_KEYS[action])}
          <span role="status" className="decision-caption text-xs font-medium">
            {t('proposals.labels.step', { current, total })}
          </span>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              className={`h-1.5 flex-1 rounded-full ${index < current ? 'bg-foreground' : 'decision-well'}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
