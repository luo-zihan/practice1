import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SafetyScreening, SetupMode } from '../types';

export interface OnboardingDraft {
  ageConfirmed?: boolean;
  safety?: SafetyScreening;
  setupMode?: SetupMode;
  goalType?: 'weight' | 'habit' | 'both';
  targetWeightKg?: number;
  startWeightKg?: number;
  durationDays?: number;
  difficulty?: 'gentle' | 'normal' | 'active';
  catTone?: 'gentle' | 'coach' | 'energetic' | 'quiet';
  notificationsOptIn?: boolean;
  /** BMI 用的身高／目前體重草稿,和挑戰目標用的 startWeightKg 分開,避免混淆兩種不同用途的體重輸入 */
  heightCm?: number;
  currentWeightKg?: number;
}

interface UserState {
  onboardingComplete: boolean;
  ageConfirmed18: boolean;
  draft: OnboardingDraft;
  firstDataCreatedAt?: string;
  /** 身高屬於使用者資料層,持久保存;體重一律以 recordStore 的 weightEntries 最新一筆為準,不重複存放 */
  heightCm?: number;
  updateDraft: (patch: Partial<OnboardingDraft>) => void;
  completeOnboarding: () => void;
  resetOnboarding: () => void;
  markFirstDataCreated: () => void;
  setHeightCm: (cm: number | undefined) => void;
  resetAll: () => void;
}

export const useUserStore = create<UserState>()(
  persist(
    (set, get) => ({
      onboardingComplete: false,
      ageConfirmed18: false,
      draft: {},
      heightCm: undefined,
      updateDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
      completeOnboarding: () => set({ onboardingComplete: true, ageConfirmed18: !!get().draft.ageConfirmed }),
      resetOnboarding: () => set({ onboardingComplete: false, draft: {} }),
      markFirstDataCreated: () => {
        if (!get().firstDataCreatedAt) set({ firstDataCreatedAt: new Date().toISOString() });
      },
      setHeightCm: (cm) => set({ heightCm: cm }),
      resetAll: () => set({ onboardingComplete: false, ageConfirmed18: false, draft: {}, firstDataCreatedAt: undefined, heightCm: undefined }),
    }),
    { name: 'wca:v1:user' }
  )
);
