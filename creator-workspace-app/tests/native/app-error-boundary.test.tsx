import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';

function Boom(): never {
  throw new Error('boom');
}

describe('AppErrorBoundary', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    (console.error as jest.Mock).mockRestore();
  });

  it('renders children when there is no error', async () => {
    const { getByText } = await render(
      <AppErrorBoundary>
        <Text>ok</Text>
      </AppErrorBoundary>,
    );
    expect(getByText('ok')).toBeTruthy();
  });

  it('renders the fallback message when a child throws', async () => {
    const { getByText } = await render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
    expect(getByText('應用程式發生未預期錯誤')).toBeTruthy();
    expect(getByText('請重新啟動應用程式')).toBeTruthy();
  });
});
