import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton } from '../components/buttons';
import { CatCompanionCard } from '../components/cards';
import { EmptyState } from '../components/feedback';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRoomStore } from '../stores/roomStore';
import { STAGE_KEYS } from '../services/challengeService';
import { findAsset } from '../data/roomAssets';
import type { StageKey } from '../types';

const STAGE_REWARD_AMOUNT = 30;
const STAGE_MEMENTO_ASSET: Record<StageKey, string> = {
  launch: 'plant_small', adapt: 'cat_mug', stabilize: 'cat_cushion',
  breakthrough: 'cat_scarf', reinforce: 'night_lamp', maintain: 'round_rug',
};

export default function StageCompletePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const grantEventOnce = useRewardStore((s) => s.grantEventOnce);
  const addPurchasedOnly = useRoomStore((s) => s.addPurchasedOnly);

  const completedStages = challenge ? challenge.stages.filter((s) => challenge.currentDay > s.endDay) : [];
  const stage = completedStages[completedStages.length - 1];
  const assetId = stage ? STAGE_MEMENTO_ASSET[stage.key] : null;
  const mementoName = assetId ? findAsset(assetId)?.nameKey : null;

  const nextStageIdx = stage ? STAGE_KEYS.indexOf(stage.key) + 1 : -1;
  const nextStageKey = nextStageIdx >= 0 && nextStageIdx < STAGE_KEYS.length ? STAGE_KEYS[nextStageIdx] : null;

  useEffect(() => {
    if (!stage || !assetId) return;
    const granted = grantEventOnce(`stage:${stage.key}`, STAGE_REWARD_AMOUNT);
    if (granted > 0) addPurchasedOnly(assetId, 0);
  }, [stage, assetId, grantEventOnce, addPurchasedOnly]);

  if (!challenge || !stage) {
    return (
      <AppScaffold>
        <TopAppBar title={t('stageComplete.title')} onBack={() => navigate('/home')} />
        <EmptyState title={t('insights.state.noData')} />
      </AppScaffold>
    );
  }

  return (
    <AppScaffold>
      <TopAppBar title={t('stageComplete.title')} onBack={() => navigate('/home')} />
      <div className="stack">
        <div className="card">
          <div className="font-bold">{t(`stage.${stage.key}`)}</div>
          <div className="text-sm text-muted">{t('stageComplete.daysWalked', { days: stage.days })}</div>
        </div>
        <CatCompanionCard message={t('stageComplete.daysWalked', { days: stage.days })} mood="cheer" />
        {mementoName && (
          <div className="card text-sm">{t('stageComplete.memento', { item: t(mementoName) })}</div>
        )}
        {nextStageKey && (
          <div className="text-sm text-muted">{t('stageComplete.nextStage', { stage: t(`stage.${nextStageKey}`) })}</div>
        )}
        <PrimaryButton onClick={() => navigate('/home')}>{t('stageComplete.continue')}</PrimaryButton>
      </div>
    </AppScaffold>
  );
}
