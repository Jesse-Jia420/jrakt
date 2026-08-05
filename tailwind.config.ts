import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx,mdx}"],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        serif: ["var(--font-serif)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      colors: {
        // Letterboxd-inspired palette
        ink: {
          50: "#f7f7f5",
          100: "#e8e8e4",
          200: "#cfcfc9",
          300: "#a9a9a0",
          400: "#7d7d74",
          500: "#5b5b54",
          600: "#3f3f3a",
          700: "#2a2a27",
          800: "#1a1a18",
          900: "#0f0f0e",
        },
        accent: {
          // Letterboxd-style orange/red
          DEFAULT: "#ff8000",
          50: "#fff4e6",
          100: "#ffe4c2",
          500: "#ff8000",
          600: "#e67300",
          700: "#b35c00",
        },
        leaf: {
          // Subtle green for "watched"
          DEFAULT: "#40b869",
          500: "#40b869",
          600: "#2f9c54",
        },
        danger: {
          DEFAULT: "#e74c3c",
          500: "#e74c3c",
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: "hsl(var(--card))",
        "card-foreground": "hsl(var(--card-foreground))",
        border: "hsl(var(--border))",
        muted: "hsl(var(--muted))",
        "muted-foreground": "hsl(var(--muted-foreground))",
        primary: "hsl(var(--primary))",
        "primary-foreground": "hsl(var(--primary-foreground))",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "slide-up": {
          "0%": { transform: "translateY(8px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
      },
      animation: {
        "fade-in": "fade-in 200ms ease-out",
        "slide-up": "slide-up 300ms ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;