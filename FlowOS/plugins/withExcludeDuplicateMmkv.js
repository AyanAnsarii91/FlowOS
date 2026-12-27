const { withAppBuildGradle } = require("expo/config-plugins");

const EXCLUDE_MARKER = "exclude group: 'com.tencent', module: 'mmkv-shared'";
const EXCLUDE_BLOCK = `
// Exclude duplicate com.tencent:mmkv-shared (pulled transitively by react-native-sherpa-onnx);
// keep io.github.zhongwuzw:mmkv:2.4.1 provided by react-native-mmkv.
configurations.configureEach {
    exclude group: 'com.tencent', module: 'mmkv-shared'
}
`;

/**
 * Idempotent Expo config plugin that removes the duplicate com.tencent:mmkv-shared
 * runtime artifact from :app while preserving io.github.zhongwuzw:mmkv:2.4.1
 * (react-native-mmkv) and subproject compileOnly compilation.
 */
module.exports = function withExcludeDuplicateMmkv(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const contents = modConfig.modResults.contents;
    if (contents.includes(EXCLUDE_MARKER)) {
      return modConfig;
    }
    const depsMatch = contents.match(/^dependencies\s*\{/m);
    if (depsMatch && typeof depsMatch.index === "number") {
      modConfig.modResults.contents =
        contents.slice(0, depsMatch.index) +
        EXCLUDE_BLOCK +
        "\n" +
        contents.slice(depsMatch.index);
    } else {
      modConfig.modResults.contents = `${contents}\n${EXCLUDE_BLOCK}`;
    }
    return modConfig;
  });
};
