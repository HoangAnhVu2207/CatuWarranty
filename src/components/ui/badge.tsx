import * as React from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm leading-[1.35] font-semibold tabular-nums transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-border bg-card text-foreground',
        terracotta:
          'border-primary/25 bg-accent text-accent-foreground',
        success:
          'border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
        warning:
          'border-amber-600/25 bg-amber-500/12 text-amber-800 dark:text-amber-300',
        destructive:
          'border-red-600/25 bg-red-500/12 text-red-700 dark:text-red-400',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({className, variant, ...props}: BadgeProps) {
  return <span className={cn(badgeVariants({variant}), className)} {...props} />;
}

export {Badge, badgeVariants};
