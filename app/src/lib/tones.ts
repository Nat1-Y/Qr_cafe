// The same colour set the owner dashboard uses (web/components/layout/sidebar/nav-data.ts),
// so the till and the owner pages look like one product.
// tile/ink: a pale wash with deeper ink, for icons on white cards.
// bold: a solid fill for big cards with white text.
// Written out in full so Tailwind keeps the classes.
export type Tone = { tile: string; ink: string; dot: string; bold: string };

export const tones = {
  sky: { tile: 'bg-[#e4f1fe]', ink: 'text-[#0b72d0]', dot: 'bg-[#0b72d0]', bold: 'bg-[#0b72d0]' },
  mint: { tile: 'bg-[#e1f6ee]', ink: 'text-[#17855c]', dot: 'bg-[#17855c]', bold: 'bg-[#13875c]' },
  peach: { tile: 'bg-[#fff0e4]', ink: 'text-[#c4621b]', dot: 'bg-[#c4621b]', bold: 'bg-[#d9601a]' },
  lilac: { tile: 'bg-[#efeafd]', ink: 'text-[#6a4fc9]', dot: 'bg-[#6a4fc9]', bold: 'bg-[#6a4fc9]' },
  sun: { tile: 'bg-[#fdf5d9]', ink: 'text-[#9a6c00]', dot: 'bg-[#9a6c00]', bold: 'bg-[#b07a00]' },
  sea: { tile: 'bg-[#e0f4f6]', ink: 'text-[#0b7d86]', dot: 'bg-[#0b7d86]', bold: 'bg-[#0b7d86]' },
  rose: { tile: 'bg-[#fdebef]', ink: 'text-[#c23a5b]', dot: 'bg-[#c23a5b]', bold: 'bg-[#c9345a]' },
  red: { tile: 'bg-[#fdeaea]', ink: 'text-[#c62828]', dot: 'bg-[#c62828]', bold: 'bg-[#d32f2f]' },
} satisfies Record<string, Tone>;

/** Tones in a fixed order, for lists that colour each card in turn. */
export const toneCycle: Tone[] = [tones.sky, tones.mint, tones.peach, tones.lilac, tones.sea, tones.sun, tones.rose];
