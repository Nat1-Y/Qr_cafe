import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        destructive: "bg-destructive-soft text-destructive hover:bg-destructive/15",
        outline: "bg-card text-foreground shadow-soft hover:bg-row-hover",
        secondary: "bg-muted text-foreground hover:bg-secondary/70",
        ghost: "text-foreground hover:bg-muted",
        link: "rounded-none text-primary underline-offset-4 hover:underline",
        // A chosen option in a group, e.g. Cash / Card / telebirr.
        selected: "bg-primary/[0.07] text-primary",
        // A quiet brand action, for buttons repeated on every row of a list.
        soft: "bg-primary/[0.07] text-primary hover:bg-primary/[0.12]",
      },
      size: {
        default: "h-10 px-5",
        sm: "h-8 px-3.5 text-meta",
        lg: "h-11 px-6",
        // The big POS "Charge" button.
        charge: "h-[52px] px-8 text-base",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
