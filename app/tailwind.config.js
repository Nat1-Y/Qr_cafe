/** @type {import('tailwindcss').Config} */

// "Fresh air" tokens live in src/index.css as HSL triplets.
const token = (name) => `hsl(var(--${name}) / <alpha-value>)`;
// Tokens that already carry their own alpha (see index.css).
const alphaToken = (name) => `hsl(var(--${name}))`;

export default {
  darkMode: ["class"],
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        border: token("border"),
        input: token("input"),
        ring: alphaToken("ring"),
        background: token("background"),
        foreground: token("foreground"),
        body: token("body"),
        "row-hover": token("row-hover"),
        overlay: alphaToken("overlay"),
        primary: {
          DEFAULT: token("primary"),
          foreground: token("primary-foreground"),
          hover: token("primary-hover"),
        },
        secondary: {
          DEFAULT: token("secondary"),
          foreground: token("secondary-foreground"),
        },
        destructive: {
          DEFAULT: token("destructive"),
          foreground: token("destructive-foreground"),
          soft: alphaToken("destructive-soft"),
        },
        muted: {
          DEFAULT: token("muted"),
          foreground: token("muted-foreground"),
        },
        accent: {
          DEFAULT: token("accent"),
          foreground: token("accent-foreground"),
        },
        maroon: token("maroon"),
        gold: {
          DEFAULT: token("gold"),
          foreground: token("gold-foreground"),
        },
        wine: token("wine"),
        ink: token("ink"),
        highlight: {
          DEFAULT: token("highlight"),
          foreground: token("highlight-foreground"),
        },
        popover: {
          DEFAULT: token("popover"),
          foreground: token("popover-foreground"),
        },
        card: {
          DEFAULT: token("card"),
          foreground: token("card-foreground"),
        },
        paper: {
          DEFAULT: token("paper"),
          foreground: token("paper-foreground"),
        },
        success: {
          DEFAULT: token("success"),
          foreground: token("success-foreground"),
          soft: alphaToken("success-soft"),
        },
        warning: {
          DEFAULT: token("warning"),
          foreground: token("warning-foreground"),
          soft: alphaToken("warning-soft"),
        },
        info: {
          DEFAULT: token("info"),
          foreground: token("info-foreground"),
          soft: alphaToken("info-soft"),
        },
        chart: {
          1: token("chart-1"),
          2: token("chart-2"),
          3: token("chart-3"),
          4: token("chart-4"),
          5: token("chart-5"),
        },
        sidebar: {
          DEFAULT: token("sidebar"),
          foreground: token("sidebar-foreground"),
          muted: token("sidebar-muted"),
          primary: token("sidebar-primary"),
          "primary-foreground": token("sidebar-primary-foreground"),
          accent: token("sidebar-accent"),
          "accent-foreground": token("sidebar-accent-foreground"),
          border: alphaToken("sidebar-border"),
          ring: alphaToken("sidebar-ring"),
        },
      },
      ringColor: {
        DEFAULT: alphaToken("ring"),
      },
      borderRadius: {
        card: "var(--radius)",
        field: "14px",
      },
      boxShadow: {
        pop: "var(--shadow-pop)",
        soft: "var(--shadow-soft)",
        glow: "var(--shadow-glow)",
      },
      fontFamily: {
        sans: ['"Figtree Variable"', '"Noto Sans Ethiopic Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        title: ["32px", { lineHeight: "40px", letterSpacing: "-0.025em", fontWeight: "500" }],
        section: ["18px", { lineHeight: "26px", fontWeight: "600" }],
        kpi: ["28px", { lineHeight: "34px", letterSpacing: "-0.02em", fontWeight: "500" }],
        base: ["15px", { lineHeight: "22px" }],
        meta: ["13px", { lineHeight: "18px" }],
        eyebrow: ["12px", { lineHeight: "16px", fontWeight: "600" }],
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        rise: 'rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
        'sheet-in': 'sheetIn 0.2s ease-out',
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
      keyframes: {
        rise: {
          '0%': { opacity: '0', transform: 'translate3d(0, 10px, 0)' },
          '100%': { opacity: '1', transform: 'none' },
        },
        sheetIn: {
          '0%': { transform: 'translateX(24px)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
    },
  },
  plugins: [],
}
