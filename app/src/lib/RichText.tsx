// Buddy writes a little Markdown: **bold**, *italic*, `code`, "- " bullets, "1. " numbers and
// "# " headings. This shows it as formatting instead of the raw symbols. Anything else stays as
// plain text, so nothing Buddy writes can turn into a link or a picture by surprise.
import { Fragment, type ReactNode } from "react";
import { StyleSheet, Text, View, type TextStyle } from "react-native";
import { colors, font } from "./theme";

/** **bold**, __bold__, *italic* and `code` inside one line. */
function inline(line: string, base: TextStyle): ReactNode[] {
  const parts: ReactNode[] = [];
  // (No look-behind: older iPad Safari can't read it. _single underscores_ are left as they are.)
  const pattern = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*?)\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(line))) {
    if (match.index > last) parts.push(line.slice(last, match.index));
    const [, , bold1, bold2, code, italic] = match;
    if (bold1 ?? bold2) parts.push(<Text key={key++} style={[base, s.bold]}>{bold1 ?? bold2}</Text>);
    else if (code) parts.push(<Text key={key++} style={[base, s.code]}>{code}</Text>);
    else parts.push(<Text key={key++} style={[base, s.italic]}>{italic}</Text>);
    last = match.index + match[0].length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

type Block =
  | { kind: "para"; lines: string[] }
  | { kind: "bullet" | "number"; mark: string; text: string; depth: number }
  | { kind: "heading"; text: string }
  | { kind: "gap" };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^(\s*)[-*•]\s+(.*)$/.exec(line);
    const number = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if (!line.trim()) out.push({ kind: "gap" });
    else if (heading) out.push({ kind: "heading", text: heading[1] });
    else if (bullet) out.push({ kind: "bullet", mark: "•", text: bullet[2], depth: bullet[1].length >= 2 ? 1 : 0 });
    else if (number) out.push({ kind: "number", mark: number[2] + ".", text: number[3], depth: number[1].length >= 2 ? 1 : 0 });
    else {
      const prev = out[out.length - 1];
      if (prev?.kind === "para") prev.lines.push(line);
      else out.push({ kind: "para", lines: [line] });
    }
  }
  // No space at the very start or end, and never two gaps in a row.
  return out.filter((b, i) => b.kind !== "gap" || (i > 0 && i < out.length - 1 && out[i - 1].kind !== "gap"));
}

export function RichText({ text, style }: { text: string; style: TextStyle }) {
  return (
    <View style={{ gap: 2 }}>
      {blocks(text).map((b, i) => {
        if (b.kind === "gap") return <View key={i} style={{ height: 6 }} />;
        if (b.kind === "heading") return <Text key={i} style={[style, s.heading]}>{inline(b.text, style)}</Text>;
        if (b.kind === "para") {
          return (
            <Text key={i} style={style}>
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j ? "\n" : ""}
                  {inline(l, style)}
                </Fragment>
              ))}
            </Text>
          );
        }
        return (
          <View key={i} style={[s.item, { paddingLeft: b.depth * 16 }]}>
            <Text style={[style, s.mark, b.kind === "number" && s.number]}>{b.mark}</Text>
            <Text style={[style, { flex: 1 }]}>{inline(b.text, style)}</Text>
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bold: { fontFamily: font.bold },
  italic: { fontStyle: "italic" },
  code: { fontFamily: "Menlo, Consolas, monospace", backgroundColor: colors.fill, fontSize: 14 },
  heading: { fontFamily: font.bold, fontSize: 16, paddingTop: 2 },
  item: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  mark: { width: 12, color: colors.meta },
  number: { width: 22, textAlign: "right" },
});
