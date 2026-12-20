/**
 * Config plugin for the in-app "disguise" feature (modules/app-disguise).
 *
 * Android: moves the launcher entry from MainActivity onto <activity-alias> entries —
 *          one per preset, each with its own icon and name. Only one is enabled at a time.
 * iOS:     registers each preset as an alternate app icon (iOS does not allow the
 *          app name to change at runtime).
 *
 * Presets live in disguises.json at the project root.
 */
const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
  AndroidConfig,
  IOSConfig,
} = require('expo/config-plugins');
const { generateImageAsync } = require('@expo/image-utils');

const ALIAS_PREFIX = 'Disguise_';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

function loadPresets(projectRoot) {
  const file = path.join(projectRoot, 'disguises.json');
  const { presets } = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of presets) {
    if (!/^[a-z][a-z0-9_]*$/.test(p.id)) throw new Error(`disguises.json: invalid id "${p.id}" (use a-z, 0-9, _)`);
    if (p.id === 'default') throw new Error('disguises.json: "default" is reserved');
  }
  return presets;
}

async function png(projectRoot, src, size, opts = {}) {
  const { source } = await generateImageAsync(
    { projectRoot, cacheType: 'app-disguise' },
    { src: path.resolve(projectRoot, src), width: size, height: size, resizeMode: 'cover', ...opts },
  );
  return source;
}

/* ------------------------------- Android ------------------------------- */

function withDisguiseManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const presets = loadPresets(cfg.modRequest.projectRoot);
    const pkg = cfg.android?.package;
    if (!pkg) throw new Error('withAppDisguise: android.package must be set');
    const manifest = cfg.modResults;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);

    const isLauncher = (f) =>
      (f.action ?? []).some((a) => a.$['android:name'] === 'android.intent.action.MAIN') &&
      (f.category ?? []).some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER');
    main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !isLauncher(f));

    const launcherFilter = () => [
      {
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
      },
    ];
    const alias = (id, label, icon, roundIcon, enabled) => ({
      $: {
        'android:name': `${pkg}.${ALIAS_PREFIX}${id}`,
        'android:targetActivity': '.MainActivity',
        'android:enabled': String(enabled),
        'android:exported': 'true',
        'android:label': label,
        'android:icon': icon,
        'android:roundIcon': roundIcon,
      },
      'intent-filter': launcherFilter(),
    });

    const others = (app['activity-alias'] ?? []).filter(
      (a) => !String(a.$['android:name']).includes(`.${ALIAS_PREFIX}`),
    );
    app['activity-alias'] = [
      ...others,
      alias('default', '@string/app_name', '@mipmap/ic_launcher', '@mipmap/ic_launcher_round', true),
      ...presets.map((p) =>
        alias(p.id, p.label, `@mipmap/disguise_${p.id}`, `@mipmap/disguise_${p.id}`, false),
      ),
    ];
    return cfg;
  });
}

function withDisguiseAndroidResources(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const root = cfg.modRequest.projectRoot;
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res');
      const presets = loadPresets(root);
      const colors = [];
      for (const p of presets) {
        for (const [density, scale] of Object.entries(DENSITIES)) {
          const dir = path.join(res, `mipmap-${density}`);
          fs.mkdirSync(dir, { recursive: true });
          // Legacy (pre-Android 8) icon and the adaptive-icon foreground layer.
          fs.writeFileSync(path.join(dir, `disguise_${p.id}.png`), await png(root, p.icon, Math.round(48 * scale)));
          fs.writeFileSync(
            path.join(dir, `disguise_${p.id}_foreground.png`),
            await png(root, p.foreground, Math.round(108 * scale)),
          );
        }
        const anydpi = path.join(res, 'mipmap-anydpi-v26');
        fs.mkdirSync(anydpi, { recursive: true });
        fs.writeFileSync(
          path.join(anydpi, `disguise_${p.id}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/disguise_${p.id}_background"/>
  <foreground android:drawable="@mipmap/disguise_${p.id}_foreground"/>
</adaptive-icon>
`,
        );
        colors.push(`  <color name="disguise_${p.id}_background">${p.background}</color>`);
      }
      const values = path.join(res, 'values');
      fs.mkdirSync(values, { recursive: true });
      fs.writeFileSync(
        path.join(values, 'disguise_colors.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${colors.join('\n')}\n</resources>\n`,
      );
      return cfg;
    },
  ]);
}

/* --------------------------------- iOS --------------------------------- */

const iosFileBase = (id) => `disguise-${id}`;

function withDisguiseIosFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const root = cfg.modRequest.projectRoot;
      const projectName = IOSConfig.XcodeUtils.getProjectName(root);
      const dir = path.join(cfg.modRequest.platformProjectRoot, projectName);
      for (const p of loadPresets(root)) {
        for (const [suffix, size] of [['@2x', 120], ['@3x', 180]]) {
          fs.writeFileSync(
            path.join(dir, `${iosFileBase(p.id)}${suffix}.png`),
            await png(root, p.icon, size, { removeTransparency: true, backgroundColor: '#ffffff' }),
          );
        }
      }
      return cfg;
    },
  ]);
}

function withDisguiseXcodeProject(config) {
  return withXcodeProject(config, (cfg) => {
    const root = cfg.modRequest.projectRoot;
    const projectName = IOSConfig.XcodeUtils.getProjectName(root);
    for (const p of loadPresets(root)) {
      for (const suffix of ['@2x', '@3x']) {
        const filepath = `${projectName}/${iosFileBase(p.id)}${suffix}.png`;
        if (!cfg.modResults.hasFile(filepath)) {
          cfg.modResults = IOSConfig.XcodeUtils.addResourceFileToGroup({
            filepath,
            groupName: projectName,
            project: cfg.modResults,
            isBuildFile: true,
          });
        }
      }
    }
    return cfg;
  });
}

function withDisguiseInfoPlist(config) {
  return withInfoPlist(config, (cfg) => {
    const presets = loadPresets(cfg.modRequest.projectRoot);
    const icons = cfg.modResults.CFBundleIcons ?? {};
    icons.CFBundleAlternateIcons = Object.fromEntries(
      presets.map((p) => [p.id, { CFBundleIconFiles: [iosFileBase(p.id)], UIPrerenderedIcon: false }]),
    );
    cfg.modResults.CFBundleIcons = icons;
    return cfg;
  });
}

module.exports = function withAppDisguise(config) {
  config = withDisguiseManifest(config);
  config = withDisguiseAndroidResources(config);
  config = withDisguiseIosFiles(config);
  config = withDisguiseXcodeProject(config);
  config = withDisguiseInfoPlist(config);
  return config;
};
