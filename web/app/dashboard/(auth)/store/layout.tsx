import { StoreShell } from "@/components/store/store-shell";

// Every Store page shares the coloured Store tabs on top.
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return <StoreShell>{children}</StoreShell>;
}
