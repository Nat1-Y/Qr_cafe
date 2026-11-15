import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-[background-color,color,box-shadow,transform] duration-200 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-glow hover:-translate-y-px hover:bg-primary-hover motion-reduce:hover:translate-y-0",
        destructive: "bg-destructive-soft text-destructive hover:bg-destructive/15",
        outline: "bg-card text-foreground shadow-soft ring-1 ring-primary/[0.06] hover:text-primary",
        secondary: "bg-primary/[0.06] text-foreground hover:bg-primary/10",
        ghost: "text-foreground hover:bg-primary/[0.06]",
        link: "rounded-none text-primary underline-offset-4 hover:underline",
        // A chosen option in a group, e.g. Cash / Card / telebirr.
        selected: "bg-highlight text-highlight-foreground",
        // A quiet brand action, for buttons repeated on every row of a list.
        soft: "bg-highlight text-highlight-foreground hover:bg-primary/15",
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
