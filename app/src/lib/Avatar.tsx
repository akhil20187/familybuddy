// A person's picture: their photo if one was uploaded, otherwise their first letter on their colour.
import { Image, Text, View } from "react-native";
import { api } from "./api";
import { usePhotos } from "./photos";
import { colors, font } from "./theme";

export function Avatar({ name, size, colour, photoKey, rounded }: {
  name: string;
  size: number;
  colour: string;
  /** "user:<account id>" or "person:<kid id>" */
  photoKey?: string;
  /** Corner radius; a circle when left out. */
  rounded?: number;
}) {
  const versions = usePhotos();
  const radius = rounded ?? size / 2;
  const version = photoKey ? versions[photoKey] : undefined;
  if (photoKey && version) {
    return (
      <Image
        source={{ uri: api.photoUrl(photoKey, version) }}
        accessibilityLabel={`${name}'s photo`}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: colour }}
        resizeMode="cover"
      />
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: colour, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: font.bold, color: colors.paper, fontSize: size * 0.42 }}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}
