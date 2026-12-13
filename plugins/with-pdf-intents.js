const { withMainActivity } = require("@expo/config-plugins");
module.exports = function withPdfIntents(config) {
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt")
      throw new Error("PDF intents require the Kotlin Expo Android template.");
    let source = mod.modResults.contents;
    const begin = source.indexOf("  // @generated begin pdf-reader-intents");
    const endMarker = "  // @generated end pdf-reader-intents";
    if (begin >= 0) {
      const end = source.indexOf(endMarker, begin);
      if (end < 0) throw new Error("Incomplete PDF intent section");
      source = source.slice(0, begin) + source.slice(end + endMarker.length);
    }
    const legacy = source.indexOf("  // pdf-reader: incoming PDF intents");
    if (legacy >= 0)
      source = source.slice(0, legacy) + source.slice(source.lastIndexOf("}"));
    if (!source.includes("rewritePdfIntent(intent)")) {
      const next = source.replace(
        "override fun onCreate(savedInstanceState: Bundle?) {",
        "override fun onCreate(savedInstanceState: Bundle?) {\n    rewritePdfIntent(intent)",
      );
      if (next === source) throw new Error("Cannot find MainActivity.onCreate");
      source = next;
    }
    const end = source.lastIndexOf("}");
    mod.modResults.contents =
      source.slice(0, end) +
      '\n  // @generated begin pdf-reader-intents\n  @Suppress("DEPRECATION")\n  private fun rewritePdfIntent(incoming: android.content.Intent?) {\n    if (incoming == null) return\n    if (incoming.action != android.content.Intent.ACTION_VIEW && incoming.action != android.content.Intent.ACTION_SEND) return\n    val stream = if (android.os.Build.VERSION.SDK_INT >= 33) incoming.getParcelableExtra(android.content.Intent.EXTRA_STREAM, android.net.Uri::class.java) else incoming.getParcelableExtra<android.net.Uri>(android.content.Intent.EXTRA_STREAM)\n    val uri = incoming.data ?: stream ?: incoming.clipData?.let { if (it.itemCount > 0) it.getItemAt(0).uri else null } ?: return\n    if (uri.scheme != "content" && uri.scheme != "file") return\n    val displayName = try {\n      contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }\n    } catch (_: Exception) { null }\n    val name = displayName ?: incoming.getStringExtra(android.content.Intent.EXTRA_TITLE) ?: uri.lastPathSegment?.substringAfterLast(\'/\') ?: "PDF document"\n    val request = org.json.JSONObject().put("uri", uri.toString()).put("name", name.take(180)).put("requestId", java.util.UUID.randomUUID().toString()).toString()\n    val payload = request.toByteArray(Charsets.UTF_8).joinToString("") { "%02x".format(it.toInt() and 255) }\n    incoming.action = android.content.Intent.ACTION_VIEW\n    incoming.data = android.net.Uri.Builder().scheme("pdf-reader").authority("incoming").appendQueryParameter("payload", payload).build()\n  }\n  override fun onNewIntent(intent: android.content.Intent) {\n    rewritePdfIntent(intent)\n    setIntent(intent)\n    super.onNewIntent(intent)\n  }\n  // @generated end pdf-reader-intents\n' +
      source.slice(end);
    return mod;
  });
};
