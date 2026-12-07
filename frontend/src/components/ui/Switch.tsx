import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as React from 'react';
import { cn } from '@/lib/cn';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'group peer inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-slate-300 dark:bg-slate-600 transition-colors duration-200 data-[state=checked]:bg-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      style={{ transitionTimingFunction: 'cubic-bezier(0.34, 1.36, 0.64, 1)' }}
      className="pointer-events-none block h-6 w-6 translate-x-0 rounded-full bg-white shadow-sm transition-transform duration-200 group-active:scale-x-110 data-[state=checked]:translate-x-5"
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = 'Switch';
