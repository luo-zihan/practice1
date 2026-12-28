import { useNavigate, useParams } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { EmptyState } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';

/** 最小可用的週報詳情頁:唯讀顯示已保存的 WeeklyReviewRecord,供報告列表的「已完成」週報點入查看 */
export default function WeeklyReviewDetailPage() {
  const { weekKey = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const record = useChallengeStore((s) => s.weeklyReviews.find((r) => r.weekKey === weekKey));

  return (
    <AppScaffold>
      <TopAppBar title={t('insights.reports.detail.title')} onBack={() => navigate('/insights/reports')} />
      <div className="stack">
        {!record ? (
          <EmptyState icon="📄" title={t('insights.state.noData')} />
        ) : (
          <>
            <div className="card stack">
              <div className="row-between text-sm">
                <span className="text-muted">{record.weekKey}</span>
                <span className="font-bold">{t(`weeklyReview.difficulty.${record.difficultyChoice}`)}</span>
              </div>
              <div className="text-xs text-muted">{t('insights.reports.detail.completedAt')}: {record.completedAt.slice(0, 10)}</div>
            </div>

            <div className="section-title">{t('weeklyReview.reflection.title')}</div>
            <div className="card text-sm">{record.reflection || '—'}</div>

            <div className="section-title">{t('weeklyReview.focusNext.title')}</div>
            <div className="card text-sm">{record.focusNext || '—'}</div>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
