import { WaiterReceiptsGate } from "@/components/waiter/WaiterReceiptsGate";

// Only when the owner turned on "Waiters send bank receipts".
export default function Layout({ children }: { children: React.ReactNode }) {
  return <WaiterReceiptsGate>{children}</WaiterReceiptsGate>;
}
