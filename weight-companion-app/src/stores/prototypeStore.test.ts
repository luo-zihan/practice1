import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPrototypeToolsEnabled, usePrototypeStore } from './prototypeStore';
import { useChallengeStore } from './challengeStore';
import { useUserStore } from './userStore';

beforeEach(() => {
  usePrototypeStore.getState().resetAll();
  useChallengeStore.getState().resetAll();
  useUserStore.getState().resetAll();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isPrototypeToolsEnabled', () => {
  it('1. 開發模式(vitest 預設 DEV=true)回傳 true', () => {
    expect(isPrototypeToolsEnabled()).toBe(true);
  });

  it('2. 模擬正式 build(DEV=false)回傳 false', () => {
    vi.stubEnv('DEV', false);
    expect(isPrototypeToolsEnabled()).toBe(false);
  });
});

describe('loadFixture 的正式環境守門', () => {
  it('3. DEV 模式下可正常載入情境,寫入真實 store', () => {
    usePrototypeStore.getState().loadFixture('A');
    expect(usePrototypeStore.getState().mode).toBe('A');
    expect(useUserStore.getState().onboardingComplete).toBe(true);
    expect(useChallengeStore.getState().challenge).not.toBeNull();
  });

  it('4. production(DEV=false)下呼叫 loadFixture 不會有任何效果,不覆蓋真實資料', () => {
    vi.stubEnv('DEV', false);
    useChallengeStore.getState().resetAll();
    useUserStore.getState().resetAll();

    usePrototypeStore.getState().loadFixture('D');

    expect(usePrototypeStore.getState().mode).toBeNull();
    expect(usePrototypeStore.getState().finalReportStats).toBeNull();
    expect(useUserStore.getState().onboardingComplete).toBe(false);
    expect(useChallengeStore.getState().challenge).toBeNull();
  });
});

describe('resetAll', () => {
  it('5. 清除全部資料流程呼叫 resetAll 後,情境/報告假資料/視覺測試旗標全部歸零', () => {
    usePrototypeStore.getState().loadFixture('D');
    usePrototypeStore.getState().setPendingRoomEditSeed(true);
    expect(usePrototypeStore.getState().mode).toBe('D');
    expect(usePrototypeStore.getState().pendingRoomEditSeed).toBe(true);

    usePrototypeStore.getState().resetAll();

    expect(usePrototypeStore.getState().mode).toBeNull();
    expect(usePrototypeStore.getState().finalReportStats).toBeNull();
    expect(usePrototypeStore.getState().pendingRoomEditSeed).toBe(false);
  });
});
