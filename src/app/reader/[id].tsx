import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import {
  router,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { NavigationBar } from "expo-navigation-bar";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  Button,
  IconButton,
  Sheet,
  errorMessage,
  styles,
} from "../../components/ui";
import { sendPdfRange } from "../../services/pdfRange";
import { useTheme } from "../../theme/ThemeProvider";
import {
  documentFile,
  getBookmarks,
  getDocument,
  getPreferences,
  getReaderOptions,
  libraryDirectory,
  openDocument,
  prepareViewer,
  removeBookmark,
  saveSession,
  type Bookmark,
  type DocumentRecord,
} from "../../services/storage";
import {
  DEFAULT_READER_OPTIONS,
  type ReaderOptions,
  normalizePosition,
  normalizePreferences,
  parseViewerMessage,
  type Position,
  type ReaderPreferences,
} from "../../domain/reader";

type Session = {
  document: DocumentRecord;
  preferences: ReaderPreferences;
  position: Position;
  pages: number;
  viewer: string;
  options: ReaderOptions;
};
export default function ReaderScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const { colors, isDark } = useTheme();
  const isFocused = useIsFocused();
  const awakeTag = useId();
  const insets = useSafeAreaInsets();
  const topInset = initialWindowMetrics?.insets.top ?? 24;
  const [readerOptions, setReaderOptions] = useState<ReaderOptions>(
    DEFAULT_READER_OPTIONS,
  );
  const web = useRef<WebView<object>>(null);
  const session = useRef<Session | null>(null);
  const mounted = useRef(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [data, setData] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [position, setPosition] = useState<Position>({ page: 1, ratio: 0 });
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [bars, setBars] = useState(true);
  const [footerVisible, setFooterVisible] = useState(true);
  const [fullScreen, setFullScreen] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [bookmarksVisible, setBookmarksVisible] = useState(false);
  const [jumpVisible, setJumpVisible] = useState(false);
  const [pageInput, setPageInput] = useState("1");

  const command = useCallback((value: object) => {
    web.current?.injectJavaScript(
      `window.readerCommand && window.readerCommand(${JSON.stringify(value)}); true;`,
    );
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!fullScreen) return;
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          setFullScreen(false);
          setBars(true);
          setFooterVisible(true);
          command({ type: "closeSettings" });
          return true;
        },
      );
      return () => subscription.remove();
    }, [fullScreen, command]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!readerOptions.keepScreenOn) return;
      let active = true;
      void activateKeepAwakeAsync(awakeTag)
        .then(() => {
          if (!active)
            void deactivateKeepAwake(awakeTag).catch(() => undefined);
        })
        .catch(() => undefined);
      return () => {
        active = false;
        void deactivateKeepAwake(awakeTag).catch(() => undefined);
      };
    }, [readerOptions.keepScreenOn, awakeTag]),
  );
  const persist = useCallback(async () => {
    const value = session.current;
    if (!value || !value.pages) return;
    try {
      await saveSession(
        value.document.id,
        value.position,
        value.preferences,
        value.pages,
      );
      if (mounted.current) setSaveError("");
    } catch {
      if (mounted.current)
        setSaveError("Не вдалося зберегти прогрес. Перевір вільне місце.");
    }
  }, []);
  const scheduleSave = () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void persist(), 450);
  };
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    session.current = null;
    const initialize = async () => {
      try {
        const [document, preferences, viewer, marks, options] =
          await Promise.all([
            getDocument(id),
            getPreferences(id),
            prepareViewer(),
            getBookmarks(id),
            getReaderOptions(),
          ]);
        if (!document) throw new Error("Документ не знайдено в бібліотеці.");
        if (!documentFile(document).exists)
          throw new Error(
            "Локальний PDF не знайдено. Повернися до бібліотеки та імпортуй оригінал повторно.",
          );
        if (cancelled) return;
        const value: Session = {
          document,
          preferences,
          viewer,
          options,
          pages: document.pages,
          position: normalizePosition(document, document.pages || undefined),
        };
        session.current = value;
        setData(value);
        setReaderOptions(options);
        setFullScreen(options.autoFullscreen);
        setBars(!options.autoFullscreen);
        setFooterVisible(!options.autoFullscreen);
        setPosition(value.position);
        setPageCount(value.pages);
        setBookmarks(marks);
        await openDocument(id);
      } catch (failure) {
        if (!cancelled) setError(errorMessage(failure));
      }
    };
    void initialize();
    return () => {
      cancelled = true;
      mounted.current = false;
      clearTimeout(saveTimer.current);
      void persist();
    };
  }, [id, attempt, persist]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      command({ type: "activity", active: state === "active" && isFocused });
      if (state !== "active" && isFocused) {
        command({ type: "snapshot" });
        void persist();
      }
    });
    return () => subscription.remove();
  }, [command, persist, isFocused]);
  useEffect(() => {
    command({
      type: "activity",
      active: isFocused && AppState.currentState === "active",
    });
  }, [isFocused, loaded, command]);
  useEffect(() => {
    command({ type: "theme", light: !isDark });
  }, [isDark, command, loaded]);
  useEffect(() => {
    if (!data || loaded || error) return;
    const timer = setTimeout(
      () => setError("Читач не відповідає. Спробуй відкрити PDF ще раз."),
      60_000,
    );
    return () => clearTimeout(timer);
  }, [data, loaded, error]);
  useFocusEffect(
    useCallback(() => {
      if (!loaded) return;
      let active = true;
      void Promise.all([getPreferences(id), getReaderOptions()])
        .then(([preferences, options]) => {
          if (active && session.current) {
            session.current.preferences = preferences;
            session.current.options = options;
            setReaderOptions(options);
            command({ type: "renderOptions", options });
            command({ type: "preferences", preferences });
          }
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [id, loaded, command]),
  );
  const openAppearance = async () => {
    clearTimeout(saveTimer.current);
    await persist();
    router.push({
      pathname: "/reader-settings/[id]",
      params: { id, page: String(position.page) },
    });
  };
  const onMessage = (event: WebViewMessageEvent) => {
    const message = parseViewerMessage(event.nativeEvent.data);
    const value = session.current;
    if (!message || !value) return;
    switch (message.type) {
      case "pdfRange": {
        const target = web.current;
        void sendPdfRange(value.document, message, (response) => {
          if (target && web.current === target) command(response);
        });
        break;
      }
      case "ready":
        command({
          type: "activity",
          active: isFocused && AppState.currentState === "active",
        });
        command({ type: "theme", light: !isDark });
        command({
          type: "open",
          size: documentFile(value.document).size,
          position: value.position,
          preferences: value.preferences,
          renderOptions: value.options,
        });
        break;
      case "loaded":
        value.pages = message.pages as number;
        setPageCount(value.pages);
        setLoaded(true);
        scheduleSave();
        break;
      case "position":
        value.position = normalizePosition(message, value.pages || undefined);
        setPosition(value.position);
        scheduleSave();
        break;
      case "preferences":
        value.preferences = normalizePreferences(message.preferences);
        scheduleSave();
        break;
      case "toggle":
        if (bars && footerVisible) setBars(false);
        else {
          setBars(true);
          setFooterVisible(true);
        }
        break;
      case "scroll":
        setFooterVisible(false);
        break;
      case "error":
        setError(
          typeof message.message === "string"
            ? message.message.slice(0, 500)
            : "Не вдалося відкрити PDF.",
        );
        break;
    }
  };
  const go = (page: number, ratio = 0) =>
    command({
      type: "go",
      position: normalizePosition({ page, ratio }, pageCount),
    });
  const close = () => {
    command({ type: "snapshot" });
    void persist();
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  return (
    <SafeAreaView
      edges={
        fullScreen ? ["left", "right"] : ["top", "bottom", "left", "right"]
      }
      style={{ flex: 1, backgroundColor: colors.surface }}
    >
      {isFocused && (
        <StatusBar hidden={fullScreen} style={isDark ? "light" : "dark"} />
      )}
      {isFocused && <NavigationBar hidden={fullScreen} />}
      {bars && (
        <View
          style={[
            styles.row,
            {
              paddingHorizontal: 10,
              paddingTop: fullScreen ? Math.max(insets.top, topInset) : 0,
              minHeight: 58 + (fullScreen ? Math.max(insets.top, topInset) : 0),
              borderBottomWidth: 1,
              borderColor: colors.line,
            },
          ]}
        >
          <IconButton icon="arrow-back" label="До бібліотеки" onPress={close} />
          <Text
            numberOfLines={1}
            style={{
              color: colors.text,
              fontWeight: "700",
              flex: 1,
              fontSize: 16,
            }}
          >
            {data?.document.name ?? "Читач"}
          </Text>
          {bookmarks.length > 0 && (
            <IconButton
              icon="bookmarks-outline"
              label="Закладки документа"
              onPress={() => setBookmarksVisible(true)}
              disabled={!loaded}
            />
          )}
          <IconButton
            icon={fullScreen ? "contract-outline" : "expand-outline"}
            label={
              fullScreen ? "Вийти з повного екрана" : "Повноекранне читання"
            }
            disabled={!loaded}
            onPress={() => {
              setFullScreen(!fullScreen);
              setBars(fullScreen);
              setFooterVisible(fullScreen);
            }}
          />
          <IconButton
            icon="options-outline"
            label="Ширина та режим читання"
            onPress={() => void openAppearance()}
            disabled={!loaded}
          />
        </View>
      )}
      <View style={{ flex: 1 }}>
        {data && !error && (
          <WebView<object>
            key={`${id}-${attempt}`}
            ref={web}
            source={{ uri: data.viewer }}
            onMessage={onMessage}
            originWhitelist={["file://*", "about:blank"]}
            allowingReadAccessToURL={libraryDirectory().uri}
            allowFileAccess
            allowFileAccessFromFileURLs
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            thirdPartyCookiesEnabled={false}
            sharedCookiesEnabled={false}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={(request) =>
              request.url === data.viewer || request.url === "about:blank"
            }
            onError={() =>
              setError(
                "Не вдалося завантажити локальний читач. Спробуй ще раз.",
              )
            }
            onContentProcessDidTerminate={() =>
              setError("Система закрила читач. Спробуй відкрити PDF повторно.")
            }
            onRenderProcessGone={() =>
              setError(
                "Недостатньо ресурсів для читання. Спробуй відкрити PDF повторно або вибери менший файл.",
              )
            }
            javaScriptEnabled
            domStorageEnabled={false}
            style={{ flex: 1, backgroundColor: colors.bg }}
          />
        )}
        {!data && !error && (
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              gap: 16,
            }}
          >
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.muted }}>Готуємо документ…</Text>
          </View>
        )}
        {error && (
          <View
            style={{ flex: 1, padding: 28, justifyContent: "center", gap: 20 }}
          >
            <Text
              style={{ color: colors.text, fontWeight: "700", fontSize: 23 }}
            >
              Не вдалося відкрити PDF
            </Text>
            <Text style={{ color: colors.muted, lineHeight: 24 }}>{error}</Text>
            <Button
              onPress={() => {
                setError("");
                setLoaded(false);
                setData(null);
                setAttempt((previous) => previous + 1);
              }}
            >
              Спробувати ще раз
            </Button>
            <Button secondary onPress={close}>
              До бібліотеки
            </Button>
          </View>
        )}
      </View>
      {saveError ? (
        <Text
          accessibilityRole="alert"
          onPress={() => void persist()}
          style={{ color: colors.danger, padding: 12 }}
        >
          {saveError} Натисни, щоб повторити.
        </Text>
      ) : null}
      {bars && footerVisible && (
        <View
          style={[
            styles.row,
            {
              paddingHorizontal: 12,
              minHeight: 62,
              justifyContent: "space-between",
              borderTopWidth: 1,
              borderColor: colors.line,
            },
          ]}
        >
          <IconButton
            icon="chevron-back"
            label="Попередня сторінка"
            disabled={!loaded || position.page <= 1}
            onPress={() => go(position.page - 1)}
          />
          <Button
            secondary
            disabled={!loaded}
            onPress={() => {
              setPageInput(String(position.page));
              setJumpVisible(true);
            }}
          >{`${position.page} / ${pageCount || "…"}`}</Button>
          <IconButton
            icon="chevron-forward"
            label="Наступна сторінка"
            disabled={!loaded || position.page >= pageCount}
            onPress={() => go(position.page + 1)}
          />
        </View>
      )}
      <Sheet
        visible={jumpVisible}
        title="Перейти до сторінки"
        onClose={() => setJumpVisible(false)}
      >
        <Text style={{ color: colors.muted }}>
          Введи номер від 1 до {pageCount}.
        </Text>
        <TextInput
          accessibilityLabel="Номер сторінки"
          keyboardType="number-pad"
          value={pageInput}
          onChangeText={setPageInput}
          style={[
            styles.input,
            { color: colors.text, borderColor: colors.line },
          ]}
        />
        <Button
          disabled={
            !/^\d+$/.test(pageInput) ||
            Number(pageInput) < 1 ||
            Number(pageInput) > pageCount
          }
          onPress={() => {
            go(Number(pageInput));
            setJumpVisible(false);
          }}
        >
          Перейти
        </Button>
      </Sheet>
      <Sheet
        visible={bookmarksVisible}
        title="Закладки"
        onClose={() => setBookmarksVisible(false)}
      >
        {bookmarks.length === 0 && (
          <Text style={{ color: colors.muted, paddingVertical: 20 }}>
            Збережених закладок немає.
          </Text>
        )}
        {bookmarks.map((bookmark) => (
          <View key={bookmark.id} style={styles.row}>
            <Button
              secondary
              style={{ flex: 1 }}
              onPress={() => {
                go(bookmark.page, bookmark.ratio);
                setBookmarksVisible(false);
              }}
            >{`Сторінка ${bookmark.page} · ${Math.round(bookmark.ratio * 100)}%`}</Button>
            <IconButton
              icon="trash-outline"
              label={`Видалити закладку сторінки ${bookmark.page}`}
              onPress={() =>
                void (async () => {
                  try {
                    await removeBookmark(bookmark.id);
                    setBookmarks(await getBookmarks(id));
                  } catch (failure) {
                    Alert.alert(
                      "Не вдалося видалити закладку",
                      errorMessage(failure),
                    );
                  }
                })()
              }
            />
          </View>
        ))}
      </Sheet>
    </SafeAreaView>
  );
}
