import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const alertVariants = cva('flex flex-col gap-1 rounded-md border px-3 py-2 text-sm', {
  variants: {
    variant: {
      default: 'border-border bg-surface-muted text-fg',
      danger: 'border-danger/40 bg-danger/10 text-danger-text',
      warning: 'border-warning/40 bg-warning/10 text-warning-text',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
})

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, ...props }: AlertProps) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />
}

export function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('font-medium', className)} {...props} />
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('text-fg-muted', className)} {...props} />
}

export { alertVariants }
