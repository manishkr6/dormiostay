// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../plugins/with-android-font-scale.cjs');

describe('with-android-font-scale config plugin', () => {
  it('appends fontScale to MainActivity android:configChanges idempotently', () => {
    const manifest = {
      manifest: {
        application: [
          {
            activity: [
              {
                $: {
                  'android:name': '.MainActivity',
                  'android:configChanges':
                    'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode',
                },
              },
            ],
          },
        ],
      },
    };

    const updated = plugin.applyAndroidFontScaleConfig(manifest);
    const firstValue = updated.manifest.application[0].activity[0].$['android:configChanges'];
    expect(firstValue).toBe(
      'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|fontScale',
    );

    // Idempotent second pass
    const second = plugin.applyAndroidFontScaleConfig(updated);
    expect(second.manifest.application[0].activity[0].$['android:configChanges']).toBe(firstValue);
  });
});
