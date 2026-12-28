using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace SeventhBureau.EditorTools.Foundation
{
    /// <summary>
    /// Editor-only 夜晚環境設定工具（Night Base，第一版）。
    ///
    /// 只修改 RenderSettings（Environment / Ambient Lighting、Skybox 參照）與場景內
    /// 既有 Directional Light 的強度。不建立、不移動任何 GameObject，不動 Camera、
    /// Blockout、UI、Gameplay，也不加入雨、霧、探照燈——這些留給之後獨立的天氣/效果
    /// 工具處理，不在本輪範圍內。這裡只建立最基礎的「夜晚」環境基準，不追求最終美術。
    /// </summary>
    public static class NightEnvironmentSetup
    {
        // 冷色調、偏暗的三段式環境光（Sky / Equator / Ground），取代白天預設天空。
        private static readonly Color AmbientSkyColor = new Color(0.05f, 0.07f, 0.12f);
        private static readonly Color AmbientEquatorColor = new Color(0.03f, 0.04f, 0.07f);
        private static readonly Color AmbientGroundColor = new Color(0.01f, 0.01f, 0.02f);
        private const float AmbientIntensity = 0.6f;

        // Directional Light 降到接近月光的低強度，不追求最終數值。
        private const float DirectionalLightIntensity = 0.2f;

        [MenuItem("Tools/Seventh Bureau/Foundation/Setup Night Environment")]
        public static void SetupNightEnvironment()
        {
            ApplyNightAmbientLighting();
            LowerDirectionalLightIntensity();

            EditorSceneManager.MarkSceneDirty(EditorSceneManager.GetActiveScene());

            Debug.Log("[NightEnvironmentSetup] Night Base 環境已套用（Ambient 偏冷色、移除白天 Skybox、Directional Light 強度降低）。");
        }

        private static void ApplyNightAmbientLighting()
        {
            // 不使用白天預設天空：移除 Skybox 材質參照，改用 Trilight 環境光，
            // 不需要依賴任何天空貼圖就能呈現偏暗、偏冷的夜晚基調。
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Trilight;

            RenderSettings.ambientSkyColor = AmbientSkyColor;
            RenderSettings.ambientEquatorColor = AmbientEquatorColor;
            RenderSettings.ambientGroundColor = AmbientGroundColor;
            RenderSettings.ambientIntensity = AmbientIntensity;
        }

        private static void LowerDirectionalLightIntensity()
        {
            var scene = EditorSceneManager.GetActiveScene();
            var lights = Object.FindObjectsByType<Light>(FindObjectsInactive.Include, FindObjectsSortMode.None);

            foreach (var light in lights)
            {
                if (light.type != LightType.Directional || light.gameObject.scene != scene)
                    continue;

                Undo.RecordObject(light, "Setup Night Environment");
                light.intensity = DirectionalLightIntensity;
                return;
            }

            Debug.LogWarning("[NightEnvironmentSetup] 場景內找不到 Directional Light，已略過強度調整（其他環境設定仍照常套用）。");
        }
    }
}
