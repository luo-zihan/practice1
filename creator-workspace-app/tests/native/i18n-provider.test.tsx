import { act, fireEvent, render } from '@testing-library/react-native';
import * as Localization from 'expo-localization';
import { Text } from 'react-native';
import { I18nProvider } from '@/i18n/I18nProvider';
import { useAppLanguage } from '@/i18n/useAppLanguage';

function mockLocale(overrides: Partial<Localization.Locale>): [Localization.Locale] {
  return [
    {
      languageTag: 'en-US',
      languageCode: 'en',
      languageScriptCode: 'Latn',
      regionCode: 'US',
      languageRegionCode: 'US',
      currencyCode: 'USD',
      currencySymbol: '$',
      languageCurrencyCode: 'USD',
      languageCurrencySymbol: '$',
      decimalSeparator: '.',
      digitGroupingSeparator: ',',
      textDirection: 'ltr',
      measurementSystem: 'us',
      temperatureUnit: 'fahrenheit',
      ...overrides,
    },
  ];
}

function ResolvedLanguageConsumer() {
  const { resolvedLanguage } = useAppLanguage();
  return <Text>{resolvedLanguage}</Text>;
}

function LanguageSwitcher() {
  const { languageMode, resolvedLanguage, setLanguageMode } = useAppLanguage();
  return (
    <>
      <Text testID="mode">{languageMode}</Text>
      <Text testID="resolved">{resolvedLanguage}</Text>
      <Text testID="switch-to-zh-cn" onPress={() => setLanguageMode('zh-CN')}>
        switch
      </Text>
    </>
  );
}

describe('I18nProvider / useAppLanguage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('1. system zh-TW (Hant) resolves zh-TW', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'zh', languageScriptCode: 'Hant', regionCode: 'TW' }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-TW')).toBeTruthy();
  });

  it('2. system zh-Hant (no region) resolves zh-TW', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'zh', languageScriptCode: 'Hant', regionCode: null }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-TW')).toBeTruthy();
  });

  it('3. system zh-CN (Hans) resolves zh-CN', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'zh', languageScriptCode: 'Hans', regionCode: 'CN' }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-CN')).toBeTruthy();
  });

  it('4. system zh-Hans (no region) resolves zh-CN', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'zh', languageScriptCode: 'Hans', regionCode: null }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-CN')).toBeTruthy();
  });

  it('5. system en-US resolves en', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'en', languageScriptCode: 'Latn', regionCode: 'US' }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('en')).toBeTruthy();
  });

  it('6. unrecognized zh locale (no script, no known region) falls back to zh-TW', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(
        mockLocale({ languageCode: 'zh', languageScriptCode: null, regionCode: null }),
      );
    const { getByText } = await render(
      <I18nProvider>
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-TW')).toBeTruthy();
  });

  it('7. forced zh-TW ignores system locale', async () => {
    jest.spyOn(Localization, 'useLocales').mockReturnValue(mockLocale({ languageCode: 'en' }));
    const { getByText } = await render(
      <I18nProvider initialLanguageMode="zh-TW">
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-TW')).toBeTruthy();
  });

  it('8. forced zh-CN ignores system locale', async () => {
    jest.spyOn(Localization, 'useLocales').mockReturnValue(mockLocale({ languageCode: 'en' }));
    const { getByText } = await render(
      <I18nProvider initialLanguageMode="zh-CN">
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('zh-CN')).toBeTruthy();
  });

  it('9. forced en ignores system locale', async () => {
    jest
      .spyOn(Localization, 'useLocales')
      .mockReturnValue(mockLocale({ languageCode: 'zh', languageScriptCode: 'Hant' }));
    const { getByText } = await render(
      <I18nProvider initialLanguageMode="en">
        <ResolvedLanguageConsumer />
      </I18nProvider>,
    );
    expect(getByText('en')).toBeTruthy();
  });

  it('10. setLanguageMode switches languageMode and resolvedLanguage at runtime', async () => {
    jest.spyOn(Localization, 'useLocales').mockReturnValue(mockLocale({ languageCode: 'en' }));
    const { getByTestId } = await render(
      <I18nProvider initialLanguageMode="system">
        <LanguageSwitcher />
      </I18nProvider>,
    );

    expect(getByTestId('mode').props.children).toBe('system');
    expect(getByTestId('resolved').props.children).toBe('en');

    await act(async () => {
      fireEvent.press(getByTestId('switch-to-zh-cn'));
    });

    expect(getByTestId('mode').props.children).toBe('zh-CN');
    expect(getByTestId('resolved').props.children).toBe('zh-CN');
  });

  it('useAppLanguage throws a clear error when used outside an I18nProvider', async () => {
    function Broken() {
      useAppLanguage();
      return null;
    }
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Broken />)).rejects.toThrow(
      /useAppLanguage\(\) must be used within an <I18nProvider>/,
    );
    consoleError.mockRestore();
  });
});
