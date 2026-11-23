// Me → Files: every file in the family's chats, from Buddy or added by someone.
// Every grown-up sees them all and can delete any (the family chose this); kids see theirs on the iPad.
import { ScrollView, Text, View } from "react-native";
import { BackLink } from "@/lib/BackLink";
import { FilesList } from "@/lib/FilesList";
import { Page, styles } from "@/lib/ui";

export default function Files() {
  return (
    <Page>
      <ScrollView contentContainerStyle={{ paddingTop: 20, paddingBottom: 28, gap: 16 }}>
        <BackLink label="Me" fallback="/me" />
        <View style={{ gap: 6 }}>
          <Text style={styles.title}>Files</Text>
          <Text style={styles.body}>
            Everything sent in the family's chats: files Buddy made or found, and ones people added. Every grown-up can
            see and delete them. Family papers live in Lists → Family papers.
          </Text>
        </View>
        <FilesList canDelete />
      </ScrollView>
    </Page>
  );
}
