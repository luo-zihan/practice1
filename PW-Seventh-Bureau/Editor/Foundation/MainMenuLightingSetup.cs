using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace SeventhBureau.EditorTools.Foundation
{
    /// <summary>
    /// Editor-only MainMenu 主光照設定工具。
    ///
    /// 只調整場景內既有 Directional Light 的 Rotation / Intensity / Color，
    /// 以及 RenderSettings 的 Ambient Intensity / Ambient Color（Sky / Equator / Ground
    /// 三段既有色彩的數值，不是新建光源、不是改 Skybox 或 Ambient Mode——那屬於
    /// NightEnvironmentSetup.cs 已經設定過的「Sky」範疇，本輪明確禁止再動）。
    ///
    /// 目標只有一個：讓 MainBuilding（CenterTower / LeftWing / RightWing）在維持夜晚
    /// 氛圍的前提下，靠光影層次可以被辨識出來，地面不要死黑，也不要亮到像白天。
    /// 不加入任何特效、不動 Camera、Blockout、Fog、Rain、Spotlight、UI。
    /// </summary>
    public static class MainMenuLightingSetup
    {
        // 側前方、偏高角度的主光方向，讓 CenterTower 與左右翼之間產生明暗落差，
        // 而不是正對建築打平光。
        private static readonly Vector3 DirectionalLightEulerAngles = new Vector3(40f, -35f, 0f);

        // 月光感的中等強度：比 NightEnvironmentSetup 的 0.2 更亮一些，
        // 足以在主樓量體上打出可辨識的明暗，但不到白天的亮度。
        private const float DirectionalLightIntensity = 0.55f;

        // 偏冷的月光色，不轉暖色。
        private static readonly Color DirectionalLightColor = new Color(0.72f, 0.80f, 0.97f);

        // Ambient 三段色比 NightEnvironmentSetup 略微提亮，尤其是 Ground，
        // 確保地面不會全黑；同時維持深色、偏冷的夜晚基調。
        private static readonly Color AmbientSkyColor = new Color(0.08f, 0.11f, 0.18f);
        private static readonly Color AmbientEquatorColor = new Color(0.05f, 0.07f, 0.11f);
        private static readonly Color AmbientGroundColor = new Color(0.04f, 0.045f, 0.06f);
        private const float AmbientIntensity = 0.7f;

        [MenuItem("Tools/Seventh Bureau/Foundation/Setup MainMenu Lighting")]
        public static void SetupMainMenuLighting()
        {
            bool foundLight = AdjustDirectionalLight();
            AdjustAmbientLighting();

            EditorSceneManager.MarkSceneDirty(EditorSceneManager.GetActiveScene());

            if (foundLight)
            {
                Debug.Log("[MainMenuLightingSetup] MainMenu 主光照已套用（Directional Light Rotation/Intensity/Color + Ambient Intensity/Color）。");
            }
            else
            {
                Debug.LogWarning("[MainMenuLightingSetup] 場景內找不到 Directional Light，Directional Light 部分已略過，Ambient 設定仍照常套用。");
            }
        }

        private static bool AdjustDirectionalLight()
        {
            var scene = EditorSceneManager.GetActiveScene();
            var lights = Object.FindObjectsByType<Light>(FindObjectsInactive.Include, FindObjectsSortMode.None);

            foreach (var light in lights)
            {
                if (light.type != LightType.Directional || light.gameObject.scene != scene)
                    continue;

                Undo.RecordObject(light.transform, "Setup MainMenu Lighting");
                Undo.RecordObject(light, "Setup MainMenu Lighting");

                light.transform.rotation = Quaternion.Euler(DirectionalLightEulerAngles);
                light.intensity = DirectionalLightIntensity;
                light.color = DirectionalLightColor;

                return true;
            }

            return false;
        }

        private static void AdjustAmbientLighting()
        {
            RenderSettings.ambientSkyColor = AmbientSkyColor;
            RenderSettings.ambientEquatorColor = AmbientEquatorColor;
            RenderSettings.ambientGroundColor = AmbientGroundColor;
            RenderSettings.ambientIntensity = AmbientIntensity;
        }
    }
}
