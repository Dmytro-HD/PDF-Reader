import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Button, errorMessage } from "../components/ui";
import { useTheme } from "../theme/ThemeProvider";
import { decodeIncomingPayload } from "../domain/incoming";
import { importExternalDocument } from "../services/storage";

export default function IncomingScreen() {
  const params = useLocalSearchParams<{ payload?: string }>();
  const { colors } = useTheme();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const payload = typeof params.payload === "string" ? params.payload : "";
  const request = useMemo(() => {
    try {
      return decodeIncomingPayload(payload);
    } catch {
      return null;
    }
  }, [payload]);
  const failure =
    error ||
    (!request
      ? "Не вдалося отримати дані файла. Повторно вибери PDF Reader у меню «Відкрити через»."
      : "");
  useEffect(() => {
    if (!request) return;
    let active = true;
    void importExternalDocument(request.uri, request.name, request.requestId)
      .then((document) => {
        if (active)
          router.replace({
            pathname: "/reader/[id]",
            params: { id: document.id },
          });
      })
      .catch((failure) => {
        if (active) setError(errorMessage(failure));
      });
    return () => {
      active = false;
    };
  }, [request, attempt]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={{ flex: 1, padding: 28, justifyContent: "center", gap: 20 }}>
        {failure ? (
          <>
            <Text
              style={{ color: colors.text, fontSize: 23, fontWeight: "700" }}
            >
              Не вдалося отримати PDF
            </Text>
            <Text style={{ color: colors.muted, lineHeight: 23 }}>
              {failure}
            </Text>
            <Button
              onPress={() => {
                setError("");
                setAttempt((value) => value + 1);
              }}
            >
              Спробувати ще раз
            </Button>
            <Button secondary onPress={() => router.replace("/")}>
              До бібліотеки
            </Button>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.text, textAlign: "center" }}>
              Відкриваємо PDF…
            </Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}
