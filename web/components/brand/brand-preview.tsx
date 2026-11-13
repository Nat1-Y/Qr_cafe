"use client";

import { useState } from "react";
import { BarChart3Icon, BellIcon, ClipboardListIcon, HomeIcon, SoupIcon } from "lucide-react";

import { BrandBadge } from "@/components/brand/brand-badge";
import { brandStyle } from "@/lib/brand-theme";
import { PLATFORM } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * A small, true-to-life picture of the system in a given brand: a staff
 * screen with a guest's phone resting on it. Uses the very theme the system
 * will apply (lib/brand-theme.ts), scoped to this box.
 */
export function BrandPreview({ name, color, logoSrc }: { name: string; color: string | null; logoSrc: string | null }) {
  const [mode, setMode] = useState<"light" | "dark">("light");
  const shown = name.trim() || "Your business";

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-medium text-foreground">Live preview</p>
        <div role="radiogroup" aria-label="Preview theme" className="inline-flex rounded-full bg-muted p-0.5 text-xs">
          {(["light", "dark"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "rounded-full px-3 py-1 font-medium capitalize transition-colors",
                mode === m ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
              )}>
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="relative pb-16">
        {/* ---------- Staff screen ---------- */}
        <div
          aria-hidden
          style={brandStyle(color, mode) as React.CSSProperties}
          className={cn(
            "overflow-hidden rounded-2xl bg-background text-body shadow-pop ring-1 ring-black/[0.04] transition-colors duration-300 select-none",
            mode === "dark" && "dark",
          )}>
          <div className="flex h-[17.5rem] text-[11px]">
            <div className="flex w-[34%] flex-col gap-1 border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground">
              <div className="mb-3 flex items-center gap-2">
                <BrandBadge src={logoSrc} name={shown} className="size-7 text-[10px]" />
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-[11.5px] font-semibold text-foreground">{shown}</p>
                  <p className="truncate text-[9px] text-sidebar-muted">{PLATFORM.product}</p>
                </div>
              </div>
              {[
                { icon: HomeIcon, label: "Home", active: true },
                { icon: ClipboardListIcon, label: "Orders" },
                { icon: SoupIcon, label: "Menu" },
                { icon: BarChart3Icon, label: "Reports" },
              ].map(({ icon: Icon, label, active }) => (
                <div
                  key={label}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-2 py-1.5",
                    active ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "text-sidebar-foreground",
                  )}>
                  <Icon className={cn("size-3.5", active && "text-sidebar-primary")} />
                  {label}
                </div>
              ))}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-semibold text-accent">Today</p>
                  <p className="text-[15px] font-semibold tracking-tight text-foreground">Good morning</p>
                </div>
                <BellIcon className="size-3.5 text-muted-foreground" />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  ["Orders", "128"],
                  ["Money in", "24,560"],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-card p-2.5 shadow-soft">
                    <p className="text-[9.5px] text-muted-foreground">{k}</p>
                    <p className="text-[15px] font-semibold text-foreground">{v}</p>
                    <div className="mt-1.5 h-1 rounded-full bg-muted">
                      <div className="h-full w-2/3 rounded-full bg-chart-1" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground">New order</span>
                <span className="rounded-lg bg-secondary px-3 py-1.5 font-medium text-secondary-foreground">Export</span>
                <span className="ml-auto inline-flex h-4 w-7 items-center rounded-full bg-primary p-0.5">
                  <span className="ml-auto size-3 rounded-full bg-primary-foreground" />
                </span>
              </div>
              <div className="space-y-1.5">
                {["Table 4 · Macchiato ×2", "Table 7 · Shiro, Juice"].map((row, i) => (
                  <div key={row} className="flex items-center justify-between rounded-lg bg-card px-2.5 py-1.5 shadow-soft">
                    <span className="truncate text-foreground">{row}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-medium", i === 0 ? "bg-highlight text-highlight-foreground" : "bg-muted text-muted-foreground")}>
                      {i === 0 ? "New" : "Served"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ---------- Guest phone (always light, like the real guest page) ---------- */}
        <div aria-hidden className="absolute right-5 bottom-0 w-[9.5rem] rounded-[1.6rem] bg-[#0f1115] p-[5px] shadow-[0_20px_40px_-18px_rgb(15_23_42/0.55)]">
          <div style={brandStyle(color, "light") as React.CSSProperties} className="overflow-hidden rounded-[1.3rem] bg-background px-3 pt-4 pb-3 text-center text-[9px]">
            <BrandBadge src={logoSrc} name={shown} className="mx-auto size-9 text-xs" />
            <p className="mt-2 truncate text-[11.5px] font-bold text-primary">{shown}</p>
            <p className="mt-0.5 text-muted-foreground">Which table are you at?</p>
            <div className="mt-2.5 grid grid-cols-3 gap-1">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <span
                  key={n}
                  className={cn("rounded-md py-1.5 font-semibold", n === 2 ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-soft")}>
                  {n}
                </span>
              ))}
            </div>
            <span className="mt-2.5 block rounded-lg bg-primary py-1.5 font-semibold text-primary-foreground">See the menu</span>
          </div>
        </div>
      </div>
    </div>
  );
}
