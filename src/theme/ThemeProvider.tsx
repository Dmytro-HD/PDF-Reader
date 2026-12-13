import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  useColorScheme,
} from "react-native";
import {
  getTheme,
  prepareViewer,
  setTheme,
  type ThemeSetting,
} from "../services/storage";

const light = {
  bg: "#F6F7FA",
  surface: "#FFFFFF",
  soft: "#EDF1F7",
  text: "#1B2432",
  muted: "#6B7280",
  line: "#E3E7EE",
  accent: "#3267DC",
  onAccent: "#FFFFFF",
  danger: "#B5473C",
};
const dark = {
  bg: "#11151C",
  surface: "#1C222D",
  soft: "#293241",
  text: "#F3F5F9",
  muted: "#A4AEBE",
  line: "#333E50",
  accent: "#91B4FF",
  onAccent: "#132650",
  danger: "#FFAA9E",
};
type ThemeContextType = {
  colors: typeof light;
  isDark: boolean;
  setting: ThemeSetting;
  changeTheme: (value: ThemeSetting) => Promise<void>;
};
const ThemeContext = createContext<ThemeContextType | null>(null);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [setting, setSetting] = useState<ThemeSetting>("system");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const initialize = useCallback(async () => {
    const [saved] = await Promise.all([getTheme(), prepareViewer()]);
    return saved;
  }, []);
  useEffect(() => {
    let active = true;
    void initialize()
      .then((saved) => {
        if (active) {
          setSetting(saved);
          setReady(true);
        }
      })
      .catch((failure) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Не вдалося підготувати застосунок.",
          );
      });
    return () => {
      active = false;
    };
  }, [initialize]);
  const retry = () => {
    setError("");
    void initialize()
      .then((saved) => {
        setSetting(saved);
        setReady(true);
      })
      .catch((failure) =>
        setError(
          failure instanceof Error
            ? failure.message
            : "Не вдалося підготувати застосунок.",
        ),
      );
  };
  const isDark =
    setting === "dark" || (setting === "system" && system === "dark");
  const colors = isDark ? dark : light;
  const changeTheme = async (value: ThemeSetting) => {
    await setTheme(value);
    setSetting(value);
  };
  return (
    <ThemeContext.Provider value={{ colors, isDark, setting, changeTheme }}>
      {ready ? (
        children
      ) : (
        <View
          style={{
            flex: 1,
            backgroundColor: colors.bg,
            padding: 32,
            justifyContent: "center",
            gap: 20,
          }}
        >
          {error ? (
            <>
              <Text style={{ color: colors.text }}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={{ color: colors.accent }}>Спробувати знову</Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.muted, textAlign: "center" }}>
                Готуємо твою бібліотеку…
              </Text>
            </>
          )}
        </View>
      )}
    </ThemeContext.Provider>
  );
}
export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("ThemeProvider is missing");
  return value;
}
