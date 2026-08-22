export interface MenuTheme {
  primary: string;
  secondary: string;
  background: string;
  cardBackground: string;
  text: string;
  accent: string;
  fontFamily: string;
  tagline: string;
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
    typeof v.tagline === "string"
  );
}
