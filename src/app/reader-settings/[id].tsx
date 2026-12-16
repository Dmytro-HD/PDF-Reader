import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import Slider from "@react-native-community/slider";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Button, IconButton, errorMessage, styles } from "../../components/ui";
import { useTheme } from "../../theme/ThemeProvider";
import {
  DEFAULT_PREFERENCES,
  MAX_WIDTH,
  MIN_WIDTH,
  normalizePreferences,
  type ReaderPreferences,
} from "../../domain/reader";
import {
  deletePreset,
  getPreferences,
  getPresets,
  savePreferences,
  savePreset,
  type ReaderPreset,
} from "../../services/storage";

function RangeRow({
  label,
  value,
  min,
  max,
  suffix = "%",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.row, { justifyContent: "space-between" }]}>
        <Text style={{ color: colors.text, fontSize: 15 }}>{label}</Text>
        <Text style={{ color: colors.accent, fontSize: 15, fontWeight: "600" }}>
          {Math.round(value)}
          {suffix}
        </Text>
      </View>
      <Slider
        accessibilityLabel={label}
        minimumValue={min}
        maximumValue={max}
        step={1}
        value={value}
        onValueChange={onChange}
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.line}
        thumbTintColor={colors.accent}
        style={{ height: 40 }}
      />
    </View>
  );
}
export default function ReaderSettingsScreen() {
  const { id, page: pageParam } = useLocalSearchParams<{
    id: string;
    page?: string;
  }>();
  const page = Math.max(1, Number(pageParam) || 1);
  const { colors } = useTheme();
  const [draft, setDraft] = useState<ReaderPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState("");
  const [scope, setScope] = useState<"document" | "page">("document");
  const [presets, setPresets] = useState<ReaderPreset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    let active = true;
    void Promise.all([getPreferences(id), getPresets()])
      .then(([prefs, values]) => {
        if (active) {
          setDraft(prefs);
          setPresets(values);
          setReady(true);
        }
      })
      .catch((error) => {
        if (active) setFailure(errorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [id]);
  const change = (next: ReaderPreferences) => {
    const value = normalizePreferences(next);
    setDraft(value);
  };
  const apply = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await savePreferences(id, draft);
      router.back();
    } catch (error) {
      Alert.alert("Не вдалося зберегти", errorMessage(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, [id, draft]);
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          void apply();
          return true;
        },
      );
      return () => subscription.remove();
    }, [ready, apply]),
  );
  const crop =
    scope === "page"
      ? (draft.overrides[String(page)] ?? draft.crop)
      : draft.crop;
  const setCrop = (side: "left" | "right", value: number) => {
    const next = { ...crop, [side]: value / 100 };
    change(
      scope === "page"
        ? { ...draft, overrides: { ...draft.overrides, [page]: next } }
        : { ...draft, crop: next },
    );
  };
  const card = {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 18,
    gap: 16,
    borderWidth: 1,
    borderColor: colors.line,
  };
  const title = (text: string) => (
    <Text
      style={{
        fontSize: 13,
        fontWeight: "700",
        color: colors.muted,
        marginTop: 4,
      }}
    >
      {text}
    </Text>
  );
  const choice = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        paddingHorizontal: 12,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 9,
        backgroundColor: selected ? colors.accent : colors.soft,
      }}
    >
      <Text
        style={{
          color: selected ? colors.onAccent : colors.text,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View
        style={[
          styles.row,
          {
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderBottomWidth: 1,
            borderColor: colors.line,
          },
        ]}
      >
        <IconButton
          icon="arrow-back"
          label="Назад до документа"
          onPress={() => (ready ? void apply() : router.back())}
        />
        <Text
          style={{
            fontSize: 20,
            fontWeight: "600",
            color: colors.text,
            flex: 1,
          }}
        >
          Вигляд сторінки
        </Text>
      </View>
      {!ready ? (
        <View style={{ flex: 1, padding: 24, justifyContent: "center" }}>
          {failure ? (
            <Text style={{ color: colors.danger }}>{failure}</Text>
          ) : (
            <ActivityIndicator color={colors.accent} />
          )}
        </View>
      ) : (
        <>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 16 }}
          >
            {title("РЕЖИМ ЧИТАННЯ")}
            <View style={styles.row}>
              {choice(
                "Безперервний вертикальний",
                draft.mode === "manhwa",
                () => change({ ...draft, mode: "manhwa" }),
              )}
              {choice("Посторінковий", draft.mode === "pages", () =>
                change({ ...draft, mode: "pages" }),
              )}
            </View>
            {title("МАСШТАБ І РОЗТАШУВАННЯ")}
            <View style={card}>
              <RangeRow
                label="Ширина сторінки"
                min={MIN_WIDTH * 100}
                max={MAX_WIDTH * 100}
                value={draft.width * 100}
                onChange={(value) => change({ ...draft, width: value / 100 })}
              />
              <View style={styles.row}>
                <Button
                  secondary
                  style={{ flex: 1 }}
                  onPress={() => change({ ...draft, width: 1, pan: 0.5 })}
                >
                  За шириною
                </Button>
                <Button
                  secondary
                  style={{ flex: 1 }}
                  onPress={() =>
                    change({
                      ...draft,
                      width: Math.min(MAX_WIDTH, draft.width + 0.25),
                    })
                  }
                >
                  +25%
                </Button>
              </View>
              <RangeRow
                label="Горизонтальна позиція"
                min={0}
                max={100}
                value={draft.pan * 100}
                onChange={(value) => change({ ...draft, pan: value / 100 })}
              />
              <Text
                style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}
              >
                У читачі розведи або зведи два пальці для зміни масштабу. Двома
                пальцями також можна змістити сторінку.
              </Text>
            </View>
            {title("БОКОВІ ПОЛЯ")}
            <View style={card}>
              <View style={styles.row}>
                {choice("Весь PDF", scope === "document", () =>
                  setScope("document"),
                )}
                {choice("Сторінка " + page, scope === "page", () =>
                  setScope("page"),
                )}
              </View>
              <RangeRow
                label="Обрізати зліва"
                min={0}
                max={40}
                value={crop.left * 100}
                onChange={(value) => setCrop("left", value)}
              />
              <RangeRow
                label="Обрізати справа"
                min={0}
                max={40}
                value={crop.right * 100}
                onChange={(value) => setCrop("right", value)}
              />
              <Button
                secondary
                onPress={() => {
                  if (scope === "page") {
                    const overrides = { ...draft.overrides };
                    delete overrides[String(page)];
                    change({ ...draft, overrides });
                  } else change({ ...draft, crop: { left: 0, right: 0 } });
                }}
              >
                Скинути поля
              </Button>
            </View>
            {title("ПРОМІЖОК МІЖ СТОРІНКАМИ")}
            <View style={styles.row}>
              {choice("Без проміжків", draft.gap === 0, () =>
                change({ ...draft, gap: 0 }),
              )}
              {choice("Невеликий", draft.gap === 12, () =>
                change({ ...draft, gap: 12 }),
              )}
            </View>
            {title("ПРЕСЕТИ")}
            <View style={card}>
              <Text
                style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}
              >
                Збережи поточний вигляд, щоб застосовувати його до інших PDF.
              </Text>
              <View style={styles.row}>
                <TextInput
                  accessibilityLabel="Назва пресета"
                  value={presetName}
                  onChangeText={setPresetName}
                  maxLength={60}
                  placeholder="Наприклад, Вузькі поля"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    { flex: 1, color: colors.text, borderColor: colors.line },
                  ]}
                />
                <IconButton
                  icon="add-outline"
                  label="Зберегти пресет"
                  disabled={!presetName.trim() || busy}
                  onPress={() => {
                    setBusy(true);
                    void savePreset(presetName, draft, page)
                      .then((values) => {
                        setPresets(values);
                        setPresetName("");
                      })
                      .catch((error) =>
                        Alert.alert(
                          "Не вдалося зберегти пресет",
                          errorMessage(error),
                        ),
                      )
                      .finally(() => setBusy(false));
                  }}
                />
              </View>
              <Button
                secondary
                onPress={() => change(normalizePreferences(null))}
              >
                Стандартний вигляд
              </Button>
              {presets.map((preset) => (
                <View
                  key={preset.id}
                  style={[styles.row, { paddingVertical: 6 }]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={"Застосувати пресет " + preset.name}
                    onPress={() =>
                      change({ ...preset.preferences, overrides: {} })
                    }
                    style={{
                      flex: 1,
                      minHeight: 48,
                      justifyContent: "center",
                      gap: 4,
                    }}
                  >
                    <Text
                      style={{
                        color: colors.text,
                        fontWeight: "600",
                        fontSize: 16,
                      }}
                    >
                      {preset.name}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 12 }}>
                      {Math.round(preset.preferences.width * 100)}% · поля{" "}
                      {Math.round(preset.preferences.crop.left * 100)}/
                      {Math.round(preset.preferences.crop.right * 100)}%
                    </Text>
                  </Pressable>
                  <IconButton
                    icon="trash-outline"
                    label={"Видалити пресет " + preset.name}
                    disabled={busy}
                    onPress={() =>
                      Alert.alert("Видалити пресет?", preset.name, [
                        { text: "Скасувати", style: "cancel" },
                        {
                          text: "Видалити",
                          style: "destructive",
                          onPress: () => {
                            void deletePreset(preset.id)
                              .then(setPresets)
                              .catch((error) =>
                                Alert.alert("Помилка", errorMessage(error)),
                              );
                          },
                        },
                      ])
                    }
                  />
                </View>
              ))}
            </View>
          </ScrollView>
          <View
            style={{
              padding: 16,
              borderTopWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.surface,
            }}
          >
            <Button disabled={busy} onPress={() => void apply()}>
              Застосувати
            </Button>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}
