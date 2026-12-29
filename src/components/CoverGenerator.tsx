import { useCallback, useEffect, useRef, useState } from "react";
import { sendPdfRange } from "../services/pdfRange";
import { View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import {
  documentFile,
  libraryDirectory,
  prepareViewer,
  saveCover,
  type DocumentRecord,
} from "../services/storage";

// Only one small first-page render is mounted while the library is idle.
// A fresh WebView for each job releases its PDF worker and decoded images.
export function CoverGenerator({
  document,
  onComplete,
}: {
  document: DocumentRecord;
  onComplete: (id: string, uri: string | null) => void;
}) {
  const web = useRef<WebView<object>>(null);
  const [viewer, setViewer] = useState("");
  const alive = useRef(true);
  const done = useRef(false);
  const finish = useCallback(
    (uri: string | null) => {
      if (!alive.current || done.current) return;
      done.current = true;
      onComplete(document.id, uri);
    },
    [document.id, onComplete],
  );
  useEffect(() => {
    alive.current = true;
    void prepareViewer()
      .then((uri) => {
        if (alive.current) setViewer(uri);
      })
      .catch(() => finish(null));
    const timer = setTimeout(() => finish(null), 20_000);
    return () => {
      alive.current = false;
      clearTimeout(timer);
    };
  }, [finish]);
  const message = (event: WebViewMessageEvent) => {
    const raw = event.nativeEvent.data;
    if (raw.length > 100_000 || done.current) return;
    try {
      const value = JSON.parse(raw);
      if (value.type === "pdfRange") {
        void sendPdfRange(document, value, (response) => {
          if (alive.current && !done.current)
            web.current?.injectJavaScript(
              "window.readerCommand(" + JSON.stringify(response) + "); true;",
            );
        });
      } else if (value.type === "ready") {
        web.current?.injectJavaScript(
          "window.readerCommand(" +
            JSON.stringify({
              type: "cover",
              size: documentFile(document).size,
            }) +
            "); true;",
        );
      } else if (value.type === "cover" && typeof value.data === "string") {
        void saveCover(document.id, value.data)
          .then(finish)
          .catch(() => finish(null));
      } else if (value.type === "coverError" || value.type === "error")
        finish(null);
    } catch {
      finish(null);
    }
  };
  if (!viewer) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        width: 160,
        height: 240,
        opacity: 0,
        zIndex: -1,
      }}
    >
      <WebView<object>
        ref={web}
        source={{ uri: viewer }}
        onMessage={message}
        originWhitelist={["file://*", "about:blank"]}
        allowFileAccess
        allowFileAccessFromFileURLs
        allowingReadAccessToURL={libraryDirectory().uri}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(request) =>
          request.url === viewer || request.url === "about:blank"
        }
        onError={() => finish(null)}
        onRenderProcessGone={() => finish(null)}
      />
    </View>
  );
}
