import { DecisionIcon } from '@/components/decisions/decision-icon';
import { api } from '@/client/api-client';
import { updateActiveDecisionCache } from '@/components/decisions/decisions-panel.utils';
import { AttachedImageList } from '@/components/images/attached-image-list';
import { HiddenPollLabel } from '@/components/moderation/hidden-poll-label';
import { PollFeedItem } from '@/components/polls/poll-feed-item';
import { PollMenu } from '@/components/polls/poll-menu';
import { PollVoteBreakdown } from '@/components/polls/poll-vote-breakdown';
import { FormattedText } from '@/components/shared/formatted-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Form, FormField, FormItem, FormMessage } from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { MIDDOT_WITH_SPACES } from '@/constants/shared.constants';
import { useModerationAccess } from '@/hooks/use-moderation-access';
import { useServerData } from '@/hooks/use-server-data';
import { useVotingDeadlineLabel } from '@/hooks/use-voting-deadline-label';
import { handleError } from '@/lib/error.utils';
import { cn } from '@/lib/shared.utils';
import {
  type ChannelRes,
  type FeedItemRes,
  type FeedQuery,
} from '@/types/channel.types';
import { type PollOptionRes, type PollRes } from '@/types/poll.types';
import { type CurrentUser } from '@/types/user.types';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  useMutation,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LuCheck, LuCircle, LuSquare } from 'react-icons/lu';
import * as z from 'zod';

const inlinePollFormSchema = z.object({
  selectedOptions: z.array(z.string()),
});

type InlinePollFormSchema = z.infer<typeof inlinePollFormSchema>;

interface Props {
  poll: PollRes;
  channel: ChannelRes;
  feedQueryKey: QueryKey;
  me?: CurrentUser;
  onPollChange?: () => void;
  onOpenThread?: () => void;
  onCopyThreadLink?: () => void;
  onImageLoad?: () => void;
}

export const InlinePoll = ({
  poll,
  channel,
  feedQueryKey,
  onPollChange,
  onOpenThread,
  onCopyThreadLink,
  onImageLoad,
  me,
}: Props) => {
  const { t } = useTranslation();
  const { serverId } = useServerData();
  const { canModerateContent } = useModerationAccess();
  const queryClient = useQueryClient();

  const { id, body, options, config, stage, myVote, votes } = poll;
  const isMultipleChoice = config?.multipleChoice ?? false;
  const isClosed = stage === 'closed';
  const hasVoted = !!myVote?.pollOptionIds?.length;
  const totalVotes = votes?.length ?? 0;

  const [showResults, setShowResults] = useState(hasVoted || isClosed);
  const [showVoteBreakdown, setShowVoteBreakdown] = useState(false);

  const { hasEnded: deadlineHasEnded, label: deadlineLabel } =
    useVotingDeadlineLabel(config?.closingAt, !isClosed);

  const form = useForm<InlinePollFormSchema>({
    resolver: zodResolver(inlinePollFormSchema),
    defaultValues: {
      selectedOptions: myVote?.pollOptionIds ?? [],
    },
  });

  const updateFeedCache = (newMyVote: typeof myVote) => {
    queryClient.setQueryData<FeedQuery>(feedQueryKey, (old) => {
      if (!old) {
        return old;
      }
      const pages = old.pages.map((page) => ({
        feed: page.feed.map((item: FeedItemRes) => {
          if (
            item.id !== id ||
            item.type !== 'poll' ||
            item.pollType !== 'poll'
          ) {
            return item;
          }

          let updatedVotes = item.votes;
          let updatedOptions = item.options;

          if (!myVote && newMyVote) {
            updatedVotes = [
              ...item.votes,
              { id: newMyVote.id, pollOptionIds: newMyVote.pollOptionIds },
            ];
            updatedOptions = item.options?.map((option) => ({
              ...option,
              voteCount: newMyVote.pollOptionIds?.includes(option.id)
                ? option.voteCount + 1
                : option.voteCount,
            }));
          }
          if (myVote && !newMyVote) {
            updatedVotes = item.votes.filter((vote) => vote.id !== myVote.id);
            updatedOptions = item.options?.map((option) => ({
              ...option,
              voteCount: myVote.pollOptionIds?.includes(option.id)
                ? option.voteCount - 1
                : option.voteCount,
            }));
          }

          return {
            ...item,
            votes: updatedVotes,
            options: updatedOptions,
            myVote: newMyVote,
          };
        }),
      }));
      return { pages, pageParams: old.pageParams };
    });
  };

  const { mutate: submitVote, isPending: isSubmitting } = useMutation({
    mutationFn: async (values: InlinePollFormSchema) => {
      if (!serverId) {
        throw new Error('Server ID is required');
      }
      if (myVote?.id) {
        await api.updateVote(serverId, channel.id, id, myVote.id, {
          pollOptionIds: values.selectedOptions,
        });
        return { voteId: myVote.id, selectedOptions: values.selectedOptions };
      }
      const { vote } = await api.createVote(serverId, channel.id, id, {
        pollOptionIds: values.selectedOptions,
      });
      return { voteId: vote.id, selectedOptions: values.selectedOptions };
    },
    onSuccess: ({ voteId, selectedOptions }) => {
      updateFeedCache({
        id: voteId,
        pollOptionIds: selectedOptions,
      });
      queryClient.invalidateQueries({
        queryKey: ['poll-option-voters', serverId, channel.id, id],
      });
      updateActiveDecisionCache(queryClient, serverId, id, (decision) => ({
        ...decision,
        responseCount: decision.responseCount + (myVote ? 0 : 1),
        hasResponded: true,
      }));
      onPollChange?.();
    },
    onError: (error: Error) => {
      handleError(error);
    },
  });

  const { mutate: removeVote, isPending: isRemoving } = useMutation({
    mutationFn: async () => {
      if (!serverId || !myVote?.id) {
        throw new Error('Cannot remove vote');
      }
      return api.deleteVote(serverId, channel.id, id, myVote.id);
    },
    onSuccess: () => {
      form.setValue('selectedOptions', []);
      updateFeedCache(undefined);
      queryClient.invalidateQueries({
        queryKey: ['poll-option-voters', serverId, channel.id, id],
      });
      updateActiveDecisionCache(queryClient, serverId, id, (decision) => ({
        ...decision,
        responseCount: Math.max(0, decision.responseCount - 1),
        hasResponded: false,
      }));
      onPollChange?.();
    },
    onError: (error: Error) => {
      handleError(error);
    },
  });

  useEffect(() => {
    if (hasVoted || isClosed) {
      // Delay to trigger the width transition after mount
      const timeout = setTimeout(() => setShowResults(true), 50);
      return () => clearTimeout(timeout);
    }
    setShowResults(false);
  }, [hasVoted, isClosed]);

  const handleOptionToggle = (optionId: string) => {
    const currentOptions = form.getValues('selectedOptions');
    const isSelected = currentOptions.includes(optionId);

    if (isMultipleChoice) {
      if (isSelected) {
        form.setValue(
          'selectedOptions',
          currentOptions.filter((id) => id !== optionId),
        );
      } else {
        form.setValue('selectedOptions', [...currentOptions, optionId]);
      }
    } else {
      form.setValue('selectedOptions', isSelected ? [] : [optionId]);
    }
  };

  const handleSubmit = () => {
    const selectedOptions = form.getValues('selectedOptions');
    if (poll.hiddenAt || selectedOptions.length === 0) {
      return;
    }
    submitVote({ selectedOptions });
  };

  const isPending = isSubmitting || isRemoving;
  const canSelectOption =
    !hasVoted && !isClosed && !poll.hiddenAt && !isPending;
  const selectedOptions = form.watch('selectedOptions');

  const getVotePercentage = (option: PollOptionRes) => {
    const totalOptionSelections =
      options?.reduce((sum, option) => sum + option.voteCount, 0) ?? 0;

    const voteDenominator = isMultipleChoice
      ? totalOptionSelections
      : totalVotes;

    const votePercentage =
      voteDenominator > 0
        ? Math.round((option.voteCount / voteDenominator) * 100)
        : 0;

    return votePercentage;
  };

  return (
    <PollFeedItem
      poll={poll}
      me={me}
      onOpenThread={onOpenThread}
      canModerate={canModerateContent}
    >
      <Card className="relative max-w-full min-w-0 gap-3.5 rounded-2xl px-3 py-3.5 pt-2.5 shadow-(--floating-shadow)">
        {((onOpenThread && onCopyThreadLink) || canModerateContent) && (
          <PollMenu
            poll={poll}
            channelId={channel.id}
            canModerate={canModerateContent}
            onOpenThread={onOpenThread}
            onCopyThreadLink={onCopyThreadLink}
          />
        )}

        {poll.hiddenAt && <HiddenPollLabel stage={stage} />}

        <div className="decision-caption flex items-center gap-1.5 text-sm font-medium">
          <DecisionIcon name="poll" className="size-7" />
          {t('polls.labels.poll')}
        </div>
        {body && (
          <FormattedText
            text={body}
            className={cn('pb-1', onOpenThread && 'pr-8')}
          />
        )}

        {poll.images.length > 0 && (
          <AttachedImageList
            images={poll.images}
            channelId={channel.id}
            pollId={poll.id}
            onImageLoad={onImageLoad}
            className="-mx-3"
            imageClassName="max-h-128 rounded-lg object-contain"
          />
        )}

        <Form {...form}>
          <form
            className="max-w-full min-w-0"
            onSubmit={form.handleSubmit(handleSubmit)}
          >
            {!isClosed && (
              <Label className="text-muted-foreground mb-3 text-sm font-normal">
                {isMultipleChoice
                  ? t('polls.labels.selectMultiple')
                  : t('polls.labels.selectOne')}
              </Label>
            )}

            <FormField
              control={form.control}
              name="selectedOptions"
              render={() => (
                <FormItem
                  className={cn(
                    'gap-3',
                    canSelectOption && 'decision-surface rounded-3xl p-3',
                  )}
                >
                  {options?.map((option) => {
                    const isSelected = selectedOptions.includes(option.id);
                    const votePercentage = getVotePercentage(option);

                    return (
                      <div
                        key={option.id}
                        role="button"
                        aria-pressed={canSelectOption ? isSelected : undefined}
                        aria-disabled={
                          !hasVoted && !isClosed && !canSelectOption
                        }
                        tabIndex={canSelectOption ? 0 : -1}
                        onClick={() => {
                          if (canSelectOption) {
                            handleOptionToggle(option.id);
                          }
                        }}
                        onKeyDown={(event) => {
                          if (
                            canSelectOption &&
                            (event.key === 'Enter' || event.key === ' ')
                          ) {
                            event.preventDefault();
                            handleOptionToggle(option.id);
                          }
                        }}
                        className={cn(
                          'relative flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-md border px-3 py-2.5 text-left transition-colors',
                          canSelectOption
                            ? 'decision-control rounded-2xl'
                            : isSelected
                              ? 'border-primary bg-primary/10'
                              : 'border-input bg-background',
                          isPending && 'cursor-not-allowed opacity-50',
                          canSelectOption && 'cursor-pointer',
                        )}
                      >
                        {(hasVoted || isClosed) && (
                          <div
                            className={cn(
                              'absolute inset-y-0 left-0 transition-all duration-500 ease-out motion-reduce:transition-none',
                              isSelected
                                ? 'bg-primary/15'
                                : 'bg-muted-foreground/10',
                            )}
                            style={{
                              width: showResults ? `${votePercentage}%` : '0%',
                            }}
                          />
                        )}
                        <div className="relative z-10 min-w-0 flex-1">
                          <span className="block min-w-0 text-sm font-medium wrap-anywhere">
                            {option.text}
                          </span>
                          {(hasVoted || isClosed) && (
                            <button
                              type="button"
                              className="text-muted-foreground block cursor-pointer text-xs"
                              onClick={(event) => {
                                event.stopPropagation();
                                setShowVoteBreakdown(true);
                              }}
                            >
                              <span className="font-medium">
                                {votePercentage}%
                              </span>
                              {MIDDOT_WITH_SPACES}
                              {t('polls.labels.totalVotes', {
                                count: option.voteCount,
                              })}
                            </button>
                          )}
                        </div>
                        {(!isClosed || isSelected) && (
                          <div className="relative z-10 shrink-0 self-center">
                            {isSelected ? (
                              <div
                                className={cn(
                                  'bg-primary text-primary-foreground flex size-5 items-center justify-center forced-colors:bg-[HighlightText] forced-colors:text-[Highlight]',
                                  isMultipleChoice && !hasVoted
                                    ? 'rounded-sm'
                                    : 'rounded-full',
                                )}
                              >
                                <LuCheck className="size-3" />
                              </div>
                            ) : isMultipleChoice ? (
                              <LuSquare className="text-muted-foreground size-5 rounded-sm" />
                            ) : (
                              <LuCircle className="text-muted-foreground size-5" />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <FormMessage />
                </FormItem>
              )}
            />

            {!isClosed && (
              <div className="mt-4">
                {hasVoted ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPending || !!poll.hiddenAt}
                    onClick={() => removeVote()}
                    className="w-full"
                  >
                    {t('polls.actions.removeVote')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canSelectOption || selectedOptions.length === 0}
                    onClick={handleSubmit}
                    className="w-full"
                  >
                    {t('polls.actions.vote')}
                  </Button>
                )}
              </div>
            )}
          </form>
        </Form>

        <Separator className="my-1" />

        <div className="text-muted-foreground text-sm">
          <button
            type="button"
            className="cursor-pointer"
            onClick={() => setShowVoteBreakdown(true)}
          >
            {t('polls.labels.totalVotes', { count: totalVotes })}
          </button>
          {isClosed || deadlineHasEnded ? (
            <>
              {MIDDOT_WITH_SPACES}
              <span
                title={
                  config?.closingAt
                    ? t('polls.labels.closedAt', {
                        date: new Date(config.closingAt).toLocaleString(
                          undefined,
                          { dateStyle: 'medium', timeStyle: 'short' },
                        ),
                      })
                    : undefined
                }
              >
                {t('polls.labels.closed')}
              </span>
            </>
          ) : (
            <>
              {config?.closingAt && (
                <>
                  {MIDDOT_WITH_SPACES}
                  <span
                    title={new Date(config.closingAt).toLocaleString(
                      undefined,
                      { dateStyle: 'medium', timeStyle: 'short' },
                    )}
                  >
                    {deadlineLabel}
                  </span>
                </>
              )}
              {!config?.closingAt && (
                <>
                  {MIDDOT_WITH_SPACES}
                  <span className="text-lg">{t('time.infinity')}</span>
                </>
              )}
            </>
          )}
        </div>

        <PollVoteBreakdown
          poll={poll}
          channelId={channel.id}
          open={showVoteBreakdown}
          onOpenChange={setShowVoteBreakdown}
        />
      </Card>
    </PollFeedItem>
  );
};
