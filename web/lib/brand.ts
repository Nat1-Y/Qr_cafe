// Logo colours for places CSS variables can't reach: the browser theme-color
// meta and the PWA manifests. Mirrors the tokens in app/globals.css.
export const BRAND = {
  canvas: "#F7F2EF",
  canvasNight: "#140C0C",
  sidebar: "#630C0D",
  sidebarNight: "#0F0808",
} as const;

// The café's name. Amharic is the headline; the Latin spelling is the subtitle
// and the fallback wherever Ethiopic can't render (receipts, OS app names).
export const BRAND_NAME = {
  am: "ፍቅሬ ኩንስፓኛ",
  en: "Fikre Kunspagna",
  full: "ፍቅሬ ኩንስፓኛ · Fikre Kunspagna",
} as const;
