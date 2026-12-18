// My files on the kids' iPad: files from my chats with Buddy. Kids can open them but not delete.
import { ScrollView, StyleSheet, Text } from "react-native";
import { FilesList } from "@/lib/FilesList";
import { colors, font } from "@/lib/theme";

export default function KidFiles() {
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.title}>My files</Text>
      <FilesList canDelete={false} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 24, gap: 16, maxWidth: 760, width: "100%" },
  title: { fontFamily: font.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.2, color: colors.ink },
});
