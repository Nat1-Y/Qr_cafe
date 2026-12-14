"use client";

import Link from "next/link";

// Shown for any address that does not exist. A client page so the words
// follow the chosen language like every other screen.
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="space-y-4 text-center">
        <p className="text-title font-medium text-foreground">Page not found</p>
        <p className="text-muted-foreground">This page does not exist or has moved.</p>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-full bg-primary px-5 font-semibold text-primary-foreground"
        >
          Go to the start page
        </Link>
      </div>
    </main>
  );
}
