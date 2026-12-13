import Ionicons from "@expo/vector-icons/Ionicons";
import {
  Pressable,
  Text,
  View,
  StyleSheet,
  Modal,
  ScrollView,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import type { ComponentProps, ReactNode } from "react";
import { useTheme } from "../theme/ThemeProvider";
export type IconName = ComponentProps<typeof Ionicons>["name"];
export function Icon({
  name,
  size = 22,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.text} />;
}
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 46,
        height: 46,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 16,
        backgroundColor: pressed ? colors.soft : "transparent",
        opacity: disabled ? 0.3 : 1,
      })}
    >
      <Icon name={icon} />
    </Pressable>
  );
}
export function Button({
  children,
  icon,
  onPress,
  secondary,
  disabled,
  style,
}: {
  children: string;
  icon?: IconName;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={children}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: secondary ? colors.soft : colors.accent,
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {icon && (
        <Icon
          name={icon}
          color={secondary ? colors.text : colors.onAccent}
          size={20}
        />
      )}
      <Text
        style={{
          color: secondary ? colors.text : colors.onAccent,
          fontWeight: "700",
          fontSize: 15,
        }}
      >
        {children}
      </Text>
    </Pressable>
  );
}
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Закрити вікно"
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: colors.surface }]}
        >
          <View style={styles.row}>
            <Text
              style={{
                color: colors.text,
                fontSize: 22,
                fontWeight: "700",
                flex: 1,
              }}
            >
              {title}
            </Text>
            <IconButton icon="close" label="Закрити" onPress={onClose} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 12, paddingBottom: 20 }}
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
export const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  button: {
    minHeight: 50,
    borderRadius: 16,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  overlay: {
    flex: 1,
    backgroundColor: "#06150EB3",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    paddingBottom: 28,
    maxHeight: "85%",
    gap: 12,
  },
  input: {
    borderWidth: 1,
    minHeight: 50,
    borderRadius: 15,
    paddingHorizontal: 16,
    fontSize: 16,
  },
});
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Не вдалося виконати дію. Спробуй ще раз.";
}
export function formatSize(size: number) {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} КБ`
    : `${(size / (1024 * 1024)).toFixed(1)} МБ`;
}
