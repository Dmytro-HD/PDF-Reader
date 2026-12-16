import { memo } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { Icon, IconButton, formatSize } from "./ui";
import { useTheme } from "../theme/ThemeProvider";
import type { DocumentRecord } from "../services/storage";

export const PdfCover = memo(function PdfCover({ uri }: { uri?: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: 44,
        height: 64,
        borderRadius: 5,
        overflow: "hidden",
        backgroundColor: colors.soft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          resizeMode="cover"
          style={{ width: 44, height: 64 }}
          fadeDuration={0}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Icon name="document-text-outline" color={colors.accent} size={24} />
      )}
    </View>
  );
});
function progress(row: DocumentRecord) {
  return row.pages
    ? Math.min(100, Math.round(((row.page - 1 + row.ratio) / row.pages) * 100))
    : 0;
}
export const DocumentRow = memo(function DocumentRow({
  item,
  cover,
  open,
  onMenu,
}: {
  item: DocumentRecord;
  cover?: string;
  open: (document: DocumentRecord) => void;
  onMenu: (document: DocumentRecord) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 10,
        padding: 12,
        height: 112,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Відкрити " + item.name}
        onPress={() => open(item)}
        style={{
          flex: 1,
          flexDirection: "row",
          gap: 12,
          alignItems: "center",
        }}
      >
        <PdfCover uri={cover} />
        <View style={{ flex: 1, gap: 6 }}>
          <Text
            numberOfLines={2}
            style={{
              color: colors.text,
              fontSize: 15,
              fontWeight: "600",
              lineHeight: 21,
            }}
          >
            {item.name}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            {formatSize(item.size)}
            {item.pages ? " · " + item.pages + " стор." : ""}
            {item.favorite ? " · ★" : ""}
          </Text>
          {item.openedAt > 0 && (
            <View
              style={{
                height: 2,
                backgroundColor: colors.line,
                borderRadius: 1,
              }}
            >
              <View
                style={{
                  height: 2,
                  backgroundColor: colors.accent,
                  width: Math.max(1, progress(item)) + "%",
                }}
              />
            </View>
          )}
        </View>
      </Pressable>
      <IconButton
        icon="ellipsis-vertical"
        label={"Дії з " + item.name}
        onPress={() => onMenu(item)}
      />
    </View>
  );
});
