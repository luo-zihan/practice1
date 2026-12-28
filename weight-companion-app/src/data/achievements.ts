export interface AchievementDef {
  id: string;
  titleKey: string;
  descriptionKey: string;
}

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  { id: 'first_record', titleKey: 'ach.first_record.title', descriptionKey: 'ach.first_record.desc' },
  { id: 'first_rest_day', titleKey: 'ach.first_rest_day.title', descriptionKey: 'ach.first_rest_day.desc' },
  { id: 'first_return', titleKey: 'ach.first_return.title', descriptionKey: 'ach.first_return.desc' },
  { id: 'seven_days_participation', titleKey: 'ach.seven_days_participation.title', descriptionKey: 'ach.seven_days_participation.desc' },
  { id: 'launch_stage_complete', titleKey: 'ach.launch_stage_complete.title', descriptionKey: 'ach.launch_stage_complete.desc' },
  { id: 'first_room_arrange', titleKey: 'ach.first_room_arrange.title', descriptionKey: 'ach.first_room_arrange.desc' },
  { id: 'first_purchase', titleKey: 'ach.first_purchase.title', descriptionKey: 'ach.first_purchase.desc' },
];
