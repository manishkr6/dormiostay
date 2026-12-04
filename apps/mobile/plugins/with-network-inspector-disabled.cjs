const { withGradleProperties, withPodfileProperties } = require('expo/config-plugins');

// The development inspector can retain auth request and response bodies.
module.exports = function withPrivateNetworking(config) {
  const key = 'EX_DEV_CLIENT_NETWORK_INSPECTOR';
  config = withPodfileProperties(config, (mod) => {
    mod.modResults[key] = 'false';
    return mod;
  });
  return withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter((item) => item.key !== key);
    mod.modResults.push({ type: 'property', key, value: 'false' });
    return mod;
  });
};
