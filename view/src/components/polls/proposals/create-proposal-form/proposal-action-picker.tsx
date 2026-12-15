import { DecisionIcon } from '@/components/decisions/decision-icon';
import { ACTION_TRANSLATION_KEYS } from '@/components/polls/proposals/inline-proposal/proposal-metadata.constants';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FormControl } from '@/components/ui/form';
import {
  POLL_ACTION_TYPE,
  isAvailableProposalAction,
} from '@/constants/poll-action.constants';
import { type PollActionType } from '@/types/poll-action.types';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCheck, LuChevronRight } from 'react-icons/lu';

interface Props {
  value: PollActionType | '';
  onChoose: (action: PollActionType) => void;
}

export const ProposalActionPicker = ({ value, onChoose }: Props) => {
  const title = useRef<HTMLHeadingElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const { t } = useTranslation();

  return (
    <Dialog>
      <FormControl>
        <DialogTrigger className="decision-control flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm font-semibold">
          <DecisionIcon name={value || 'proposal'} className="size-12" />
          <span className="flex-1">
            {value
              ? t(ACTION_TRANSLATION_KEYS[value])
              : t('proposals.placeholders.action')}
            <span className="decision-caption mt-0.5 block text-xs font-normal">
              {value
                ? t(`proposals.actionEffects.${value}`)
                : t('proposals.descriptions.chooseAction')}
            </span>
          </span>
          <LuChevronRight className="mr-1 size-5" />
        </DialogTrigger>
      </FormControl>
      <DialogContent
        className="bg-decision w-full gap-6 px-5 pt-14 pb-8 md:max-h-[90dvh] md:w-184 md:gap-7 md:p-9"
        closeButtonClassName="decision-control top-5 right-5 rounded-full opacity-100 md:p-2"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (selected.current ?? title.current)?.focus();
        }}
      >
        <DialogHeader className="gap-1 space-y-0 md:text-center">
          <DialogTitle
            ref={title}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight outline-none"
          >
            {t('proposals.headers.chooseAction')}
          </DialogTitle>
          <DialogDescription className="decision-caption">
            {t('proposals.descriptions.chooseAction')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5">
          {POLL_ACTION_TYPE.map((action) => (
            <DialogClose
              key={action}
              ref={value === action ? selected : undefined}
              disabled={!isAvailableProposalAction(action)}
              type="button"
              aria-pressed={value === action}
              aria-label={t(ACTION_TRANSLATION_KEYS[action])}
              aria-description={t(`proposals.actionEffects.${action}`)}
              onClick={() => onChoose(action)}
              className="decision-control disabled:border-foreground/15 relative flex flex-col items-center rounded-3xl px-2 py-4 disabled:cursor-not-allowed disabled:shadow-none md:px-4 md:py-5"
            >
              {value === action && (
                <span className="bg-foreground text-background absolute top-3 right-3 rounded-full p-1">
                  <LuCheck
                    aria-hidden="true"
                    className="size-3.5"
                    strokeWidth={3}
                  />
                </span>
              )}
              <DecisionIcon
                name={action}
                className="decision-object size-20 md:size-24"
              />
              <span className="mt-2 text-sm font-semibold tracking-tight md:text-base">
                {t(ACTION_TRANSLATION_KEYS[action])}
              </span>
              <span className="decision-caption mt-1 text-xs leading-4 text-balance md:text-sm">
                {t(`proposals.actionEffects.${action}`)}
              </span>
            </DialogClose>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
