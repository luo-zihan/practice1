using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace SeventhBureau.EditorTools.Foundation
{
    /// <summary>
    /// Editor-only MainMenu 霧效設定工具（第一版 / Foundation）。
    ///
    /// 只修改 RenderSettings 的 Fog 相關欄位，不動 Camera、Lighting、Material、Sky、
    /// Rain、Spotlight、UI、Gameplay。
    ///
    /// 「若專案使用 URP Volume Fog 優先使用，若沒有則使用 Unity Fog」這條規則的實作
    /// 方式：本工具只用 UnityEngine.Rendering.Volume（Core SRP 型別，任何 Render
    /// Pipeline 都保證存在）去檢查場景內是否有 Global Volume，純粹用來記錄／回報。
    /// 沒有直接參照任何 URP 專屬的 Fog VolumeComponent 型別，因為這個環境沒有 Unity
    /// Editor 可以實際編譯驗證，貿然參照一個不確定存不存在於目前 URP 版本的型別，
    /// 一旦型別不存在會讓整個專案編譯失敗，風險比照著規格書的 fallback 條款直接用
    /// Unity Fog 高很多。這裡選擇保證能編譯、保證能動的路徑：RenderSettings.fog。
    /// 如果之後確認專案的 URP 版本有可用的 Fog Volume Override，需要另外一輪把這裡
    /// 換成 Volume 版本。
    /// </summary>
    public static class MainMenuFogSetup
    {
        // 冷色調、偏暗的薄霧色，不是白霧。
        private static readonly Color FogColor = new Color(0.10f, 0.13f, 0.19f);

        // Linear Fog：50 單位內完全不受霧影響（前景地面／廣場／巡邏車清晰），
        // MainBuilding（距離攝影機約 55 單位）落在起點附近，接近完全清晰；
        // 約 130 單位外的遠景大約剩 70% 能見度；300 單位才會到達霧色上限，
        // 整體維持稀薄，不會變成濃霧。
        private const float FogStartDistance = 50f;
        private const float FogEndDistance = 300f;

        [MenuItem("Tools/Seventh Bureau/Foundation/Setup MainMenu Fog")]
        public static void SetupMainMenuFog()
        {
            bool hasGlobalVolume = HasGlobalVolumeInScene();

            ApplyUnityFog();

            EditorSceneManager.MarkSceneDirty(EditorSceneManager.GetActiveScene());

            if (hasGlobalVolume)
            {
                Debug.LogWarning("[MainMenuFogSetup] 場景內偵測到 Global Volume，但本工具目前只用 RenderSettings.fog（Unity Fog）套用霧效，" +
                                  "沒有直接改 Volume Profile 裡的 Fog Override（避免在沒有 Unity 可編譯驗證的情況下猜測 API）。" +
                                  "如果專案確定要走 URP Volume Fog，需要另外一輪處理。");
            }
            else
            {
                Debug.Log("[MainMenuFogSetup] 場景內沒有 Global Volume，已使用 Unity Fog（RenderSettings.fog）套用霧效。");
            }
        }

        private static bool HasGlobalVolumeInScene()
        {
            var scene = EditorSceneManager.GetActiveScene();
            var volumes = Object.FindObjectsByType<Volume>(FindObjectsInactive.Include, FindObjectsSortMode.None);

            foreach (var volume in volumes)
            {
                if (volume.isGlobal && volume.gameObject.scene == scene)
                    return true;
            }

            return false;
        }

        private static void ApplyUnityFog()
        {
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = FogColor;
            RenderSettings.fogStartDistance = FogStartDistance;
            RenderSettings.fogEndDistance = FogEndDistance;
        }
    }
}
