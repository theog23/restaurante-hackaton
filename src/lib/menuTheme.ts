export type MenuLayout = "elegant" | "modern" | "minimal";

export const MENU_LAYOUTS: MenuLayout[] = ["elegant", "modern", "minimal"];

export interface MenuTheme {
  primary: string;
  secondary: string;
  background: string;
  cardBackground: string;
  text: string;
  accent: string;
  fontFamily: string;
  tagline: string;
  layout: MenuLayout;
  [key: string]: string;
}

export function isMenuTheme(value: unknown): value is MenuTheme {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.primary === "string" &&
    typeof v.secondary === "string" &&
    typeof v.background === "string" &&
    typeof v.cardBackground === "string" &&
    typeof v.text === "string" &&
    typeof v.accent === "string" &&
    typeof v.fontFamily === "string" &&
    typeof v.tagline === "string" &&
    typeof v.layout === "string" &&
    (MENU_LAYOUTS as string[]).includes(v.layout)
  );
}
