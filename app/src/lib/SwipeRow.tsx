// A row you can swipe left to reveal Delete, like Apple Reminders and Notes.
// - A short swipe left opens it: tap Delete.
// - A long swipe left (past half the row) deletes straight away.
// - Swipe right, or tap the row, to close it.
// Built on React Native's own PanResponder, so it works on the web app and on phones.
import { useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, font } from "./theme";

const BUTTON = 84;

/** When the last swipe on any row happened. A tap straight after a swipe is the end of that swipe, not a tap. */
let lastSwipe = 0;
export const justSwiped = () => Date.now() - lastSwipe < 500;

export function SwipeRow({ children, onDelete, disabled }: { children: ReactNode; onDelete: () => void; disabled?: boolean }) {
  const x = useRef(new Animated.Value(0)).current;
  const offset = useRef(0); // where the row rests: 0 (closed) or -BUTTON (open)
  const width = useRef(320);
  const [open, setOpen] = useState(false);
  // Set during a swipe; a click that ends a swipe is swallowed (web sends one after a mouse drag).
  const swiped = useRef(false);

  const settle = (to: number) => {
    offset.current = to;
    setOpen(to !== 0);
    Animated.spring(x, { toValue: to, useNativeDriver: false, bounciness: 0, speed: 20 }).start();
  };

  const remove = () => {
    Animated.timing(x, { toValue: -width.current, duration: 160, useNativeDriver: false }).start(() => {
      offset.current = 0;
      x.setValue(0);
      setOpen(false);
      onDelete();
    });
  };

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
        x.setValue(Math.min(0, offset.current + g.dx));
      },
      onPanResponderRelease: (_e, g) => {
        lastSwipe = Date.now();
        setTimeout(() => (swiped.current = false), 50);
        const at = offset.current + g.dx;
        if (at < -width.current * 0.5) remove();
        else if (at < -BUTTON / 2) settle(-BUTTON);
        else settle(0);
      },
      onPanResponderTerminate: () => settle(offset.current),
    }),
  ).current;

  return (
    <View style={s.wrap} onLayout={(e) => (width.current = e.nativeEvent.layout.width)}>
      <View style={s.behind}>
        <Pressable accessibilityRole="button" aria-label="Delete" onPress={remove} style={s.deleteButton}>
          <Text style={s.deleteText}>Delete</Text>
        </Pressable>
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
  behind: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "flex-end", justifyContent: "center", backgroundColor: colors.red },
  deleteButton: { width: BUTTON, height: "100%", alignItems: "center", justifyContent: "center" },
  deleteText: { fontFamily: font.semibold, fontSize: 15, color: colors.paper },
  front: { backgroundColor: colors.cream },
});
