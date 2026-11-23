import { useLocalSearchParams } from "expo-router";
import { JoinForm } from "@/lib/JoinForm";

export default function JoinFromLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return <JoinForm code={code} />;
}
