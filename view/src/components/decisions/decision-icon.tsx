import artwork from '@/assets/images/decision-icons.webp';
import { cn } from '@/lib/shared.utils';
import { type PollActionType } from '@/types/poll-action.types';

type IconName = PollActionType | 'proposal' | 'poll' | 'discussion';

const positions = {
  general: '0% 0%',
  'change-settings': '50% 0%',
  'change-role': '100% 0%',
  'create-role': '0% 50%',
  'plan-event': '50% 50%',
  test: '100% 50%',
  proposal: '0% 100%',
  poll: '50% 100%',
  discussion: '100% 100%',
} satisfies Record<IconName, string>;

interface Props {
  name: IconName;
  className?: string;
}

export const DecisionIcon = ({ name, className }: Props) => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-block size-8 shrink-0 bg-size-[300%_300%] bg-no-repeat',
      className,
    )}
    style={{
      backgroundImage: `url(${artwork})`,
      backgroundPosition: positions[name],
    }}
  />
);
