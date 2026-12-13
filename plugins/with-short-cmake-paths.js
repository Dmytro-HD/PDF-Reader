const { withAppBuildGradle } = require("@expo/config-plugins");
// The Android toolchain's Ninja can enforce MAX_PATH on Windows.
// Hash object paths before long codegen component names exceed it.
module.exports = function withShortCmakePaths(config) {
  return withAppBuildGradle(config, (mod) => {
    const marker = "// pdf-reader: short CMake object paths v2";
    if (!mod.modResults.contents.includes(marker)) {
      mod.modResults.contents += `\n${marker}\nandroid {\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory file("$rootDir/../.cxx")\n        }\n    }\n    defaultConfig {\n        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=250"\n            }\n        }\n    }\n}\n`;
    }
    return mod;
  });
};
