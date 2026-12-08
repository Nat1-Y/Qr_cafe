import React from "react";
import { ChevronUp } from "@/components/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { WaiterCartSidebar } from "./WaiterCartSidebar";

type CartProps = React.ComponentProps<typeof WaiterCartSidebar>;

interface MobileCartDialogProps extends Omit<CartProps, "isMobile"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Phones and tablets: a bar at the bottom shows the count and total; tap it to see the order. */
export const MobileCartDialog: React.FC<MobileCartDialogProps> = ({ open, onOpenChange, ...cart }) => {
  const totalQuantity = cart.orderItems.reduce((sum, item) => sum + item.quantity, 0);
  if (totalQuantity === 0 && !open) return null;

  return (
    <>
      <div
        className="fixed inset-x-0 bottom-0 z-40 px-3 pt-2 lg:hidden"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="mx-auto flex h-16 w-full max-w-xl animate-rise items-center gap-3 rounded-full bg-primary pr-6 pl-2 text-primary-foreground shadow-glow transition-colors outline-none hover:bg-primary-hover focus-visible:ring-4 focus-visible:ring-ring motion-reduce:animate-none">
          <span
            key={totalQuantity}
            className="flex size-12 animate-pop items-center justify-center rounded-full bg-white/20 text-lg font-semibold motion-reduce:animate-none">
            {totalQuantity}
          </span>
          <span className="flex-1 text-left text-[17px] font-semibold">{cart.formatCurrency(cart.calculateTotal())}</span>
          <span className="text-base font-semibold">See order</span>
          <ChevronUp className="size-5 opacity-80" />
        </button>
      </div>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-md flex-col gap-0 overflow-hidden p-0">
          <DialogTitle className="sr-only">The order</DialogTitle>
          <WaiterCartSidebar isMobile {...cart} />
        </DialogContent>
      </Dialog>
    </>
  );
};

export default MobileCartDialog;
