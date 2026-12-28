using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace SeventhBureau.EditorTools.Foundation
{
    /// <summary>
    /// Editor-only MainMenu 探照燈設定工具（Bug Sprint 002：修正方向與起點）。
    ///
    /// 只在 MainMenu_Blockout/SpotlightOrigin 底下建立／校正一顆 Spot Light，並用
    /// Legacy Animation 元件 + AnimationClip 讓 SpotlightOrigin 左右緩慢掃描。不動
    /// Camera、Lighting（既有的 Directional Light / Ambient 設定）、Fog、Material、
    /// Sky、Rain、UI、Gameplay，也不改 Blockout Hierarchy 規格。
    ///
    /// 每次執行都會重新校正 SpotlightOrigin 的位置、Spot Light 的朝向、以及掃描動畫
    /// 的中心角（baseY），但不會重複建立 GameObject / Component / AnimationClip 資產
    /// ——已存在的物件與資產會被原地重新配置，而不是被略過或疊加。
    /// </summary>
    public static class MainMenuSpotlightSetup
    {
        private const string BlockoutRootName = "MainMenu_Blockout";
        private const string SpotlightOriginName = "SpotlightOrigin";
        private const string HeroTargetName = "HeroTarget";
        private const string LeftTowerName = "LeftTower";
        private const string SpotLightChildName = "Spot Light";

        private const string AnimationFolder = "Assets/_Project/Animations";
        private const string AnimationClipName = "SpotlightOrigin_Sweep";

        // 冷白光，Spot Angle / Range / Intensity 落在規格給的範圍內，取中間值，
        // 不追求最終數值。
        private static readonly Color SpotColor = new Color(0.85f, 0.92f, 1.0f);
        private const float SpotAngle = 30f;
        private const float SpotRange = 100f;
        private const float SpotIntensity = 8f;

        // SpotlightOrigin 相對於 LeftTower 頂端的偏移：往場景內側（+X，LeftTower 在
        // -X 側）、往前方（+Z，朝建築方向）各偏一點，並在頂端之上再墊高一點，
        // 確保不會停留在地面高度、也不會直接卡在塔的表面上。
        private static readonly Vector3 TowerTopOffset = new Vector3(3f, 1f, 3f);

        // LeftTower 沒有 Renderer 時的安全 fallback 位置（沿用原本大致區域，
        // 但一樣套用往內側／前方偏移，不停留在地面高度）。
        private static readonly Vector3 FallbackPosition = new Vector3(-22f, 21f, 13f);

        // 左右 ±35°、一個循環 8 秒、Linear、無限循環。
        private const float SweepAngle = 35f;
        private const float SweepDuration = 8f;

        [MenuItem("Tools/Seventh Bureau/Foundation/Setup MainMenu Spotlight")]
        public static void SetupMainMenuSpotlight()
        {
            var blockoutGO = GameObject.Find(BlockoutRootName);

            if (blockoutGO == null)
            {
                Debug.LogWarning($"[MainMenuSpotlightSetup] 場景內找不到 {BlockoutRootName}，請先執行 Generate MainMenu Blockout。已停止。");
                return;
            }

            var root = blockoutGO.transform;
            var spotlightOrigin = root.Find(SpotlightOriginName);
            var heroTarget = root.Find(HeroTargetName);

            if (spotlightOrigin == null)
            {
                Debug.LogWarning($"[MainMenuSpotlightSetup] {BlockoutRootName} 底下找不到 {SpotlightOriginName}。已停止。");
                return;
            }

            if (heroTarget == null)
            {
                Debug.LogWarning($"[MainMenuSpotlightSetup] {BlockoutRootName} 底下找不到 {HeroTargetName}，無法計算探照燈朝向。已停止。");
                return;
            }

            var leftTower = root.Find(LeftTowerName);

            // 1) 校正 SpotlightOrigin 位置（塔頂 + 內側／前方偏移，或 fallback）。
            PositionSpotlightOrigin(spotlightOrigin, leftTower);

            // 2) 以 SpotlightOrigin -> HeroTarget 的方向計算水平基準角 baseY，
            //    並把它設成 SpotlightOrigin 自身的靜態朝向（動畫之外的休止朝向）。
            float baseY = ComputeBaseYaw(spotlightOrigin.position, heroTarget.position);
            Undo.RecordObject(spotlightOrigin, "Setup MainMenu Spotlight");
            spotlightOrigin.localRotation = Quaternion.Euler(0f, baseY, 0f);

            // 3) 建立或重新校正 Spot Light 子物件，讓它的 forward 精確指向 HeroTarget。
            bool spotlightCreated = EnsureSpotLight(spotlightOrigin, heroTarget.position, out GameObject spotLightGO);
            AimSpotLightAtHeroTarget(spotLightGO.transform, heroTarget.position);

            // 4) 建立或重新校正掃描動畫，中心角固定用 baseY，不假設 baseY = 0。
            bool animationCreated = EnsureSweepAnimation(spotlightOrigin.gameObject, baseY, out AnimationClip clip);

            EditorSceneManager.MarkSceneDirty(EditorSceneManager.GetActiveScene());

            Debug.Log($"[MainMenuSpotlightSetup] 完成。Spot Light {(spotlightCreated ? "已新建" : "已存在，重新校正")}；" +
                      $"AnimationClip {(animationCreated ? "已新建" : "已存在，重新校正中心角")}（{clip.name}，baseY={baseY:F1}°）。");
        }

        /// <summary>
        /// 把 SpotlightOrigin 放到 LeftTower 頂端（用 Renderer bounds），並往場景內側／
        /// 前方偏移一點，確保不會停在地面高度。找不到 LeftTower 或它沒有 Renderer 時，
        /// 改用安全的固定 fallback 位置。
        /// </summary>
        private static void PositionSpotlightOrigin(Transform spotlightOrigin, Transform leftTower)
        {
            Undo.RecordObject(spotlightOrigin, "Setup MainMenu Spotlight");

            Renderer towerRenderer = leftTower != null ? leftTower.GetComponent<Renderer>() : null;

            if (towerRenderer != null)
            {
                var bounds = towerRenderer.bounds;
                var topCenter = new Vector3(bounds.center.x, bounds.max.y, bounds.center.z);
                spotlightOrigin.position = topCenter + TowerTopOffset;
            }
            else
            {
                Debug.LogWarning("[MainMenuSpotlightSetup] 找不到 LeftTower 或它沒有 Renderer，改用固定 fallback 位置。");
                spotlightOrigin.position = FallbackPosition;
            }
        }

        /// <summary>
        /// 只取水平分量（忽略高度差），算出 SpotlightOrigin 要面向 HeroTarget 需要的
        /// Y 軸角度。方向幾乎垂直（水平分量趨近於零）時，退回 0 度。
        /// </summary>
        private static float ComputeBaseYaw(Vector3 fromPosition, Vector3 targetPosition)
        {
            var flatDir = targetPosition - fromPosition;
            flatDir.y = 0f;

            if (flatDir.sqrMagnitude < 0.0001f)
                return 0f;

            return Quaternion.LookRotation(flatDir.normalized).eulerAngles.y;
        }

        /// <summary>
        /// 回傳 true 代表這次真的新建了 Spot Light；false 代表已存在（仍會在呼叫端
        /// 重新校正它的朝向與參數，不會被完全跳過）。
        /// </summary>
        private static bool EnsureSpotLight(Transform spotlightOrigin, Vector3 heroTargetPosition, out GameObject spotLightGO)
        {
            var existing = spotlightOrigin.Find(SpotLightChildName);
            bool created = existing == null;

            if (existing != null)
            {
                spotLightGO = existing.gameObject;
            }
            else
            {
                spotLightGO = new GameObject(SpotLightChildName, typeof(Light));
                Undo.RegisterCreatedObjectUndo(spotLightGO, "Setup MainMenu Spotlight");
                spotLightGO.transform.SetParent(spotlightOrigin, false);
            }

            Undo.RecordObject(spotLightGO.transform, "Setup MainMenu Spotlight");
            spotLightGO.transform.localPosition = Vector3.zero;

            var light = spotLightGO.GetComponent<Light>();

            if (light == null)
                light = spotLightGO.AddComponent<Light>();

            Undo.RecordObject(light, "Setup MainMenu Spotlight");
            light.type = LightType.Spot;
            light.color = SpotColor;
            light.spotAngle = SpotAngle;
            light.range = SpotRange;
            light.intensity = SpotIntensity;

            return created;
        }

        /// <summary>
        /// 用世界座標 LookRotation 讓 Spot Light 的 forward 精確指向 HeroTarget，
        /// 不管父物件（SpotlightOrigin）目前的朝向是什麼，Transform.rotation 的
        /// setter 會自動換算出對應的 local rotation。
        /// </summary>
        private static void AimSpotLightAtHeroTarget(Transform spotLight, Vector3 heroTargetPosition)
        {
            var dir = heroTargetPosition - spotLight.position;

            if (dir.sqrMagnitude < 0.0001f)
                return;

            spotLight.rotation = Quaternion.LookRotation(dir.normalized);
        }

        /// <summary>
        /// 回傳 true 代表這次真的新建了 AnimationClip 資產；false 代表已存在
        /// （仍會在呼叫端重新寫入曲線，把中心角換成目前的 baseY，不會被跳過）。
        /// </summary>
        private static bool EnsureSweepAnimation(GameObject spotlightOriginGO, float baseY, out AnimationClip clip)
        {
            EnsureAnimationFolder();

            string path = $"{AnimationFolder}/{AnimationClipName}.anim";
            var existingClip = AssetDatabase.LoadAssetAtPath<AnimationClip>(path);
            bool created = existingClip == null;

            clip = existingClip != null ? existingClip : new AnimationClip();
            clip.name = AnimationClipName;
            clip.legacy = true;

            ApplySweepCurve(clip, baseY);

            if (created)
                AssetDatabase.CreateAsset(clip, path);
            else
                EditorUtility.SetDirty(clip);

            var animation = spotlightOriginGO.GetComponent<Animation>();

            if (animation == null)
                animation = spotlightOriginGO.AddComponent<Animation>();

            if (animation.GetClip(clip.name) == null)
                animation.AddClip(clip, clip.name);

            animation.clip = clip;
            animation.wrapMode = WrapMode.Loop;
            animation.playAutomatically = true;

            return created;
        }

        /// <summary>
        /// 把掃描曲線寫成「以 baseY 為中心」的絕對角度：baseY-35 -> baseY+35 -> baseY-35，
        /// 而不是寫死 -35 -> 35 -> -35（那樣會假設 baseY = 0，導致動畫播放時把基礎朝向
        /// 覆蓋回錯誤方向）。全部關鍵影格用 Linear 切線，不緩動、不停頓。
        /// </summary>
        private static void ApplySweepCurve(AnimationClip clip, float baseY)
        {
            float half = SweepDuration / 2f;

            var keys = new[]
            {
                new Keyframe(0f, baseY - SweepAngle),
                new Keyframe(half, baseY + SweepAngle),
                new Keyframe(SweepDuration, baseY - SweepAngle)
            };

            var curve = new AnimationCurve(keys);

            for (int i = 0; i < curve.length; i++)
            {
                AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
            }

            clip.SetCurve(string.Empty, typeof(Transform), "localEulerAnglesRaw.y", curve);

            var settings = AnimationUtility.GetAnimationClipSettings(clip);
            settings.loopTime = true;
            AnimationUtility.SetAnimationClipSettings(clip, settings);
        }

        private static void EnsureAnimationFolder()
        {
            if (AssetDatabase.IsValidFolder(AnimationFolder))
                return;

            AssetDatabase.CreateFolder("Assets/_Project", "Animations");
        }
    }
}
