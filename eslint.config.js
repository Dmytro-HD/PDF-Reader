const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
module.exports = defineConfig([
  expo,
  { ignores: ["assets/pdf-viewer/**", "dist/**", "coverage/**"] },
  {
    files: ["scripts/**", "tests/**", "viewer/**"],
    languageOptions: {
      globals: {
        window: "readonly",
        document: "readonly",
        navigator: "readonly",
        requestAnimationFrame: "readonly",
        cancelAnimationFrame: "readonly",
        IntersectionObserver: "readonly",
        ResizeObserver: "readonly",
        XMLHttpRequest: "readonly",
        Blob: "readonly",
        Worker: "readonly",
        ImageData: "readonly",
      },
    },
  },
]);
