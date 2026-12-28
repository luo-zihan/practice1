import type { FoodMealType } from '../types';

export type FoodConfidence = 'official' | 'verified' | 'community' | 'estimated' | 'private';

export interface FoodDef {
  id: string;
  nameKey: string;
  caloriesPerServing: number | null; // null = 未知,不可當作0
  servingLabelKey: string;
  confidence: FoodConfidence;
  /** 適用餐次,缺省(undefined)一律視為 'all',見 foodMealTypesOf() */
  mealTypes?: FoodMealType[];
}

export const FOOD_DATABASE: FoodDef[] = [
  // 早餐
  { id: 'sandwich', nameKey: 'food.sandwich', caloriesPerServing: 300, servingLabelKey: 'food.serving.piece', confidence: 'estimated', mealTypes: ['breakfast', 'lateSnack'] },
  { id: 'toast', nameKey: 'food.toast', caloriesPerServing: 120, servingLabelKey: 'food.serving.piece', confidence: 'estimated', mealTypes: ['breakfast'] },
  { id: 'egg_pancake', nameKey: 'food.egg_pancake', caloriesPerServing: 250, servingLabelKey: 'food.serving.piece', confidence: 'estimated', mealTypes: ['breakfast'] },
  { id: 'mantou', nameKey: 'food.mantou', caloriesPerServing: 150, servingLabelKey: 'food.serving.piece', confidence: 'estimated', mealTypes: ['breakfast'] },
  { id: 'onigiri', nameKey: 'food.onigiri', caloriesPerServing: 180, servingLabelKey: 'food.serving.piece', confidence: 'community', mealTypes: ['breakfast', 'lateSnack'] },
  { id: 'tea_egg', nameKey: 'food.tea_egg', caloriesPerServing: 80, servingLabelKey: 'food.serving.piece', confidence: 'community', mealTypes: ['breakfast'] },
  { id: 'egg', nameKey: 'food.egg', caloriesPerServing: 78, servingLabelKey: 'food.serving.piece', confidence: 'official', mealTypes: ['breakfast'] },
  { id: 'sweet_potato', nameKey: 'food.sweet_potato', caloriesPerServing: 120, servingLabelKey: 'food.serving.piece', confidence: 'verified', mealTypes: ['breakfast', 'snack'] },

  // 午餐 / 晚餐
  { id: 'rice', nameKey: 'food.rice', caloriesPerServing: 280, servingLabelKey: 'food.serving.bowl', confidence: 'official', mealTypes: ['lunch', 'dinner'] },
  { id: 'bento', nameKey: 'food.bento', caloriesPerServing: null, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lunch', 'dinner'] },
  { id: 'chicken_breast', nameKey: 'food.chicken_breast', caloriesPerServing: 165, servingLabelKey: 'food.serving.portion', confidence: 'official', mealTypes: ['lunch', 'dinner'] },
  { id: 'blanched_greens', nameKey: 'food.blanched_greens', caloriesPerServing: 45, servingLabelKey: 'food.serving.portion', confidence: 'verified', mealTypes: ['lunch', 'dinner'] },
  { id: 'beef_noodle_soup', nameKey: 'food.beef_noodle_soup', caloriesPerServing: 650, servingLabelKey: 'food.serving.bowl', confidence: 'estimated', mealTypes: ['lunch', 'dinner'] },
  { id: 'dumplings', nameKey: 'food.dumplings', caloriesPerServing: 400, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lunch', 'dinner'] },
  { id: 'hot_pot', nameKey: 'food.hot_pot', caloriesPerServing: null, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lunch', 'dinner'] },
  { id: 'noodles', nameKey: 'food.noodles', caloriesPerServing: null, servingLabelKey: 'food.serving.bowl', confidence: 'estimated', mealTypes: ['lunch', 'dinner'] },

  // 點心
  { id: 'fruit', nameKey: 'food.fruit', caloriesPerServing: 80, servingLabelKey: 'food.serving.portion', confidence: 'verified', mealTypes: ['snack', 'lateSnack'] },
  { id: 'yogurt', nameKey: 'food.yogurt', caloriesPerServing: 150, servingLabelKey: 'food.serving.cup', confidence: 'verified', mealTypes: ['snack'] },
  { id: 'cookies', nameKey: 'food.cookies', caloriesPerServing: 100, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['snack'] },
  { id: 'nuts', nameKey: 'food.nuts', caloriesPerServing: 170, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['snack'] },
  { id: 'small_cake', nameKey: 'food.small_cake', caloriesPerServing: 250, servingLabelKey: 'food.serving.piece', confidence: 'estimated', mealTypes: ['snack'] },

  // 宵夜
  { id: 'instant_noodles', nameKey: 'food.instant_noodles', caloriesPerServing: 450, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lateSnack'] },
  { id: 'braised_snacks', nameKey: 'food.braised_snacks', caloriesPerServing: null, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lateSnack'] },
  { id: 'popcorn_chicken', nameKey: 'food.popcorn_chicken', caloriesPerServing: 500, servingLabelKey: 'food.serving.portion', confidence: 'estimated', mealTypes: ['lateSnack'] },

  // 飲品
  { id: 'unsweet_tea', nameKey: 'food.unsweet_tea', caloriesPerServing: 0, servingLabelKey: 'food.serving.cup', confidence: 'verified', mealTypes: ['drink'] },
  { id: 'soy_milk_unsweet', nameKey: 'food.soy_milk_unsweet', caloriesPerServing: 60, servingLabelKey: 'food.serving.cup', confidence: 'verified', mealTypes: ['breakfast', 'drink'] },
  { id: 'milk', nameKey: 'food.milk', caloriesPerServing: 120, servingLabelKey: 'food.serving.cup', confidence: 'verified', mealTypes: ['breakfast', 'drink'] },
  { id: 'coffee_black', nameKey: 'food.coffee_black', caloriesPerServing: 5, servingLabelKey: 'food.serving.cup', confidence: 'verified', mealTypes: ['breakfast', 'drink'] },
  { id: 'latte', nameKey: 'food.latte', caloriesPerServing: 150, servingLabelKey: 'food.serving.cup', confidence: 'estimated', mealTypes: ['drink'] },
  { id: 'juice', nameKey: 'food.juice', caloriesPerServing: 110, servingLabelKey: 'food.serving.cup', confidence: 'estimated', mealTypes: ['drink'] },
  { id: 'soda', nameKey: 'food.soda', caloriesPerServing: 140, servingLabelKey: 'food.serving.cup', confidence: 'estimated', mealTypes: ['drink'] },
  { id: 'water', nameKey: 'food.water', caloriesPerServing: 0, servingLabelKey: 'food.serving.cup', confidence: 'official', mealTypes: ['all'] },
];

export function findFood(id: string): FoodDef | undefined {
  return FOOD_DATABASE.find((f) => f.id === id);
}

/** 缺少 mealTypes 標記的食物(例如未來新增卻忘了標記、或舊資料)一律視為 'all',不會因分類而消失 */
export function foodMealTypesOf(food: FoodDef): FoodMealType[] {
  return food.mealTypes && food.mealTypes.length > 0 ? food.mealTypes : ['all'];
}

export function isFoodSuitableForMeal(food: FoodDef, mealType: FoodMealType): boolean {
  const types = foodMealTypesOf(food);
  return types.includes('all') || types.includes(mealType);
}
