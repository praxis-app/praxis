// Ref: https://ui.shadcn.com/docs/components/switch

import { cn } from '@/lib/shared.utils';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { type ComponentProps } from 'react';

const Switch = ({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) => (
  <SwitchPrimitive.Root
    data-slot="switch"
    className={cn(
      'peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 border-control-edge inline-flex h-[1.15rem] w-8 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      data-slot="switch-thumb"
      className={cn(
        'bg-background dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground ring-control-edge pointer-events-none block size-4 rounded-full shadow-sm ring-1 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0',
      )}
    />
  </SwitchPrimitive.Root>
);

export { Switch };
