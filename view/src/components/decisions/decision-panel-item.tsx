import { DecisionIcon } from '@/components/decisions/decision-icon';
import { Progress } from '@/components/ui/progress';
import { truncate } from '@/lib/text.utils';
import { useVotingDeadlineLabel } from '@/hooks/use-voting-deadline-label';
import { type ActiveDecisionRes } from '@/types/decision.types';
import { useTranslation } from 'react-i18next';
import { LuCheck, LuClock3 } from 'react-icons/lu';
import { MdForum, MdTag } from 'react-icons/md';
import { Link } from 'react-router-dom';

interface Props {
  decision: ActiveDecisionRes;
  serverPath: string;
}

export const DecisionPanelItem = ({ decision, serverPath }: Props) => {
  const { t } = useTranslation();
  const { label: deadlineLabel } = useVotingDeadlineLabel(decision.closingAt);

  const ChannelIcon = decision.channelType === 'forum' ? MdForum : MdTag;
  const opensForumDecision = decision.channelType === 'forum';

  const responsePercentage =
    decision.memberCount > 0
      ? Math.min(100, (decision.responseCount / decision.memberCount) * 100)
      : 0;

  const decisionPath =
    opensForumDecision && decision.forumPostId
      ? `${serverPath}/c/${decision.channelId}/posts/${decision.forumPostId}`
      : `${serverPath}/c/${decision.channelId}`;

  return (
    <Link
      to={decisionPath}
      state={opensForumDecision ? undefined : { decisionId: decision.id }}
      className="decision-control block rounded-2xl p-4 transition-colors"
      aria-label={t('decisions.actions.openDecision', {
        type: t(`decisions.labels.${decision.pollType}`),
        channel: decision.channelName,
      })}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="decision-caption flex items-center gap-1.5 text-xs font-medium">
          <DecisionIcon name={decision.pollType} />
          {t(`decisions.labels.${decision.pollType}`)}
        </span>

        {decision.hasResponded && (
          <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <LuCheck className="size-3.5" />
            {t('decisions.labels.responded')}
          </span>
        )}
      </div>

      <p className="mt-2 line-clamp-2 text-sm leading-5 font-medium">
        {truncate(decision.body || t('decisions.labels.untitled'), 60)}
      </p>

      <div className="decision-caption mt-2 flex items-center gap-1 text-xs">
        <ChannelIcon className="size-3.5 shrink-0" />
        <span className="truncate">{decision.channelName}</span>
      </div>

      <div className="mt-3 space-y-1.5">
        <div className="decision-caption flex items-center justify-between text-xs">
          <span>{t('decisions.labels.responses')}</span>
          <span>
            {decision.responseCount}/{decision.memberCount}
          </span>
        </div>
        <Progress
          value={responsePercentage}
          aria-label={t('decisions.labels.responses')}
          aria-valuenow={responsePercentage}
          className="decision-well bg-decision h-2 [&>div]:transition-none"
        />
      </div>

      <div className="decision-caption mt-3 flex items-center gap-1 text-xs">
        <LuClock3 className="size-3.5 shrink-0" />
        <span>{deadlineLabel ?? t('decisions.labels.noDeadline')}</span>
      </div>
    </Link>
  );
};
