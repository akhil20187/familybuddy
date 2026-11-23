// One of your private chats with Buddy.
import { useLocalSearchParams } from "expo-router";
import { ChatView } from "@/lib/ChatView";
import { Page } from "@/lib/ui";

export default function Chat() {
  const chat = Number(useLocalSearchParams<{ id: string }>().id);
  return (
    <Page>
      <ChatView key={chat} chat={chat} />
    </Page>
  );
}
