const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Preserve MainActivity across system fontScale changes so React Native's
 * FontScale / useWindowDimensions updates propagate without resetting the
 * router stack or discarding unsaved form state.
 */
function addFontScaleToConfigChanges(current) {
  const tokens = String(current || '')
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!tokens.includes('fontScale')) {
    tokens.push('fontScale');
  }
  return tokens.join('|');
}

function applyAndroidFontScaleConfig(manifest, packageName) {
  const apps = manifest?.manifest?.application;
  if (!Array.isArray(apps) || apps.length === 0) return manifest;
  const activities = apps[0]?.activity;
  if (!Array.isArray(activities)) return manifest;

  for (const activity of activities) {
    const name = activity?.$?.['android:name'];
    if (name === '.MainActivity' || (packageName && name === `${packageName}.MainActivity`)) {
      activity.$['android:configChanges'] = addFontScaleToConfigChanges(
        activity.$['android:configChanges'],
      );
    }
  }
  return manifest;
}

module.exports = function withAndroidFontScale(config) {
  return withAndroidManifest(config, (mod) => {
    mod.modResults = applyAndroidFontScaleConfig(mod.modResults, config.android?.package);
    return mod;
  });
};

module.exports.addFontScaleToConfigChanges = addFontScaleToConfigChanges;
module.exports.applyAndroidFontScaleConfig = applyAndroidFontScaleConfig;
