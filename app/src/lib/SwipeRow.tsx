// A row you can swipe either way, like Apple Reminders and Notes.
// - Swipe left: Delete. Swipe right: complete (Bought / Done), or put back if already ticked.
// - A short swipe opens the button: tap it. A long swipe (past 60% of the row) does it straight away.
// - Swipe back, or tap the row, to close it.
// Built on React Native's own PanResponder, so it works on the web app and on phones.
import { useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, font } from "./theme";

const BUTTON = 84;

/** When the last swipe on any row happened. A tap straight after a swipe is the end of that swipe, not a tap. */
let lastSwipe = 0;
export const justSwiped = () => Date.now() - lastSwipe < 500;

export function SwipeRow({
  children,
  onDelete,
  onComplete,
  completeLabel = "Done",
  disabled,
}: {
  children: ReactNode;
  onDelete: () => void;
  onComplete?: () => void;
  completeLabel?: string;
  disabled?: boolean;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const offset = useRef(0); // where the row rests: 0 (closed), -BUTTON (Delete open) or +BUTTON (complete open)
  const width = useRef(320);
  const [open, setOpen] = useState(false);
  // Set during a swipe; a click that ends a swipe is swallowed (web sends one after a mouse drag).
  const swiped = useRef(false);

  const settle = (to: number) => {
    offset.current = to;
    setOpen(to !== 0);
    Animated.spring(x, { toValue: to, useNativeDriver: false, bounciness: 0, speed: 20 }).start();
  };

  // Slide the row off one side, then run the action.
  const finish = (side: -1 | 1, action: () => void) => {
    Animated.timing(x, { toValue: side * width.current, duration: 160, useNativeDriver: false }).start(() => {
      offset.current = 0;
      x.setValue(0);
      setOpen(false);
      action();
    });
  };
  const remove = () => finish(-1, onDelete);
  const complete = () => onComplete && finish(1, onComplete);

  const pan = useRef(
    PanResponder.create({
      // Only take over for a mostly sideways drag, so scrolling the list still works.
      // "Capture" takes the drag before the row's own tap handler sees it, so a swipe never also counts as a tap.
      onMoveShouldSetPanResponderCapture: (_e, g) => !disabled && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: () => {
        swiped.current = true;
        lastSwipe = Date.now();
      },
      onPanResponderMove: (_e, g) => {
        const at = offset.current + g.dx;
        x.setValue(onComplete ? at : Math.min(0, at));
      },
      onPanResponderRelease: (_e, g) => {
        lastSwipe = Date.now();
        setTimeout(() => (swiped.current = false), 50);
        const at = offset.current + g.dx;
        // A long swipe acts at once, so it must be clearly long: past 60% of the row and at least 200px.
        const long = Math.max(width.current * 0.6, 200);
        if (at < -long) remove();
        else if (at < -BUTTON / 2) settle(-BUTTON);
        else if (onComplete && at > long) complete();
        else if (onComplete && at > BUTTON / 2) settle(BUTTON);
        else settle(0);
      },
      onPanResponderTerminate: () => settle(offset.current),
    }),
  ).current;

  return (
    <View style={s.wrap} onLayout={(e) => (width.current = e.nativeEvent.layout.width)}>
      <View style={s.behind}>
        <View style={[s.half, { backgroundColor: onComplete ? colors.done : colors.red, alignItems: "flex-start" }]}>
          {onComplete ? (
            <Pressable accessibilityRole="button" aria-label={completeLabel} onPress={complete} style={s.button}>
              <Text style={s.buttonText}>{completeLabel}</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={[s.half, { backgroundColor: colors.red, alignItems: "flex-end" }]}>
          <Pressable accessibilityRole="button" aria-label="Delete" onPress={remove} style={s.button}>
            <Text style={s.buttonText}>Delete</Text>
          </Pressable>
        </View>
      </View>
      <Animated.View
        style={[s.front, { transform: [{ translateX: x }] }]}
        {...pan.panHandlers}
        // Web only: stop the click that a browser fires at the end of a mouse drag.
        {...({ onClickCapture: (e: any) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); } } } as object)}
      >
        {children}
        {open ? <Pressable aria-label="Close" style={StyleSheet.absoluteFill} onPress={() => settle(0)} /> : null}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "relative", overflow: "hidden" },
  behind: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" },
  half: { flex: 1, justifyContent: "center" },
  button: { width: BUTTON, height: "100%", alignItems: "center", justifyContent: "center" },
  buttonText: { fontFamily: font.semibold, fontSize: 15, color: colors.paper },
  front: { backgroundColor: colors.cream },
});
