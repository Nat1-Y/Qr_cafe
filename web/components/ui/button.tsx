import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-transparent bg-clip-padding text-sm font-semibold whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-200 outline-none select-none active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:ring-4 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-glow hover:-translate-y-px hover:bg-primary-hover motion-reduce:hover:translate-y-0",
        outline:
          "bg-card text-foreground shadow-soft ring-1 ring-primary/[0.06] hover:text-primary aria-expanded:text-primary",
        secondary:
          "bg-card text-foreground shadow-soft ring-1 ring-primary/[0.06] hover:text-primary aria-expanded:text-primary",
        ghost: "text-foreground hover:bg-primary/[0.06] aria-expanded:bg-primary/[0.06]",
        destructive: "bg-destructive-soft text-destructive hover:bg-destructive/20",
        link: "rounded-none text-primary underline-offset-4 hover:underline",
        // A chosen option in a group, e.g. Cash / Card / telebirr.
        selected: "bg-highlight text-highlight-foreground",
      },
      size: {
        default: "h-10 px-5",
        xs: "h-7 gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3.5 text-meta [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 px-6",
        // The big POS "Charge" button.
        charge: "h-[52px] px-8 text-base",
        icon: "size-10",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
