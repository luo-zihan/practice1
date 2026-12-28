import { render } from '@testing-library/react-native';
import { BaselineScreen } from '@/features/baseline/screens/BaselineScreen';
import { I18nProvider } from '@/i18n/I18nProvider';
import { ThemeProvider } from '@/theme';

describe('BaselineScreen', () => {
  it('renders the P4.1 engineering baseline text in zh-TW', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="zh-TW">
          <BaselineScreen />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('創作者工作台')).toBeTruthy();
    expect(getByText('工程基線已建立')).toBeTruthy();
    expect(getByText('P4.1')).toBeTruthy();
  });

  it('renders the same screen in en', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="en">
          <BaselineScreen />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('Creator Workspace')).toBeTruthy();
    expect(getByText('Engineering baseline established')).toBeTruthy();
    expect(getByText('P4.1')).toBeTruthy();
  });

  it('renders the same screen in zh-CN', async () => {
    const { getByText } = await render(
      <ThemeProvider>
        <I18nProvider initialLanguageMode="zh-CN">
          <BaselineScreen />
        </I18nProvider>
      </ThemeProvider>,
    );
    expect(getByText('创作者工作台')).toBeTruthy();
    expect(getByText('工程基线已建立')).toBeTruthy();
    expect(getByText('P4.1')).toBeTruthy();
  });
});
