import { WaiterOrdersGate } from "@/components/waiter/WaiterOrdersGate";

// Only when the owner lets waiters see their orders and money.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <WaiterOrdersGate>{children}</WaiterOrdersGate>;
}
