import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput, NumberInput, SegmentedControl } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { FOOD_DATABASE, findFood, isFoodSuitableForMeal, type FoodDef } from '../../data/foodDatabase';
import type { FoodItemEntry, FoodMealType } from '../../types';

type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'lateSnack' | 'drink' | 'custom';
const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack', 'lateSnack', 'drink', 'custom'];
const RECENT_LIMIT = 6;

function itemCalorieText(item: FoodItemEntry): string | null {
  if (item.calories == null) return null;
  return `${Math.round(item.calories * item.portion)} kcal`;
}

function FoodRow({
  food, isFavorite, onToggleFavorite, onAdd, showCalories, mismatchNotice,
}: {
  food: FoodDef; isFavorite: boolean; onToggleFavorite: () => void; onAdd: () => void; showCalories: boolean; mismatchNotice?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="row-between card">
      <div className="grow">
        <div>{t(food.nameKey)}</div>
        <div className="text-xs text-muted">
          {t(`record.food.confidence.${food.confidence}`)}
          {showCalories && (food.caloriesPerServing != null ? ` · ${food.caloriesPerServing} kcal / ${t(food.servingLabelKey)}` : ` · ${t('record.food.calorieUnknown')}`)}
        </div>
        {mismatchNotice && <div className="text-xs text-muted">{mismatchNotice}</div>}
      </div>
      <div className="row" style={{ gap: 4 }}>
        <button type="button" className="icon-btn" aria-label={t(isFavorite ? 'record.food.favorite.remove' : 'record.food.favorite.add')} onClick={onToggleFavorite}>
          {isFavorite ? '★' : '☆'}
        </button>
        <SecondaryButton onClick={onAdd} style={{ width: 'auto' }}>{t('common.add')}</SecondaryButton>
      </div>
    </div>
  );
}

export default function FoodRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const [searchParams] = useSearchParams();
  // 只有從首頁快速紀錄進來時才在儲存後直接返回首頁;其他既有入口(日曆/任務卡)
  // 都沒有帶這個參數,行為維持原樣,留在本頁繼續補其他餐次
  const fromQuickRecord = searchParams.get('from') === 'home';
  // 從日曆日期詳情頁的「編輯歷史」進來時會帶這個既有紀錄的 id,把表單切換成編輯這一餐,
  // 儲存時改呼叫 updateFood 而非 addFood,不建立第二套儲存邏輯
  const editId = searchParams.get('editId');
  const foodEntries = useRecordStore((s) => s.foodEntries);
  const addFood = useRecordStore((s) => s.addFood);
  const updateFood = useRecordStore((s) => s.updateFood);
  const removeFood = useRecordStore((s) => s.removeFood);
  const addFullness = useRecordStore((s) => s.addFullness);
  const favoriteFoodIds = useRecordStore((s) => s.favoriteFoodIds);
  const toggleFavoriteFood = useRecordStore((s) => s.toggleFavoriteFood);
  const calorieMode = useSettingsStore((s) => s.calorieMode);
  const showCalories = calorieMode !== 'hidden';

  const editingEntry = editId ? foodEntries.find((f) => f.id === editId) : undefined;

  const [mealType, setMealType] = useState<MealType>(editingEntry?.mealType ?? 'breakfast');
  const [query, setQuery] = useState('');
  const [customName, setCustomName] = useState('');
  const [draftItems, setDraftItems] = useState<FoodItemEntry[]>(editingEntry?.items ?? []);

  const catalogMealType: FoodMealType | null = mealType === 'custom' ? null : mealType;

  const usedIds = new Set<string>();

  const recentForMeal: FoodDef[] = [];
  if (catalogMealType) {
    const relevantEntries = [...foodEntries]
      .filter((f) => f.mealType === mealType)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const entry of relevantEntries) {
      for (const item of entry.items) {
        const food = !item.customName ? findFood(item.foodId) : undefined;
        if (food && !usedIds.has(food.id)) {
          usedIds.add(food.id);
          recentForMeal.push(food);
        }
      }
      if (recentForMeal.length >= RECENT_LIMIT) break;
    }
  }

  const favoriteFoods = FOOD_DATABASE.filter((f) => favoriteFoodIds.includes(f.id) && !usedIds.has(f.id));
  favoriteFoods.forEach((f) => usedIds.add(f.id));

  const suitableForMeal = catalogMealType
    ? FOOD_DATABASE.filter((f) => isFoodSuitableForMeal(f, catalogMealType) && !usedIds.has(f.id))
    : [];

  const searchResults = query.trim()
    ? FOOD_DATABASE.filter((f) => t(f.nameKey).toLowerCase().includes(query.trim().toLowerCase()))
    : [];

  const addFromDb = (foodId: string) => {
    const food = findFood(foodId);
    if (!food) return;
    setDraftItems((items) => [...items, {
      foodId: food.id, portion: 1, confidence: food.confidence, calories: food.caloriesPerServing ?? undefined,
    }]);
  };

  const addCustom = () => {
    if (!customName.trim()) return;
    setDraftItems((items) => [...items, {
      foodId: `custom_${Date.now()}`, customName: customName.trim(), portion: 1, confidence: 'private',
    }]);
    setCustomName('');
  };

  const updatePortion = (idx: number, portion: number) => {
    setDraftItems((items) => items.map((it, i) => (i === idx ? { ...it, portion } : it)));
  };

  const removeDraftItem = (idx: number) => {
    setDraftItems((items) => items.filter((_, i) => i !== idx));
  };

  const saveMeal = () => {
    if (draftItems.length === 0) return;
    if (editingEntry) {
      // 編輯既有整餐:直接更新這筆,完成後固定返回原本的日期詳情頁,不回首頁、不留在本頁
      updateFood(editingEntry.id, { mealType, items: draftItems });
      if (!isLocked) recalc(date);
      navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'food' } });
      return;
    }
    addFood({ date, mealType, items: draftItems });
    setDraftItems([]);
    if (!isLocked) recalc(date);
    if (fromQuickRecord) {
      navigate('/home', { state: { justSavedCategory: 'food' } });
      return;
    }
    showSaved(t('common.savedToDate', { date }));
  };

  const handleRemoveEntry = (id: string) => {
    removeFood(id);
    if (!isLocked) recalc(date);
  };

  const handleFullness = () => {
    addFullness(date);
    if (!isLocked) recalc(date);
  };

  const todaysEntries = foodEntries.filter((f) => f.date === date);

  return (
    <AppScaffold>
      <TopAppBar title={t('record.food.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.food.mealType')}>
              <SegmentedControl
                ariaLabel={t('record.food.mealType')}
                value={mealType}
                onChange={setMealType}
                options={MEAL_TYPES.map((m) => ({ value: m, label: t(`record.meal.${m}`) }))}
              />
            </FormField>

            <FormField label={t('record.food.searchPlaceholder')}>
              <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('record.food.searchPlaceholder')} />
            </FormField>

            {recentForMeal.length > 0 && (
              <>
                <div className="section-title">{t('record.food.recentForMeal')}</div>
                <div className="stack">
                  {recentForMeal.map((food) => (
                    <FoodRow
                      key={food.id}
                      food={food}
                      showCalories={showCalories}
                      isFavorite={favoriteFoodIds.includes(food.id)}
                      onToggleFavorite={() => toggleFavoriteFood(food.id)}
                      onAdd={() => addFromDb(food.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {favoriteFoods.length > 0 && (
              <>
                <div className="section-title">{t('record.food.favorites')}</div>
                <div className="stack">
                  {favoriteFoods.map((food) => (
                    <FoodRow
                      key={food.id}
                      food={food}
                      showCalories={showCalories}
                      isFavorite
                      onToggleFavorite={() => toggleFavoriteFood(food.id)}
                      onAdd={() => addFromDb(food.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {suitableForMeal.length > 0 && (
              <>
                <div className="section-title">{t('record.food.suitableForMeal')}</div>
                <div className="stack">
                  {suitableForMeal.map((food) => (
                    <FoodRow
                      key={food.id}
                      food={food}
                      showCalories={showCalories}
                      isFavorite={favoriteFoodIds.includes(food.id)}
                      onToggleFavorite={() => toggleFavoriteFood(food.id)}
                      onAdd={() => addFromDb(food.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {query.trim() && (
              <>
                <div className="section-title">{t('record.food.searchResults')}</div>
                <div className="stack">
                  {searchResults.length === 0 ? (
                    <div className="text-sm text-muted">{t('calendar.noData')}</div>
                  ) : (
                    searchResults.map((food) => (
                      <FoodRow
                        key={food.id}
                        food={food}
                        showCalories={showCalories}
                        isFavorite={favoriteFoodIds.includes(food.id)}
                        onToggleFavorite={() => toggleFavoriteFood(food.id)}
                        onAdd={() => addFromDb(food.id)}
                        mismatchNotice={catalogMealType && !isFoodSuitableForMeal(food, catalogMealType) ? t('record.food.mismatchNotice') : undefined}
                      />
                    ))
                  )}
                </div>
              </>
            )}

            <FormField label={t('record.food.customFoodName')}>
              <div className="row">
                <TextInput value={customName} onChange={(e) => setCustomName(e.target.value)} />
                <SecondaryButton onClick={addCustom} style={{ width: 'auto' }}>{t('common.add')}</SecondaryButton>
              </div>
            </FormField>

            {draftItems.length > 0 && (
              <>
                <div className="section-title">{t('record.food.addedToMeal')}</div>
                <div className="card stack">
                  {draftItems.map((item, idx) => {
                    const food = findFood(item.foodId);
                    const name = item.customName ?? (food ? t(food.nameKey) : item.foodId);
                    const calText = itemCalorieText(item);
                    return (
                      <div key={idx} className="row-between">
                        <div>
                          <div>{name}</div>
                          <div className="text-xs text-muted">
                            {t(`record.food.confidence.${item.confidence}`)}
                            {showCalories && (calText ? ` · ${calText}` : ` · ${t('record.food.calorieUnknown')}`)}
                          </div>
                        </div>
                        <div className="row">
                          <NumberInput value={item.portion} step={0.5} min={0.5} max={10} onChange={(v) => updatePortion(idx, v)} />
                          <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => removeDraftItem(idx)}>✕</button>
                        </div>
                      </div>
                    );
                  })}
                  <PrimaryButton onClick={saveMeal}>{t('common.save')}</PrimaryButton>
                </div>
              </>
            )}

            <SecondaryButton onClick={handleFullness}>{t('record.food.addFullness')}</SecondaryButton>

            <div className="section-title">{t('record.food.todaySummary')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((entry) => (
                  <div key={entry.id} className="card">
                    <div className="row-between">
                      <span className="font-bold">{t(`record.meal.${entry.mealType}`)}</span>
                      <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemoveEntry(entry.id)}>✕</button>
                    </div>
                    {entry.items.map((item, i) => {
                      const food = findFood(item.foodId);
                      const name = item.customName ?? (food ? t(food.nameKey) : item.foodId);
                      const calText = itemCalorieText(item);
                      return (
                        <div key={i} className="row-between text-sm text-muted">
                          <span>{name} × {item.portion}</span>
                          {showCalories && <span>{calText ?? t('record.food.calorieUnknown')}</span>}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <SavedToast message={toastMessage} />
    </AppScaffold>
  );
}
