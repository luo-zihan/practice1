import { useSearchParams } from 'react-router-dom';
import { getDateEditState, todayStr } from '../services/dateUtil';

/** 讀取紀錄頁的目標日期(預設今天),並依 48 小時規則判斷可補登／已鎖定／未來 */
export function useRecordDate() {
  const [params] = useSearchParams();
  const date = params.get('date') ?? todayStr();
  const state = getDateEditState(date);
  return { date, state, isLocked: state === 'locked', isFuture: state === 'future' };
}
