import { useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { RoomCanvas } from '../../components/room';
import { AssetCard } from '../../components/cards';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { BottomSheet, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import { usePrototypeStore, isPrototypeToolsEnabled } from '../../stores/prototypeStore';
import {
  findAsset, isFloorBackgroundCandidate, resolveScaleConfig, resolveRotationConfig,
} from '../../data/roomAssets';
import {
  applyScaleDelta, applyRotationDelta, resetInstanceScale, resetInstanceRotation,
  canIncreaseScale, canDecreaseScale, canRotateLeft, canRotateRight,
  correctPositionForBounds, sanitizeScale, sanitizeRotation,
} from '../../utils/roomTransform';
import type { RoomAssetInstance } from '../../types';

const NUDGE_STEP = 2;
const TOAST_MS = 2200;

function formatAngle(deg: number): string {
  return deg > 0 ? `+${deg}` : `${deg}`;
}

export default function RoomEditPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const storedLayout = useRoomStore((s) => s.roomLayout);
  const inventory = useRoomStore((s) => s.inventory);
  // 地板背景(如 wood_floor)不屬於這個編輯頁的草稿/儲存流程——它透過商店/資產庫的專用槽位即時套用,
  // 這裡只需要即時讀取目前值傳給 RoomCanvas 顯示,不需要、也不應該放進 draft/save/discard 的邊界內
  const floorBackgroundId = useRoomStore((s) => s.floorBackgroundId);
  // 黑貓配件(如 cat_scarf)同理:透過資產庫/小黑頁的專用穿戴動作即時套用,不屬於這個編輯頁的
  // draft/save/discard 範圍,這裡只需要即時讀取目前值傳給 RoomCanvas 顯示
  const catAccessoryId = useRoomStore((s) => s.catAccessoryId);
  const updateLayout = useRoomStore((s) => s.updateLayout);
  const markRoomArranged = useRoomStore((s) => s.markRoomArranged);
  // store 裡的旗標可能因舊資料或非預期路徑殘留為 true;正式 production build 一律視為 false,
  // 只有開發模式才讀取真實值並套用效果,確保這個測試專用旗標不會影響正式房間畫面
  const pendingSeedRaw = usePrototypeStore((s) => s.pendingRoomEditSeed);
  const setPendingRoomEditSeed = usePrototypeStore((s) => s.setPendingRoomEditSeed);
  const pendingSeed = isPrototypeToolsEnabled() && pendingSeedRaw;

  // Prototype 測試工具「有未保存房間變更」情境:掛載當下就套用一個小改動讓 dirty 立刻成立
  const [draft, setDraft] = useState<RoomAssetInstance[]>(() => (
    pendingSeed && storedLayout.length > 0
      ? storedLayout.map((it, i) => (i === 0 ? { ...it, x: Math.min(100, it.x + 3) } : it))
      : storedLayout
  ));

  useEffect(() => {
    if (pendingSeed) setPendingRoomEditSeed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(statusTimerRef.current), []);
  const showStatus = (message: string) => {
    setStatusMessage(message);
    clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => setStatusMessage(null), TOAST_MS);
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(storedLayout);
  const selected = draft.find((d) => d.instanceId === selectedId) ?? null;
  const selectedDef = selected ? findAsset(selected.assetId) : undefined;
  const selectedAllowFlip = selectedDef?.allowFlip ?? true;
  const scaleCfg = resolveScaleConfig(selectedDef);
  const rotationCfg = resolveRotationConfig(selectedDef);
  const currentScale = selected ? sanitizeScale(selected.scale) : 1;
  const currentRotation = selected ? sanitizeRotation(selected.rotationDeg) : 0;

  // 攔截「頁內返回」「底部導覽切換」「瀏覽器上一頁」三種離開路徑 —— 此段邏輯已通過人工測試,不修改
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (blocker.state === 'blocked') setShowLeaveConfirm(true);
  }, [blocker.state]);

  // 瀏覽器重新整理／關閉分頁時的最後一道防線
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const nudge = (dx: number, dy: number) => {
    if (!selected) return;
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId
      ? { ...it, x: Math.min(100, Math.max(0, it.x + dx)), y: Math.min(100, Math.max(0, it.y + dy)) }
      : it)));
  };

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') nudge(-NUDGE_STEP, 0);
      else if (e.key === 'ArrowRight') nudge(NUDGE_STEP, 0);
      else if (e.key === 'ArrowUp') nudge(0, -NUDGE_STEP);
      else if (e.key === 'ArrowDown') nudge(0, NUDGE_STEP);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const flip = () => {
    if (!selected) return;
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? { ...it, flipX: !it.flipX } : it)));
  };

  // 縮放／旋轉一律:算出新的物件狀態 → 邊界校正(只動 x/y,不動 scale/rotationDeg)→ 寫回 draft → 顯示簡短狀態提示。
  // 這些調整跟既有的 nudge/flip 一樣只改本地 draft,靠既有的 dirty/離開保護機制處理保存與取消,不需另外接店家邏輯。
  const adjustScale = (delta: number) => {
    if (!selected) return;
    const updated = correctPositionForBounds(applyScaleDelta(selected, scaleCfg, delta));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? updated : it)));
    showStatus(t('room.edit.scaleAdjustedToast', { value: updated.scale.toFixed(2) }));
  };
  const doResetScale = () => {
    if (!selected) return;
    const updated = correctPositionForBounds(resetInstanceScale(selected));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? updated : it)));
    showStatus(t('room.edit.scaleAdjustedToast', { value: updated.scale.toFixed(2) }));
  };
  const adjustRotation = (delta: number) => {
    if (!selected) return;
    const updated = correctPositionForBounds(applyRotationDelta(selected, rotationCfg, delta));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? updated : it)));
    showStatus(t('room.edit.rotationAdjustedToast', { value: formatAngle(sanitizeRotation(updated.rotationDeg)) }));
  };
  const doResetRotation = () => {
    if (!selected) return;
    const updated = correctPositionForBounds(resetInstanceRotation(selected));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? updated : it)));
    showStatus(t('room.edit.rotationAdjustedToast', { value: formatAngle(0) }));
  };

  const bringForward = () => {
    if (!selected) return;
    const maxLayer = Math.max(0, ...draft.map((d) => d.layer));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? { ...it, layer: maxLayer + 1 } : it)));
  };
  const sendBackward = () => {
    if (!selected) return;
    const minLayer = Math.min(0, ...draft.map((d) => d.layer));
    setDraft((items) => items.map((it) => (it.instanceId === selected.instanceId ? { ...it, layer: minLayer - 1 } : it)));
  };
  const removeSelected = () => {
    if (!selected) return;
    setDraft((items) => items.filter((it) => it.instanceId !== selected.instanceId));
    setSelectedId(null);
  };
  const addFromInventory = (assetId: string) => {
    if (draft.some((it) => it.assetId === assetId)) return; // 同一資產不可在房間內產生多個副本
    const def = findAsset(assetId);
    const instanceId = `${assetId}_${Date.now()}`;
    // 優先使用 AssetDefinition 的 defaultPosition;沒有設定時沿用既有依區域決定的預設座標,舊資產行為不變
    const pos = def?.defaultPosition ?? { x: 50, y: def?.defaultZone === 'wall' ? 20 : 70 };
    // scale 是使用者調整值(預設 1=無額外調整),資產本身的校正比例交由 defaultScale 在顯示時自動套用
    setDraft((items) => [...items, {
      instanceId, assetId, x: pos.x, y: pos.y, scale: 1, flipX: false, rotationDeg: 0, layer: items.length, placed: true,
    }]);
  };

  const save = () => {
    // 保存前做最後一次邊界校正,只調整 x/y,不改動使用者設定的 scale/rotationDeg
    updateLayout(draft.map((it) => correctPositionForBounds(it)));
    markRoomArranged();
    setShowLeaveConfirm(false);
    if (blocker.state === 'blocked') blocker.proceed();
    else navigate('/room');
  };
  const discard = () => {
    setDraft(storedLayout);
    setShowLeaveConfirm(false);
    if (blocker.state === 'blocked') blocker.proceed();
    else navigate('/room');
  };
  const keepEditing = () => {
    setShowLeaveConfirm(false);
    if (blocker.state === 'blocked') blocker.reset();
  };
  const handleBack = () => navigate('/room');

  return (
    <AppScaffold>
      <TopAppBar title={t('room.edit.title')} onBack={handleBack} />
      <div className="stack">
        <RoomCanvas
          layout={draft}
          floorBackgroundId={floorBackgroundId}
          equippedCatAccessoryId={catAccessoryId}
          selectedId={selectedId}
          onSelect={setSelectedId}
          editable
        />

        {!selected ? (
          <div className="text-sm text-muted">{t('room.edit.noSelectionHint')}</div>
        ) : (
          <div className="card stack room-edit-toolbar">
            {/* A. 位置 */}
            <div className="text-xs text-muted">{t('room.edit.move')}</div>
            <div className="room-edit-dpad">
              <span />
              <button type="button" className="icon-btn room-edit-dpad__btn" aria-label={t('room.edit.nudgeUp')} onClick={() => nudge(0, -NUDGE_STEP)}>▲</button>
              <span />
              <button type="button" className="icon-btn room-edit-dpad__btn" aria-label={t('room.edit.nudgeLeft')} onClick={() => nudge(-NUDGE_STEP, 0)}>◀</button>
              <span />
              <button type="button" className="icon-btn room-edit-dpad__btn" aria-label={t('room.edit.nudgeRight')} onClick={() => nudge(NUDGE_STEP, 0)}>▶</button>
              <span />
              <button type="button" className="icon-btn room-edit-dpad__btn" aria-label={t('room.edit.nudgeDown')} onClick={() => nudge(0, NUDGE_STEP)}>▼</button>
              <span />
            </div>

            {/* B. 大小 */}
            <div className="row-between">
              <div className="text-xs text-muted">{t('room.edit.sizeGroup')}</div>
              {scaleCfg.allowScale && <div className="text-xs" role="status">{t('room.edit.currentScale', { value: currentScale.toFixed(2) })}</div>}
            </div>
            {scaleCfg.allowScale ? (
              <div className="row wrap room-edit-toolbar__row">
                <SecondaryButton
                  style={{ width: 'auto' }}
                  onClick={() => adjustScale(-scaleCfg.scaleStep)}
                  disabled={!canDecreaseScale(selected, scaleCfg)}
                  aria-label={!canDecreaseScale(selected, scaleCfg) ? t('room.edit.scaleAtMin') : t('room.edit.scaleDown')}
                >
                  － {t('room.edit.scaleDown')}
                </SecondaryButton>
                <SecondaryButton
                  style={{ width: 'auto' }}
                  onClick={() => adjustScale(scaleCfg.scaleStep)}
                  disabled={!canIncreaseScale(selected, scaleCfg)}
                  aria-label={!canIncreaseScale(selected, scaleCfg) ? t('room.edit.scaleAtMax') : t('room.edit.scaleUp')}
                >
                  ＋ {t('room.edit.scaleUp')}
                </SecondaryButton>
                <SecondaryButton style={{ width: 'auto' }} onClick={doResetScale} disabled={currentScale === 1}>
                  ↺ {t('room.edit.resetScale')}
                </SecondaryButton>
              </div>
            ) : (
              <div className="text-xs text-muted">{t('room.edit.scaleNotSupported')}</div>
            )}

            {/* C. 角度 */}
            <div className="row-between">
              <div className="text-xs text-muted">{t('room.edit.angleGroup')}</div>
              {rotationCfg.allowRotate && <div className="text-xs" role="status">{t('room.edit.currentAngle', { value: formatAngle(currentRotation) })}</div>}
            </div>
            {rotationCfg.allowRotate ? (
              <div className="row wrap room-edit-toolbar__row">
                <SecondaryButton
                  style={{ width: 'auto' }}
                  onClick={() => adjustRotation(-rotationCfg.rotationStep)}
                  disabled={!canRotateLeft(selected, rotationCfg)}
                  aria-label={!canRotateLeft(selected, rotationCfg) ? t('room.edit.rotationAtMin') : t('room.edit.rotateLeft')}
                >
                  ↶ {t('room.edit.rotateLeft')}
                </SecondaryButton>
                <SecondaryButton
                  style={{ width: 'auto' }}
                  onClick={() => adjustRotation(rotationCfg.rotationStep)}
                  disabled={!canRotateRight(selected, rotationCfg)}
                  aria-label={!canRotateRight(selected, rotationCfg) ? t('room.edit.rotationAtMax') : t('room.edit.rotateRight')}
                >
                  ↷ {t('room.edit.rotateRight')}
                </SecondaryButton>
                <SecondaryButton style={{ width: 'auto' }} onClick={doResetRotation} disabled={currentRotation === 0}>
                  ↺ {t('room.edit.resetRotation')}
                </SecondaryButton>
              </div>
            ) : (
              <div className="text-xs text-muted">{t('room.edit.rotateNotSupported')}</div>
            )}

            {/* D. 其他 */}
            <div className="text-xs text-muted">{t('room.edit.otherGroup')}</div>
            <div className="row wrap room-edit-toolbar__row">
              {selectedAllowFlip && (
                <SecondaryButton style={{ width: 'auto' }} onClick={flip}>↔ {t('room.edit.flip')}</SecondaryButton>
              )}
              <SecondaryButton style={{ width: 'auto' }} onClick={bringForward}>⬆ {t('room.edit.bringForward')}</SecondaryButton>
              <SecondaryButton style={{ width: 'auto' }} onClick={sendBackward}>⬇ {t('room.edit.sendBackward')}</SecondaryButton>
              <SecondaryButton style={{ width: 'auto' }} onClick={removeSelected}>✕ {t('room.edit.remove')}</SecondaryButton>
            </div>
          </div>
        )}

        <div className="section-title">{t('room.edit.selectAsset')}</div>
        <div className="row wrap">
          {/* 黑貓配件(catAccessory,如 cat_scarf)尚未有房間內展示位置,不列入一般家具擺放清單,
              避免被誤當成可自由拖放的地面家具(見 data/roomAssets.ts 的 isFreelyPlaceableCategory)。
              地板背景資產(如 wood_floor)也排除在外——套用/切換要走商店/資產庫的專用槽位動作
              (setFloorBackground),不能透過這裡的 addFromInventory 變成一般 draggable instance。 */}
          {inventory.filter((assetId) => {
            const def = findAsset(assetId);
            return def?.roomCategory !== 'catAccessory' && !isFloorBackgroundCandidate(def);
          }).map((assetId) => {
            const def = findAsset(assetId);
            const alreadyPlaced = draft.some((it) => it.assetId === assetId);
            return (
              <button
                key={assetId}
                type="button"
                style={{ all: 'unset', cursor: alreadyPlaced ? 'default' : 'pointer', opacity: alreadyPlaced ? 0.5 : 1 }}
                disabled={alreadyPlaced}
                onClick={() => addFromInventory(assetId)}
              >
                <AssetCard assetId={assetId} name={def ? t(def.nameKey) : assetId} />
              </button>
            );
          })}
        </div>

        <PrimaryButton onClick={save}>{t('common.save')}</PrimaryButton>
      </div>

      <SavedToast message={statusMessage} />

      <BottomSheet open={showLeaveConfirm} onClose={keepEditing} title={t('room.edit.unsavedTitle')}>
        <div className="stack">
          <PrimaryButton onClick={save}>{t('common.save')}</PrimaryButton>
          <SecondaryButton onClick={discard}>{t('room.edit.leaveDiscard')}</SecondaryButton>
          <SecondaryButton onClick={keepEditing}>{t('room.edit.leaveContinue')}</SecondaryButton>
        </div>
      </BottomSheet>
    </AppScaffold>
  );
}
