import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          50: "#f4f7fb",
          100: "#e6ecf5",
          200: "#cbd7e8",
          300: "#a3b7d4",
          400: "#7291bd",
          500: "#5276a9",
          600: "#405e8d",
          700: "#354c72",
          800: "#2d4060",
          900: "#0b1b33",
          950: "#071223",
        },
        brand: {
          50: "#eef3ff",
          100: "#e0e9ff",
          200: "#c7d5fe",
          300: "#a5b8fc",
          400: "#8193f8",
          500: "#5e6cf2",
          600: "#4247e6",
          700: "#3536cb",
          800: "#2d30a4",
          900: "#2b2f81",
        },
        violet2: {
          400: "#a78bfa",
          500: "#8b5cf6",
          600: "#7c3aed",
        },
      },
      boxShadow: {
        soft: "0 1px 2px rgba(11,27,51,0.06), 0 8px 24px -12px rgba(11,27,51,0.12)",
        lift: "0 2px 4px rgba(11,27,51,0.08), 0 16px 40px -16px rgba(11,27,51,0.18)",
        glow: "0 0 0 1px rgba(94,108,242,0.25), 0 12px 40px -12px rgba(94,108,242,0.45)",
      },
      fontFamily: {
        sans: [
          "Inter",
          "var(--font-sans)",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        scanline: {
          "0%": { top: "0%" },
          "50%": { top: "100%" },
          "100%": { top: "0%" },
        },
      },
      animation: {
        shimmer: "shimmer 1.8s linear infinite",
        scanline: "scanline 2.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
