using UnityEditor;
using UnityEngine;

namespace SeventhBureau.EditorTools
{
    /// <summary>
    /// Editor-only 一鍵設定 MainMenu Hero Camera 工具。
    /// 只修改場景裡既有 Main Camera 的 Transform／Camera 屬性，
    /// 不建立 Material、UI、Animation、Timeline、Cinemachine、Gameplay Script，
    /// 也不修改任何其他既有 Script。
    ///
    /// Position / Rotation / FOV 只是適合搭配 MainMenuBlockoutGenerator
    /// 產生的 Blockout 尺寸的預設值，用來快速看到一個合理視角，
    /// 不是最終構圖，之後美術/企劃可以再手動調整。
    /// </summary>
    public static class HeroCameraGenerator
    {
        private const string MainBuildingName = "MainBuilding";

        private static readonly Vector3 DefaultPosition = new Vector3(0f, 8f, -10f);
        private static readonly Quaternion DefaultRotation = Quaternion.identity;
        private const float DefaultFieldOfView = 60f;

        [MenuItem("Tools/Seventh Bureau/Set Hero Camera")]
        public static void SetHeroCamera()
        {
            var cameraGO = GameObject.FindWithTag("MainCamera");

            if (cameraGO == null)
            {
                EditorUtility.DisplayDialog(
                    "Set Hero Camera",
                    "找不到 Main Camera（場景內沒有任何 GameObject 標記為 MainCamera），已停止執行。",
                    "OK");
                return;
            }

            var camera = cameraGO.GetComponent<Camera>();

            if (camera == null)
            {
                EditorUtility.DisplayDialog(
                    "Set Hero Camera",
                    "找到標記 MainCamera 的物件，但它身上沒有 Camera 元件，已停止執行。",
                    "OK");
                return;
            }

            Undo.RecordObject(cameraGO.transform, "Set Hero Camera Transform");
            Undo.RecordObject(camera, "Set Hero Camera Properties");

            cameraGO.transform.position = DefaultPosition;
            cameraGO.transform.rotation = DefaultRotation;
            camera.orthographic = false;
            camera.fieldOfView = DefaultFieldOfView;

            var mainBuildingGO = GameObject.Find(MainBuildingName);

            if (mainBuildingGO != null)
            {
                cameraGO.transform.LookAt(mainBuildingGO.transform.position);
            }
            // 找不到 MainBuilding 時保持目前 Forward（即上面剛設定的 DefaultRotation），不報錯。

            FrameMainBuildingInSceneView(mainBuildingGO);
        }

        private static void FrameMainBuildingInSceneView(GameObject mainBuildingGO)
        {
            if (mainBuildingGO == null)
                return;

            var sceneView = SceneView.lastActiveSceneView;

            if (sceneView == null)
                return;

            var renderer = mainBuildingGO.GetComponent<Renderer>();
            var bounds = renderer != null
                ? renderer.bounds
                : new Bounds(mainBuildingGO.transform.position, Vector3.one);

            sceneView.Frame(bounds, false);
        }
    }
}
