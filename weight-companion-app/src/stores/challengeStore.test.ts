import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChallengeStore } from './challengeStore';
import { useTaskStore } from './taskStore';
import { useRewardStore } from './rewardStore';
import { useRoomStore } from './roomStore';
import { createChallenge } from '../services/challengeService';
import type { SafetyScreening } from '../types';

const noSafety: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

function freshChallenge(durationDays = 180) {
  return createChallenge({
    durationDays, goalType: 'both', setupMode: 'quick', difficulty: 'normal', catTone: 'gentle', safety: noSafety,
  });
}

beforeEach(() => {
  useChallengeStore.getState().resetAll();
  useTaskStore.getState().resetAll();
  useRewardStore.getState().resetAll();
  useRoomStore.getState().resetAll();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('syncChallengeDayWithToday — 多天未開重新追上(7/8/9)', () => {
  it('7. App 多天沒開,重新打開後一次呼叫就直接追到正確 Day,不需要逐天呼叫', () => {
    const c = freshChallenge();
    useChallengeStore.getState().setChallenge(c);
    // 模擬「10 天前開始的挑戰,今天才第一次打開 App」:直接把 startDate 往前調 10 天
    useChallengeStore.setState((s) => (s.challenge ? { challenge: { ...s.challenge, startDate: '2026-07-22' } } : s));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));

    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(11);
  });

  it('8. 追日不會自動補發過去每一天的獎勵,星願幣餘額不受影響', () => {
    const c = freshChallenge();
    useChallengeStore.getState().setChallenge(c);
    useChallengeStore.setState((s) => (s.challenge ? { challenge: { ...s.challenge, startDate: '2026-07-22' } } : s));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));

    const balanceBefore = useRewardStore.getState().wallet.balance;
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(11);
    // 追日只改 challengeStore,不應該讓星願幣餘額因為「一次補了 10 天」而變動
    expect(useRewardStore.getState().wallet.balance).toBe(balanceBefore);
  });

  it('9. 追日不會為錯過的每一天建立每日任務,dailyTasks 維持空白', () => {
    const c = freshChallenge();
    useChallengeStore.getState().setChallenge(c);
    useChallengeStore.setState((s) => (s.challenge ? { challenge: { ...s.challenge, startDate: '2026-07-22' } } : s));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));

    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(Object.keys(useTaskStore.getState().dailyTasks)).toHaveLength(0);
  });
});

describe('暫停／恢復完整情境(10/11/12/13/14)', () => {
  it('10. 暫停期間即使真實日期經過好幾天,currentDay 也不會增加', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());
    useChallengeStore.getState().syncChallengeDayWithToday();

    vi.setSystemTime(new Date('2026-08-03T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(3);

    useChallengeStore.getState().pauseChallenge('indefinite');
    vi.setSystemTime(new Date('2026-08-06T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.status).toBe('paused');
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(3);
  });

  it('11. 恢復當天(暫停4天後恢復)仍維持暫停前的 Day,不因期間經過而跳號', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-03T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    useChallengeStore.getState().pauseChallenge('indefinite');

    vi.setSystemTime(new Date('2026-08-06T09:00:00'));
    useChallengeStore.getState().resumeChallenge();

    const challenge = useChallengeStore.getState().challenge;
    expect(challenge?.status).toBe('active');
    expect(challenge?.currentDay).toBe(3);
  });

  it('12. 恢復隔天才開始增加為下一個 Day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-03T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    useChallengeStore.getState().pauseChallenge('indefinite');

    vi.setSystemTime(new Date('2026-08-06T09:00:00'));
    useChallengeStore.getState().resumeChallenge();

    vi.setSystemTime(new Date('2026-08-07T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(4);
  });

  it('13. 多次暫停與恢復,累積暫停天數正確加總,不會互相覆蓋', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-03T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    useChallengeStore.getState().pauseChallenge('indefinite');
    vi.setSystemTime(new Date('2026-08-06T09:00:00'));
    useChallengeStore.getState().resumeChallenge(); // 第一次暫停:凍結 3 天

    vi.setSystemTime(new Date('2026-08-10T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday(); // Day 應該是 7(8/1~8/10共10天,扣3天暫停)
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(7);

    useChallengeStore.getState().pauseChallenge('indefinite');
    vi.setSystemTime(new Date('2026-08-12T09:00:00'));
    useChallengeStore.getState().resumeChallenge(); // 第二次暫停:凍結 2 天,累積共 5 天

    expect(useChallengeStore.getState().challenge?.accumulatedPausedDays).toBe(5);
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(7);

    vi.setSystemTime(new Date('2026-08-20T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    // 8/1~8/20 共 20 天,扣 5 天暫停 → Day15
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(15);
  });

  it('14. 同日暫停又恢復,不會多扣一天', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-05T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(5);

    useChallengeStore.getState().pauseChallenge('indefinite');
    useChallengeStore.getState().resumeChallenge(); // 同一天暫停又恢復

    expect(useChallengeStore.getState().challenge?.accumulatedPausedDays).toBe(0);
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(5);
  });
});

describe('舊資料 migration(15/16 的 store 層驗證)', () => {
  it('缺少 startDate 的舊資料,首次同步時會補齊欄位並保留原本的 currentDay', () => {
    const c = freshChallenge();
    // 模擬舊資料:沒有 startDate/accumulatedPausedDays,但 currentDay 已經走到 20
    const legacy = { ...c, currentDay: 20 } as typeof c & { startDate?: string; accumulatedPausedDays?: number };
    delete legacy.startDate;
    delete legacy.accumulatedPausedDays;
    useChallengeStore.getState().setChallenge(legacy);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-10T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    const challenge = useChallengeStore.getState().challenge;
    expect(challenge?.startDate).toBeTruthy();
    expect(challenge?.accumulatedPausedDays).toBe(0);
    // migration 當下(同一天)重算出來的 Day 應該和舊的 currentDay 一致,不會突然跳回 Day1
    expect(challenge?.currentDay).toBe(20);
  });
});

describe('挑戰完成後(不重複觸發/不重複發獎)', () => {
  it('currentDay 達 durationDays 後不再超過,狀態變為 completed,completedAt 只設定一次', () => {
    const c = freshChallenge(10);
    useChallengeStore.getState().setChallenge(c);
    useChallengeStore.setState((s) => (s.challenge ? { challenge: { ...s.challenge, startDate: '2026-07-01' } } : s));

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    const first = useChallengeStore.getState().challenge;
    expect(first?.currentDay).toBe(10);
    expect(first?.status).toBe('completed');
    expect(first?.completedAt).toBeTruthy();
    const firstCompletedAt = first?.completedAt;

    vi.setSystemTime(new Date('2026-08-05T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    const second = useChallengeStore.getState().challenge;
    expect(second?.currentDay).toBe(10);
    expect(second?.completedAt).toBe(firstCompletedAt);
  });
});

describe('20. syncChallengeDayWithToday 不重複寫入,不造成 loop', () => {
  it('同一天內重複呼叫,第二次沒有任何變化就不會寫入 store(物件參考不變)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());
    useChallengeStore.getState().syncChallengeDayWithToday();

    const challengeRefBefore = useChallengeStore.getState().challenge;
    useChallengeStore.getState().syncChallengeDayWithToday();
    const challengeRefAfter = useChallengeStore.getState().challenge;

    expect(challengeRefAfter).toBe(challengeRefBefore);
  });

  it('連續呼叫 5 次不會拋出例外,也不會讓 Day 不斷往前跑(同一天結果穩定)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());
    vi.setSystemTime(new Date('2026-08-05T09:00:00'));
    for (let i = 0; i < 5; i++) {
      useChallengeStore.getState().syncChallengeDayWithToday();
    }
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(5);
  });
});

describe('17. simulateNextDay 僅限開發模式', () => {
  it('production(DEV=false)下呼叫 simulateNextDay 完全無效,currentDay 不變', () => {
    useChallengeStore.getState().setChallenge(freshChallenge());
    const before = useChallengeStore.getState().challenge?.currentDay;

    vi.stubEnv('DEV', false);
    useChallengeStore.getState().simulateNextDay('full');

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(before);
  });

  it('DEV 模式下 simulateNextDay 正常推進一天,且和 syncChallengeDayWithToday 用同一套公式,呼叫後兩者不打架', () => {
    useChallengeStore.getState().setChallenge(freshChallenge());
    useChallengeStore.getState().simulateNextDay('full');
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(2);

    // 同一天內再呼叫正式同步,不應該把剛剛模擬出來的 Day 蓋回去
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(2);
  });
});

describe('正式階段成就解鎖(180 天挑戰的啟動期為 Day1~27)', () => {
  it('6. Day 在啟動期內前進(Day1→Day5)不解鎖 launch_stage_complete', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-05T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(5);
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBeUndefined();
  });

  it('7. 首次跨出啟動期(Day20→Day28)解鎖一次', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-20T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(20);
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBeUndefined();

    vi.setSystemTime(new Date('2026-08-28T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(28);
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBeTruthy();
  });

  it('8. App 再次啟動(同一天重複呼叫 sync)不重複解鎖,解鎖時間戳不變', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());
    vi.setSystemTime(new Date('2026-08-28T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    const firstUnlockedAt = useRoomStore.getState().achievementsUnlocked.launch_stage_complete;
    expect(firstUnlockedAt).toBeTruthy();

    // 模擬「App 重新啟動」:同一天再呼叫一次(App.tsx mount 時就會這樣呼叫)
    useChallengeStore.getState().syncChallengeDayWithToday();
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBe(firstUnlockedAt);
  });

  it('9. 多天沒開 App,重新打開一次追趕就跨過啟動期,只解鎖一次', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    // 模擬「50 天沒開 App」:一次呼叫直接從 Day1 追到 Day50,中間跨過啟動期(Day27)與適應期
    vi.setSystemTime(new Date('2026-09-19T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(50);
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBeTruthy();

    // 同一天再呼叫不會重複解鎖(時間戳不變)
    const unlockedAt = useRoomStore.getState().achievementsUnlocked.launch_stage_complete;
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBe(unlockedAt);
  });

  it('10. 暫停／恢復但沒有跨出啟動期時不解鎖', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(freshChallenge());

    vi.setSystemTime(new Date('2026-08-10T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    expect(useChallengeStore.getState().challenge?.currentDay).toBe(10);

    useChallengeStore.getState().pauseChallenge('indefinite');
    vi.setSystemTime(new Date('2026-08-13T09:00:00'));
    useChallengeStore.getState().resumeChallenge(); // 恢復後 Day 應該還在啟動期內(<=27)

    expect(useChallengeStore.getState().challenge?.currentDay).toBeLessThanOrEqual(27);
    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBeUndefined();
  });
});
