import { router, useNavigation, type Href } from "expo-router";
import { Pressable, Text } from "react-native";
import { fromIso } from "./dates";
import { styles } from "./ui";

type Previous = { name: string; params?: Record<string, string | undefined> };

/** What to call the screen we'd go back to, so "‹ Back" always says where it goes. */
function nameFor(previous: Previous | undefined, label: string) {
  const p = previous?.params ?? {};
  switch (previous?.name) {
    case "day":
      return p.date ? fromIso(p.date).toLocaleDateString(undefined, { weekday: "long" }) : "Day";
    case "timetable":
      return p.name || "Back";
    case "classes":
      return "Kids' classes";
    case "upload":
      return "Upload";
    case "event":
      return "Event";
    default:
      return label; // the stack's first screen (Month, Lists…) or opened directly
  }
}

/**
 * "‹ Calendar" at the top of a screen. Goes back and names the screen it goes back to;
 * when opened directly it goes to `fallback` and says `label`. With `to`, it resets this tab to
 * `fallback` (its first screen) and then goes to `to` in another tab.
 */
export function BackLink({ label, fallback, to }: { label: string; fallback: Href; to?: Href }) {
  const navigation = useNavigation();
  const state = navigation.getState();
  const previous = state && state.index > 0 ? (state.routes[state.index - 1] as Previous) : undefined;
  // Back within this tab's own screens (so "‹ Lists" really goes to Lists, even if you came
  // from another tab); otherwise to `fallback`.
  const canGoBack = !to && Boolean(previous);
  const shown = to ? label : canGoBack ? nameFor(previous, label) : label;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => {
        if (to) {
          // Leaving this tab for another: put this tab back on its first screen first,
          // so the tab bar opens it fresh next time.
          router.replace(fallback);
          setTimeout(() => router.navigate(to), 0);
        } else if (canGoBack) navigation.goBack();
        else router.replace(fallback);
      }}
    >
      <Text style={styles.link}>‹ {shown}</Text>
    </Pressable>
  );
}
