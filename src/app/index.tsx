import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  FlatList,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { CoverGenerator } from "../components/CoverGenerator";
import { DocumentRow, PdfCover } from "../components/DocumentRow";
import * as Sharing from "expo-sharing";
import {
  Button,
  Icon,
  IconButton,
  Sheet,
  errorMessage,
  styles,
} from "../components/ui";
import { useTheme } from "../theme/ThemeProvider";
import {
  deleteDocument,
  documentFile,
  favoriteDocument,
  getDocuments,
  getCoverUris,
  importDocument,
  renameDocument,
  type DocumentRecord,
} from "../services/storage";

const viewabilityConfig = {
  minimumViewTime: 300,
  itemVisiblePercentThreshold: 10,
};
type Sort = "recent" | "added" | "name";
export default function LibraryScreen() {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => subscription.remove();
  }, []);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [failedCovers, setFailedCovers] = useState<Set<string>>(new Set());
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [idle, setIdle] = useState(true);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: DocumentRecord }[] }) => {
      setVisibleIds(viewableItems.map((item) => item.item.id));
    },
    [],
  );
  const coverComplete = useCallback((id: string, uri: string | null) => {
    if (uri) setCovers((previous) => ({ ...previous, [id]: uri }));
    else setFailedCovers((previous) => new Set(previous).add(id));
  }, []);
  const pauseCovers = () => {
    clearTimeout(idleTimer.current);
    setIdle(false);
  };
  const resumeCovers = () => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), 500);
  };
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [sort, setSort] = useState<Sort>("recent");
  const [sortVisible, setSortVisible] = useState(false);
  const [selected, setSelected] = useState<DocumentRecord | null>(null);
  const [rename, setRename] = useState<DocumentRecord | null>(null);
  const [newName, setNewName] = useState("");
  const load = useCallback(async () => {
    try {
      const [rows, thumbnails] = await Promise.all([
        getDocuments(),
        getCoverUris(),
      ]);
      setDocuments(rows);
      setCovers(thumbnails);
      setError("");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      setIdle(true);
      void load();
      return () => clearTimeout(idleTimer.current);
    }, [load]),
  );
  const open = useCallback(
    (document: DocumentRecord) =>
      router.push({ pathname: "/reader/[id]", params: { id: document.id } }),
    [],
  );
  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
      await load();
    } catch (failure) {
      Alert.alert("Не вдалося виконати дію", errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const add = () =>
    void run(async () => {
      const row = await importDocument();
      if (row) {
        await load();
        open(row);
      }
    });
  const visible = useMemo(() => {
    const rows = documents.filter(
      (row) =>
        (!favorites || row.favorite === 1) &&
        row.name
          .toLocaleLowerCase("uk")
          .includes(search.toLocaleLowerCase("uk").trim()),
    );
    return rows.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, "uk")
        : sort === "added"
          ? b.addedAt - a.addedAt
          : b.openedAt - a.openedAt || b.addedAt - a.addedAt,
    );
  }, [documents, favorites, search, sort]);
  const recent = documents.find((row) => row.openedAt > 0);
  const labels: Record<Sort, string> = {
    recent: "Останнє читання",
    added: "Дата додавання",
    name: "Назва",
  };
  const coverId =
    focused && foreground && idle
      ? visibleIds.find((id) => !covers[id] && !failedCovers.has(id))
      : undefined;
  const coverDocument = coverId
    ? documents.find((row) => row.id === coverId)
    : undefined;
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.surface }}
      edges={["top", "left", "right"]}
    >
      <View
        style={[
          styles.row,
          {
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <Text
          style={{
            color: colors.text,
            fontSize: 24,
            fontWeight: "700",
            flex: 1,
          }}
        >
          PDF Reader
        </Text>
        <IconButton
          icon="settings-outline"
          label="Налаштування"
          onPress={() => router.push("/settings")}
        />
      </View>
      <FlatList
        data={visible}
        style={{ backgroundColor: colors.bg }}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={50}
        windowSize={5}
        removeClippedSubviews
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onScrollBeginDrag={pauseCovers}
        onMomentumScrollBegin={pauseCovers}
        onScrollEndDrag={resumeCovers}
        onMomentumScrollEnd={resumeCovers}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={loading}
        onRefresh={() => {
          setLoading(true);
          void load();
        }}
        contentContainerStyle={{ padding: 16, paddingBottom: 110, gap: 8 }}
        ListHeaderComponent={
          <View style={{ gap: 16, paddingBottom: 16 }}>
            <View
              style={[
                styles.row,
                {
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                },
              ]}
            >
              <Icon name="search-outline" color={colors.muted} size={20} />
              <TextInput
                accessibilityLabel="Пошук документів за назвою"
                value={search}
                onChangeText={setSearch}
                placeholder="Пошук PDF"
                placeholderTextColor={colors.muted}
                style={{
                  flex: 1,
                  minHeight: 48,
                  fontSize: 16,
                  color: colors.text,
                }}
              />
              {Boolean(search) && (
                <IconButton
                  icon="close"
                  label="Очистити пошук"
                  onPress={() => setSearch("")}
                />
              )}
            </View>
            {recent && !search && !favorites && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Продовжити " + recent.name}
                onPress={() => open(recent)}
                style={{
                  borderWidth: 1,
                  borderColor: colors.line,
                  backgroundColor: colors.surface,
                  padding: 16,
                  borderRadius: 12,
                  gap: 8,
                }}
              >
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  ОСТАННІЙ ДОКУМЕНТ
                </Text>
                <View style={styles.row}>
                  <PdfCover uri={covers[recent.id]} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: colors.text,
                        fontSize: 16,
                        fontWeight: "600",
                      }}
                    >
                      {recent.name}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 12 }}>
                      Сторінка {recent.page}
                      {recent.pages ? " із " + recent.pages : ""}
                    </Text>
                  </View>
                  <Icon name="chevron-forward" size={20} color={colors.muted} />
                </View>
              </Pressable>
            )}
            <View style={[styles.row, { justifyContent: "space-between" }]}>
              <View style={styles.row}>
                {["Усі", "Обране"].map((label, index) => (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: favorites === Boolean(index),
                    }}
                    onPress={() => setFavorites(Boolean(index))}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: 8,
                      backgroundColor:
                        favorites === Boolean(index)
                          ? colors.soft
                          : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        color:
                          favorites === Boolean(index)
                            ? colors.accent
                            : colors.muted,
                        fontWeight: "600",
                      }}
                    >
                      {label}
                      {index === 0 ? " · " + documents.length : ""}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <IconButton
                icon="swap-vertical-outline"
                label={"Сортування: " + labels[sort]}
                onPress={() => setSortVisible(true)}
              />
            </View>
            {error ? (
              <View style={{ gap: 10 }}>
                <Text style={{ color: colors.danger }}>{error}</Text>
                <Button secondary onPress={() => void load()}>
                  Повторити
                </Button>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={{ alignItems: "center", paddingVertical: 64, gap: 12 }}>
            {loading ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <>
                <Icon
                  name={search ? "search-outline" : "documents-outline"}
                  size={48}
                  color={colors.muted}
                />
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 18,
                    fontWeight: "600",
                  }}
                >
                  {search
                    ? "Нічого не знайдено"
                    : favorites
                      ? "Немає обраних документів"
                      : "Немає документів"}
                </Text>
                {!search && !favorites && (
                  <Text style={{ color: colors.muted, fontSize: 14 }}>
                    Додай PDF із пристрою
                  </Text>
                )}
              </>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <DocumentRow
            item={item}
            cover={covers[item.id]}
            open={open}
            onMenu={setSelected}
          />
        )}
      />
      {coverDocument && (
        <CoverGenerator
          key={coverDocument.id}
          document={coverDocument}
          onComplete={coverComplete}
        />
      )}
      <View style={{ position: "absolute", bottom: 24, right: 20 }}>
        <Button icon="add" disabled={busy} onPress={add}>
          {busy ? "Імпорт…" : "Додати PDF"}
        </Button>
      </View>
      <Sheet
        visible={sortVisible}
        title="Сортування"
        onClose={() => setSortVisible(false)}
      >
        {(Object.keys(labels) as Sort[]).map((value) => (
          <Button
            key={value}
            secondary={sort !== value}
            onPress={() => {
              setSort(value);
              setSortVisible(false);
            }}
          >
            {labels[value]}
          </Button>
        ))}
      </Sheet>
      <Sheet
        visible={Boolean(selected)}
        title={selected?.name ?? ""}
        onClose={() => setSelected(null)}
      >
        <Button
          secondary
          icon="star-outline"
          disabled={busy}
          onPress={() => {
            const row = selected!;
            setSelected(null);
            void run(() => favoriteDocument(row.id, !row.favorite));
          }}
        >
          {selected?.favorite ? "Прибрати з обраного" : "Додати до обраного"}
        </Button>
        <Button
          secondary
          icon="pencil-outline"
          disabled={busy}
          onPress={() => {
            setRename(selected);
            setNewName(selected!.name);
            setSelected(null);
          }}
        >
          Змінити назву
        </Button>
        <Button
          secondary
          icon="share-outline"
          disabled={busy}
          onPress={() => {
            const row = selected!;
            setSelected(null);
            void run(async () => {
              if (!(await Sharing.isAvailableAsync()))
                throw new Error(
                  "Поширення файлів недоступне на цьому пристрої.",
                );
              const file = documentFile(row);
              if (!file.exists)
                throw new Error(
                  "Локальний файл не знайдено. Імпортуй оригінал повторно.",
                );
              await Sharing.shareAsync(file.uri, {
                mimeType: "application/pdf",
                UTI: "com.adobe.pdf",
                dialogTitle: row.name,
              });
            });
          }}
        >
          Поділитися PDF
        </Button>
        <Button
          secondary
          icon="trash-outline"
          disabled={busy}
          onPress={() => {
            const row = selected!;
            setSelected(null);
            Alert.alert(
              "Видалити з бібліотеки?",
              `«${row.name}» і його закладки буде видалено. Оригінальний PDF залишиться на пристрої.`,
              [
                { text: "Скасувати", style: "cancel" },
                {
                  text: "Видалити",
                  style: "destructive",
                  onPress: () => void run(() => deleteDocument(row)),
                },
              ],
            );
          }}
        >
          Видалити локальну копію
        </Button>
      </Sheet>
      <Sheet
        visible={Boolean(rename)}
        title="Назва документа"
        onClose={() => setRename(null)}
      >
        <TextInput
          accessibilityLabel="Нова назва"
          value={newName}
          onChangeText={setNewName}
          maxLength={180}
          style={[
            styles.input,
            { color: colors.text, borderColor: colors.line },
          ]}
        />
        <Button
          disabled={!newName.trim() || busy}
          onPress={() => {
            const row = rename!;
            void run(async () => {
              await renameDocument(row.id, newName);
              setRename(null);
            });
          }}
        >
          Зберегти
        </Button>
      </Sheet>
    </SafeAreaView>
  );
}
