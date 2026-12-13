const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
// The offline viewer is a bundled asset, not a remotely hosted page.
if (!config.resolver.assetExts.includes("html"))
  config.resolver.assetExts.push("html");
module.exports = config;
