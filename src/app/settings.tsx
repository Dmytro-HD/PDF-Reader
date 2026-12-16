import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  Icon,
  IconButton,
  errorMessage,
  formatSize,
  styles,
} from "../components/ui";
import { useTheme } from "../theme/ThemeProvider";
import {
  getDocuments,
  getFileLimit,
  getPresets,
  getReaderOptions,
  setReaderOptions,
  setFileLimit,
  type ThemeSetting,
} from "../services/storage";
import { DEFAULT_READER_OPTIONS, type ReaderOptions } from "../domain/reader";
export default function SettingsScreen() {
  const { colors, setting, changeTheme } = useTheme();
  const [limit, setLimit] = useState<75 | 100>(75);
  const [usage, setUsage] = useState({ count: 0, size: 0, presets: 0 });
  const [ready, setReady] = useState(false);
  const [options, setOptions] = useState<ReaderOptions>(DEFAULT_READER_OPTIONS);
  const [optionsBusy, setOptionsBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([
      getFileLimit(),
      getDocuments(),
      getPresets(),
      getReaderOptions(),
    ])
      .then(([value, docs, presets, readerOptions]) => {
        if (active) {
          setLimit(value);
          setOptions(readerOptions);
          setUsage({
            count: docs.length,
            size: docs.reduce((sum, doc) => sum + doc.size, 0),
            presets: presets.length,
          });
          setReady(true);
        }
      })
      .catch((error) => Alert.alert("Помилка", errorMessage(error)));
    return () => {
      active = false;
    };
  }, []);
  const changeOption = (key: keyof ReaderOptions, value: boolean) => {
    if (optionsBusy) return;
    setOptionsBusy(true);
    const next = { ...options, [key]: value };
    void setReaderOptions(next)
      .then(() => setOptions(next))
      .catch((error) => Alert.alert("Помилка", errorMessage(error)))
      .finally(() => setOptionsBusy(false));
  };
  const renderOptions: {
    key: keyof ReaderOptions;
    label: string;
    description: string;
  }[] = [
    {
      key: "autoFullscreen",
      label: "Автоматичний повний екран",
      description: "Відкривати документи з прихованими панелями.",
    },
    {
      key: "panZoomedPage",
      label: "Переміщення збільшеної сторінки",
      description:
        "При ширині понад 100% рухай сторінку одним пальцем у будь-якому напрямку.",
    },
    {
      key: "keepScreenOn",
      label: "Не вимикати екран",
      description: "Екран залишається ввімкненим під час читання.",
    },
    {
      key: "antiAliasing",
      label: "Згладжування (Anti-Aliasing)",
      description: "Додаткове згладжування зображень при масштабуванні.",
    },
    {
      key: "darkPdf",
      label: "Темний режим PDF",
      description:
        "Темне тло й світлий текст. Кольори зображень також змінюються.",
    },
    {
      key: "highQuality",
      label: "Висока якість рендерингу",
      description: "Вища роздільність сторінок. Використовує більше пам’яті.",
    },
  ];
  const section = (title: string) => (
    <Text
      style={{
        color: colors.muted,
        fontWeight: "600",
        fontSize: 13,
        marginTop: 8,
      }}
    >
      {title}
    </Text>
  );
  const card = {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden" as const,
  };
  const themes: {
    value: ThemeSetting;
    label: string;
    icon: "contrast-outline" | "sunny-outline" | "moon-outline";
  }[] = [
    { value: "system", label: "Системна", icon: "contrast-outline" },
    { value: "light", label: "Світла", icon: "sunny-outline" },
    { value: "dark", label: "Темна", icon: "moon-outline" },
  ];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View
        style={[
          styles.row,
          {
            padding: 12,
            borderBottomWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <IconButton
          icon="arrow-back"
          label="Назад"
          onPress={() => router.back()}
        />
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: "600" }}>
          Налаштування
        </Text>
      </View>
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
      >
        {section("ОФОРМЛЕННЯ")}
        <View style={card}>
          {themes.map((theme, index) => (
            <Pressable
              key={theme.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: setting === theme.value }}
              onPress={() =>
                void changeTheme(theme.value).catch((error) =>
                  Alert.alert("Помилка", errorMessage(error)),
                )
              }
              style={[
                styles.row,
                {
                  padding: 16,
                  minHeight: 60,
                  borderTopWidth: index ? 1 : 0,
                  borderColor: colors.line,
                },
              ]}
            >
              <Icon name={theme.icon} color={colors.muted} />
              <Text style={{ color: colors.text, fontSize: 16, flex: 1 }}>
                {theme.label}
              </Text>
              <Icon
                name={
                  setting === theme.value
                    ? "radio-button-on"
                    : "radio-button-off"
                }
                color={setting === theme.value ? colors.accent : colors.muted}
                size={20}
              />
            </Pressable>
          ))}
        </View>
        {section("ЧИТАННЯ ТА ВІДОБРАЖЕННЯ PDF")}
        <View style={card}>
          {renderOptions.map((option, index) => (
            <View
              key={option.key}
              style={[
                styles.row,
                {
                  padding: 16,
                  borderTopWidth: index ? 1 : 0,
                  borderColor: colors.line,
                  gap: 16,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 15,
                    fontWeight: "600",
                  }}
                >
                  {option.label}
                </Text>
                <Text
                  style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}
                >
                  {option.description}
                </Text>
              </View>
              <Switch
                accessibilityLabel={option.label}
                disabled={!ready || optionsBusy}
                value={options[option.key]}
                onValueChange={(value) => changeOption(option.key, value)}
                trackColor={{ false: colors.line, true: colors.accent }}
                thumbColor={colors.surface}
              />
            </View>
          ))}
        </View>
        {section("ФАЙЛИ")}
        <View style={[card, { padding: 18, gap: 16 }]}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: "600" }}>
            Максимальний розмір PDF
          </Text>
          <View style={styles.row}>
            {([75, 100] as const).map((value) => (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={"Ліміт " + value + " МБ"}
                accessibilityState={{ checked: limit === value }}
                onPress={() =>
                  void setFileLimit(value)
                    .then(() => setLimit(value))
                    .catch((error) =>
                      Alert.alert("Помилка", errorMessage(error)),
                    )
                }
                style={{
                  flex: 1,
                  padding: 14,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: limit === value ? colors.accent : colors.line,
                  backgroundColor:
                    limit === value ? colors.soft : colors.surface,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    color: limit === value ? colors.accent : colors.text,
                    fontWeight: "600",
                  }}
                >
                  {value} МБ
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ color: colors.muted, fontSize: 13 }}>
            Стандартний ліміт — 75 МБ.
          </Text>
        </View>
        {section("БІБЛІОТЕКА")}
        <View style={[card, { padding: 18, gap: 14 }]}>
          {ready ? (
            <>
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Text style={{ color: colors.muted }}>Документи</Text>
                <Text style={{ color: colors.text, fontWeight: "600" }}>
                  {usage.count}
                </Text>
              </View>
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Text style={{ color: colors.muted }}>Використано файлами</Text>
                <Text style={{ color: colors.text, fontWeight: "600" }}>
                  {usage.size ? formatSize(usage.size) : "0 МБ"}
                </Text>
              </View>
              <View style={[styles.row, { justifyContent: "space-between" }]}>
                <Text style={{ color: colors.muted }}>Збережені пресети</Text>
                <Text style={{ color: colors.text, fontWeight: "600" }}>
                  {usage.presets}
                </Text>
              </View>
            </>
          ) : (
            <ActivityIndicator color={colors.accent} />
          )}
        </View>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>
          Видалення застосунку видаляє локальну бібліотеку. Оригінали файлів
          залишаються у вихідних застосунках.
        </Text>
        <View
          style={{
            paddingTop: 16,
            borderTopWidth: 1,
            borderColor: colors.line,
            gap: 6,
          }}
        >
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600" }}>
            PDF Reader · 0.3.0
          </Text>
          <Text style={{ color: colors.muted, fontSize: 11 }}>
            PDF.js · Apache License 2.0
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
