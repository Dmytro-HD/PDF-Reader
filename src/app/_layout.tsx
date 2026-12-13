import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { NavigationBar } from "expo-navigation-bar";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
function Routes() {
  const { colors, isDark } = useTheme();
  return (
    <>
      <StatusBar hidden={false} style={isDark ? "light" : "dark"} />
      <NavigationBar hidden={false} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </>
  );
}
export default function RootLayout() {
  return (
    <ThemeProvider>
      <Routes />
    </ThemeProvider>
  );
}
