using System.IO;
using SeventhBureau.Demo;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace SeventhBureau.EditorTools
{
    /// <summary>
    /// Editor-only 建場工具。放在 Editor 資料夾、使用 UnityEditor 命名空間，
    /// 不會被打進正式 Build。用 Unity 官方 EditorSceneManager API 建立場景，
    /// 不手刻任何 .unity / .prefab / .asset YAML。
    /// 不修改 Narrative Framework（DialogueRunner / DialogueView / DialogueDemoBootstrap）任何邏輯，
    /// 只負責把既有的 DialogueDemoBootstrap 掛到一個新建立的空 GameObject 上、確保場景有 Main Camera，並存檔。
    /// </summary>
    public static class DialogueDemoSceneCreator
    {
        private const string ScenePath = "Assets/_Project/Scenes/Boot/DialogueDemo.unity";

        [MenuItem("Pathweaver/Setup/Create Dialogue Demo Scene")]
        public static void CreateDialogueDemoScene()
        {
            if (File.Exists(ScenePath))
            {
                bool overwrite = EditorUtility.DisplayDialog(
                    "Dialogue Demo Scene 已存在",
                    $"{ScenePath} 已經存在，是否要覆寫？",
                    "覆寫",
                    "取消");

                if (!overwrite)
                    return;
            }

            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            EnsureMainCamera();

            var demoObject = new GameObject("DialogueDemo");
            demoObject.AddComponent<DialogueDemoBootstrap>();

            var directory = Path.GetDirectoryName(ScenePath);
            if (!string.IsNullOrEmpty(directory) && !Directory.Exists(directory))
                Directory.CreateDirectory(directory);

            bool saved = EditorSceneManager.SaveScene(scene, ScenePath);

            if (saved)
                Debug.Log($"[DialogueDemoSceneCreator] Dialogue Demo Scene 已建立於 {ScenePath}");
            else
                Debug.LogError("[DialogueDemoSceneCreator] 場景儲存失敗。");
        }

        /// <summary>
        /// 場景內沒有 MainCamera 標籤的相機時才建立，避免重複建立。
        /// </summary>
        private static void EnsureMainCamera()
        {
            if (GameObject.FindWithTag("MainCamera") != null)
                return;

            var cameraObject = new GameObject("Main Camera");
            cameraObject.tag = "MainCamera";
            cameraObject.transform.position = new Vector3(0f, 0f, -10f);

            var camera = cameraObject.AddComponent<Camera>();
            camera.orthographic = true;
            camera.clearFlags = CameraClearFlags.SolidColor;
        }
    }
}
