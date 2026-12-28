import { describe, expect, it } from 'vitest';
import { STRINGS } from './strings';

describe('15. 分析頁不再顯示 Prototype示意資料', () => {
  it('common.prototypeNote 已移除,分析頁不再有全域的 Prototype 提示字串', () => {
    expect(STRINGS['common.prototypeNote']).toBeUndefined();
  });

  it('可能關聯頁不再使用示意用的假關聯文案(sleepCraving／taskSwap)', () => {
    expect(STRINGS['insights.association.sleepCraving.title']).toBeUndefined();
    expect(STRINGS['insights.association.sleepCraving.fact']).toBeUndefined();
    expect(STRINGS['insights.association.taskSwap.title']).toBeUndefined();
    expect(STRINGS['insights.association.taskSwap.fact']).toBeUndefined();
  });

  it('習慣頁不再使用「尚未記錄任務替換行為」的佔位卡文案', () => {
    expect(STRINGS['insights.habits.taskSwap.fact']).toBeUndefined();
  });

  it('新的可能關聯與空狀態文案皆有 zh-TW/zh-CN/en 三語,且不含 Prototype 字樣', () => {
    const keysToCheck = [
      'insights.association.threshold',
      'insights.association.compareTemplateNumeric',
      'insights.association.compareTemplateBoolean',
      'insights.state.emptyTrend',
      'insights.reports.weeklySummary.empty',
    ];
    for (const key of keysToCheck) {
      const entry = STRINGS[key];
      expect(entry, `missing key: ${key}`).toBeDefined();
      expect(entry['zh-TW']).toBeTruthy();
      expect(entry['zh-CN']).toBeTruthy();
      expect(entry.en).toBeTruthy();
      expect(entry['zh-TW']).not.toMatch(/[Pp]rototype|示意/);
      expect(entry.en).not.toMatch(/[Pp]rototype/);
    }
  });
});

describe('16／18. 健康免責聲明與備份／清除資料文案三語齊全', () => {
  function expectFullyTranslated(key: string) {
    const entry = STRINGS[key];
    expect(entry, `missing key: ${key}`).toBeDefined();
    expect(entry['zh-TW'].trim().length).toBeGreaterThan(0);
    expect(entry['zh-CN'].trim().length).toBeGreaterThan(0);
    expect(entry.en.trim().length).toBeGreaterThan(0);
  }

  it('健康免責聲明標題與 7 條內容皆有三語', () => {
    expectFullyTranslated('disclaimer.title');
    for (let i = 1; i <= 7; i++) expectFullyTranslated(`disclaimer.point${i}`);
  });

  it('備份／匯入／清除全部資料相關文案皆有三語', () => {
    [
      'backup.title', 'backup.export.title', 'backup.export.button', 'backup.export.success',
      'restore.title', 'restore.selectFile', 'restore.modeTitle', 'restore.mode.overwrite', 'restore.mode.merge',
      'restore.confirmTitle', 'restore.success', 'restore.rollbackNotice',
      'deleteAll.title', 'deleteAll.warning', 'deleteAll.confirmStep1', 'deleteAll.confirmTextInstruction',
      'deleteAll.confirmTextMismatch', 'deleteAll.done',
      'me.legal.section', 'me.legal.disclaimer', 'me.legal.privacy', 'me.legal.terms',
      'me.about.section', 'me.about.appVersion', 'me.about.dataSchemaVersion', 'me.about.backupSchemaVersion',
    ].forEach(expectFullyTranslated);
  });

  it('匯入錯誤訊息皆有三語,且不暴露內部堆疊(不包含 "at "／".ts:"／"Error:" 這類技術字樣)', () => {
    const errorKeys = [
      'restore.error.invalidJson', 'restore.error.invalidStructure', 'restore.error.invalidSchemaVersion',
      'restore.error.invalidDate', 'restore.error.missingField', 'restore.error.invalidRecordsPayload',
      'restore.error.futureVersion', 'restore.error.unsupportedVersion', 'restore.error.applyFailed', 'restore.error.generic',
    ];
    for (const key of errorKeys) {
      expectFullyTranslated(key);
      expect(STRINGS[key].en).not.toMatch(/\.ts:|Error:|at \w+\(/);
    }
  });

  it('測試13:日曆「編輯歷史」紀錄管理相關文案皆有三語,不在 TSX 中硬寫中文', () => {
    [
      'calendar.dayDetail.editHistory', 'calendar.dayDetail.editHistory.empty',
      'calendar.dayDetail.editRecordAria', 'calendar.dayDetail.deleteRecordAria',
      'calendar.dayDetail.deleteConfirm.title', 'calendar.dayDetail.deleteConfirm.body',
      'calendar.dayDetail.deleted', 'calendar.dayDetail.updated',
      'common.edit', 'common.delete', 'common.cancel', 'common.confirm',
    ].forEach(expectFullyTranslated);
  });

  it('黑貓配件穿戴(catAccessory)相關文案皆有三語,不在 TSX 中硬寫中文', () => {
    [
      'catAccessory.title', 'catAccessory.equip', 'catAccessory.unequip', 'catAccessory.equipped',
      'catAccessory.none', 'catAccessory.goToInventory', 'catAccessory.notOwned', 'catAccessory.overlayPending',
    ].forEach(expectFullyTranslated);
  });
});

describe('P8.1｜正式隱私政策頁(privacy.*)三語齊全,且內容不聲稱不存在的雲端/第三方服務', () => {
  function expectFullyTranslated(key: string) {
    const entry = STRINGS[key];
    expect(entry, `missing key: ${key}`).toBeDefined();
    expect(entry['zh-TW'].trim().length).toBeGreaterThan(0);
    expect(entry['zh-CN'].trim().length).toBeGreaterThan(0);
    expect(entry.en.trim().length).toBeGreaterThan(0);
  }

  const PRIVACY_KEYS = [
    'privacy.title', 'privacy.lastUpdated',
    'privacy.section.dataCollected.title',
    'privacy.section.dataCollected.health.title', 'privacy.section.dataCollected.appState.title',
    'privacy.section.dataUse.title', 'privacy.section.dataUse.body',
    'privacy.section.storage.title', 'privacy.section.storage.body',
    'privacy.section.backup.title', 'privacy.section.backup.body',
    'privacy.section.deletion.title', 'privacy.section.deletion.body',
    'privacy.section.thirdParty.title', 'privacy.section.thirdParty.body',
    'privacy.section.permissions.title', 'privacy.section.permissions.body',
    'privacy.section.health.title', 'privacy.section.health.body',
    'privacy.section.minors.title', 'privacy.section.minors.body',
    'privacy.section.changes.title', 'privacy.section.changes.body',
    'privacy.section.contact.title', 'privacy.section.contact.body', 'privacy.section.contact.bodyPending',
  ];

  it('標題與十一個主要章節(資料蒐集/用途/儲存位置/備份/刪除/第三方/權限/健康/未成年/變更/聯絡)皆有 zh-TW/zh-CN/en 三語', () => {
    PRIVACY_KEYS.forEach(expectFullyTranslated);
  });

  it('身高/體重/BMI/目標體重/飲食/喝水/活動/睡眠等 9 項健康紀錄條目皆有三語', () => {
    for (let i = 1; i <= 9; i++) expectFullyTranslated(`privacy.section.dataCollected.health.item${i}`);
  });

  it('挑戰日期/任務/星願幣/房間/黑貓配件/偏好設定等 6 項 App 使用狀態條目皆有三語', () => {
    for (let i = 1; i <= 6; i++) expectFullyTranslated(`privacy.section.dataCollected.appState.item${i}`);
  });

  it('資料儲存位置章節明確寫本機儲存,且是以「沒有帳號登入或雲端同步」的否定語氣陳述,不是宣稱有這些功能', () => {
    const body = STRINGS['privacy.section.storage.body'];
    expect(body['zh-TW']).toContain('本機');
    expect(body['zh-TW']).toContain('沒有帳號登入或雲端同步');
    expect(body.en.toLowerCase()).toContain('local storage');
    expect(body.en).toMatch(/no account login or cloud sync/i);
  });

  it('第三方服務章節明確寫「目前不使用」,而不是宣稱有分析/廣告/第三方登入服務', () => {
    const body = STRINGS['privacy.section.thirdParty.body'];
    expect(body['zh-TW']).toContain('不使用第三方分析工具');
    expect(body.en).toMatch(/does not use third-party/i);
  });

  it('聯絡方式的「尚無信箱」文案不含 @,不會顯示假 email', () => {
    expect(STRINGS['privacy.section.contact.bodyPending']['zh-TW']).not.toContain('@');
    expect(STRINGS['privacy.section.contact.bodyPending'].en).not.toContain('@');
  });

  it('政策內容不含 Prototype/示意/測試/TODO/lorem 等開發期文案殘留', () => {
    PRIVACY_KEYS.forEach((key) => {
      const entry = STRINGS[key];
      expect(entry['zh-TW']).not.toMatch(/[Pp]rototype|示意|測試用|TODO/);
      expect(entry.en).not.toMatch(/[Pp]rototype|TODO|lorem/i);
    });
  });
});

describe('P8.2｜正式使用條款頁(terms.*)三語齊全,且內容不聲稱不存在的付費購買/退款/雲端救援機制', () => {
  function expectFullyTranslated(key: string) {
    const entry = STRINGS[key];
    expect(entry, `missing key: ${key}`).toBeDefined();
    expect(entry['zh-TW'].trim().length).toBeGreaterThan(0);
    expect(entry['zh-CN'].trim().length).toBeGreaterThan(0);
    expect(entry.en.trim().length).toBeGreaterThan(0);
  }

  const TERMS_KEYS = [
    'terms.title', 'terms.lastUpdated',
    'terms.section.scope.title', 'terms.section.scope.body',
    'terms.section.service.title', 'terms.section.service.body',
    'terms.section.health.title', 'terms.section.health.body',
    'terms.section.userResponsibility.title', 'terms.section.userResponsibility.body',
    'terms.section.dataResponsibility.title', 'terms.section.dataResponsibility.body',
    'terms.section.virtualCurrency.title', 'terms.section.virtualCurrency.body',
    'terms.section.roomAndAccessories.title', 'terms.section.roomAndAccessories.body',
    'terms.section.availability.title', 'terms.section.availability.body',
    'terms.section.prohibited.title', 'terms.section.prohibited.body',
    'terms.section.ip.title', 'terms.section.ip.body',
    'terms.section.updates.title', 'terms.section.updates.body',
    'terms.section.liability.title', 'terms.section.liability.body',
    'terms.section.termination.title', 'terms.section.termination.body',
    'terms.section.changes.title', 'terms.section.changes.body',
    'terms.section.contact.title', 'terms.section.contact.body', 'terms.section.contact.bodyPending',
  ];

  it('標題與十四個主要章節(範圍/服務內容/健康BMI/使用者責任/資料備份/星願幣/房間配件/可用性/禁止行為/智財/更新/責任限制/終止/變更/聯絡)皆有 zh-TW/zh-CN/en 三語', () => {
    TERMS_KEYS.forEach(expectFullyTranslated);
  });

  it('健康與 BMI 章節明確寫僅供參考、不是醫療診斷、不取代專業意見,且過輕安全模式是產品保護機制不是醫療判斷,不保證特定成果', () => {
    const body = STRINGS['terms.section.health.body'];
    expect(body['zh-TW']).toContain('僅供一般參考');
    expect(body['zh-TW']).toContain('不是醫療診斷');
    expect(body['zh-TW']).toContain('不代表任何醫療判斷');
    expect(body['zh-TW']).toContain('不保證任何特定的減重或健康成果');
    expect(body.en).toMatch(/not a medical diagnosis/i);
    expect(body.en).toMatch(/does not guarantee any specific weight-loss or health outcome/i);
  });

  it('180 天挑戰章節明確寫是產品機制、實際結果因人而異,不保證特定體重/BMI/減重公斤數', () => {
    const body = STRINGS['terms.section.service.body'];
    expect(body['zh-TW']).toContain('180 天是產品的挑戰機制設計');
    expect(body['zh-TW']).toContain('不保證任何使用者能達成特定體重、BMI 或減重公斤數');
    expect(body.en).toMatch(/does not guarantee that any user will reach a specific weight, BMI, or amount of weight lost/i);
  });

  it('星願幣章節明確寫不是現金、不可兌換現金、不具金融商品性質,且目前沒有真實金錢購買星願幣的功能(不寫付費/退款流程)', () => {
    const body = STRINGS['terms.section.virtualCurrency.body'];
    expect(body['zh-TW']).toContain('不代表現金');
    expect(body['zh-TW']).toContain('不可兌換現金');
    expect(body['zh-TW']).toContain('不具有銀行存款、投資、電子支付工具或其他金融商品的性質');
    expect(body['zh-TW']).toContain('目前版本沒有以真實金錢購買星願幣的功能');
    expect(body['zh-TW']).not.toMatch(/退款/);
    expect(body.en).toMatch(/do not represent cash/i);
    expect(body.en).toMatch(/no feature to purchase Dream Tokens with real money/i);
  });

  it('資料與備份責任章節明確寫本機儲存、沒有雲端伺服器、沒有雲端救援機制,不聲稱可以救回本機已清除或遺失的資料', () => {
    const body = STRINGS['terms.section.dataResponsibility.body'];
    expect(body['zh-TW']).toContain('沒有雲端伺服器');
    expect(body['zh-TW']).toContain('沒有任何「雲端救援」機制');
    expect(body.en).toMatch(/no cloud server/i);
    expect(body.en).toMatch(/no .cloud rescue. mechanism/i);
  });

  it('未成年人相關說明沿用既有成人 BMI 一般參考邏輯,建議監護人協助判斷,沒有自行新增 13+/18+ 之類的新法律門檻文字', () => {
    const body = STRINGS['terms.section.userResponsibility.body'];
    expect(body['zh-TW']).toContain('若你是未成年人');
    expect(body['zh-TW']).toContain('監護人協助');
    expect(body['zh-TW']).not.toMatch(/13歲以上|18歲以上是法律要求/);
  });

  it('聯絡方式的「尚無信箱」文案不含 @,不會顯示假 email', () => {
    expect(STRINGS['terms.section.contact.bodyPending']['zh-TW']).not.toContain('@');
    expect(STRINGS['terms.section.contact.bodyPending'].en).not.toContain('@');
  });

  it('條款內容不含 Prototype/示意/測試/TODO/lorem 等開發期文案殘留', () => {
    TERMS_KEYS.forEach((key) => {
      const entry = STRINGS[key];
      expect(entry['zh-TW']).not.toMatch(/[Pp]rototype|示意|測試用|TODO/);
      expect(entry.en).not.toMatch(/[Pp]rototype|TODO|lorem/i);
    });
  });
});
