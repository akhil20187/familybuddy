// Colours from Look F (see docs/design-audit-2026-11-23.md); type from the Family Buddy website: Gabarito for headings and the logo, Onest for everything else.
export const colors = {
  cream: "#FBF9F4",
  paper: "#FFFFFF",
  ink: "#1A1A1A",
  /** Section headings and inactive tabs. */
  soft: "#6B675E",
  /** Small grey text: subtitles, meta, tips. */
  meta: "#5F5B53",
  /** Chevrons and the faintest marks. */
  faint: "#8C887E",
  line: "#E8E4DA",
  /** Soft fill for quiet buttons. */
  fill: "#F3F0E8",
  /** For filled things: buttons, avatars, the logo. */
  red: "#C8392B",
  /** For red text and links. */
  redText: "#B8321F",
  redDark: "#8E2618",
  /** Swipe-to-complete background. */
  done: "#1E6B3C",
  /** My chat bubbles. */
  mine: "#1A1A1A",
  buddy: "#FFFFFF",
};

export const font = {
  regular: "Onest_400Regular",
  medium: "Onest_500Medium",
  semibold: "Onest_600SemiBold",
  bold: "Onest_700Bold",
  heavy: "Onest_800ExtraBold",
  /** Headings, as on the Family Buddy website. */
  display: "Gabarito_800ExtraBold",
  /** The logo lettering, as on the website. */
  logo: "Gabarito_700Bold",
};

// Each person gets their own colour for their initial and name, as in the designs.
const PEOPLE = ["#1E6B3C", "#2F6DB5", "#8A4FB0", "#B8321F", "#9A6A12", "#2D7F86"];

export function personColour(name: string) {
  let n = 0;
  for (const ch of name.toLowerCase()) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return PEOPLE[n % PEOPLE.length];
}
