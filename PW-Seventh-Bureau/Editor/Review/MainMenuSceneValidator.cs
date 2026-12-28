using System.Collections.Generic;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SeventhBureau.EditorTools.Review
{
    /// <summary>
    /// Editor-only Review 工具。只讀取目前開啟的 Scene 並輸出檢查報告，
    /// 不修改 Scene、不修改任何 Transform、不建立任何 GameObject、
    /// 不修改任何 Script，也不會自動修正發現的問題——只負責檢查與回報。
    /// </summary>
    public static class MainMenuSceneValidator
    {
        private const string BlockoutRootName = "MainMenu_Blockout";
        private const string MainBuildingName = "MainBuilding";
        private const float ExpectedFieldOfView = 60f;

        private static readonly string[] BlockoutChildren =
        {
            "Ground", "Road", "Plaza", "HeroTarget", "SpotlightOrigin", "PatrolCar",
            "MainBuilding", "LeftWing", "RightWing", "Gate", "LeftTower", "RightTower", "Fence"
        };

        private static readonly string[] MainBuildingChildren =
        {
            "CenterTower", "LeftCore", "RightCore"
        };

        [MenuItem("Tools/Seventh Bureau/Review/Validate MainMenu Scene")]
        public static void Validate()
        {
            var report = new StringBuilder();
            var issues = new List<string>();

            var scene = EditorSceneManager.GetActiveScene();
            var roots = scene.GetRootGameObjects();

            report.AppendLine("===== MainMenu Scene Validation Report =====");
            report.AppendLine($"Scene: {scene.name} ({scene.path})");
            report.AppendLine();

            report.AppendLine("--- Scene ---");

            var mainCameraGO = FindByTag(roots, "MainCamera");
            CheckExists(report, issues, "Main Camera", mainCameraGO != null);

            var directionalLightGO = FindDirectionalLight(scene);
            CheckExists(report, issues, "Directional Light", directionalLightGO != null);

            var backgroundGO = FindRootByName(roots, "Background");
            CheckExists(report, issues, "Background", backgroundGO != null);

            var blockoutGO = FindRootByName(roots, BlockoutRootName);
            CheckExists(report, issues, BlockoutRootName, blockoutGO != null);

            report.AppendLine();
            report.AppendLine("--- MainMenu_Blockout children ---");

            Transform mainBuildingTransform = null;

            if (blockoutGO != null)
            {
                foreach (var childName in BlockoutChildren)
                {
                    var child = blockoutGO.transform.Find(childName);
                    CheckExists(report, issues, $"{BlockoutRootName}/{childName}", child != null);

                    if (childName == MainBuildingName && child != null)
                        mainBuildingTransform = child;
                }
            }
            else
            {
                issues.Add($"{BlockoutRootName} 不存在，底下所有子物件都無法檢查。");
                report.AppendLine($"(略過：{BlockoutRootName} 不存在)");
            }

            report.AppendLine();
            report.AppendLine("--- MainBuilding children ---");

            if (mainBuildingTransform != null)
            {
                foreach (var childName in MainBuildingChildren)
                {
                    var child = mainBuildingTransform.Find(childName);
                    CheckExists(report, issues, $"{MainBuildingName}/{childName}", child != null);
                }
            }
            else
            {
                issues.Add($"{MainBuildingName} 不存在，底下子物件無法檢查。");
                report.AppendLine($"(略過：{MainBuildingName} 不存在)");
            }

            report.AppendLine();
            report.AppendLine("--- Camera ---");

            if (mainCameraGO != null)
            {
                var camera = mainCameraGO.GetComponent<Camera>();

                if (camera == null)
                {
                    issues.Add("Main Camera 物件上沒有 Camera 元件。");
                    report.AppendLine("[FAIL] Camera component missing on Main Camera");
                }
                else
                {
                    bool isPerspective = !camera.orthographic;
                    CheckCondition(report, issues, "Projection = Perspective", isPerspective,
                        $"目前是 {(camera.orthographic ? "Orthographic" : "Perspective")}");

                    bool fovOk = Mathf.Approximately(camera.fieldOfView, ExpectedFieldOfView);
                    CheckCondition(report, issues, $"Field Of View = {ExpectedFieldOfView}", fovOk,
                        $"目前是 {camera.fieldOfView}");

                    bool tagOk = mainCameraGO.CompareTag("MainCamera");
                    CheckCondition(report, issues, "Tag = MainCamera", tagOk,
                        $"目前是 {mainCameraGO.tag}");
                }
            }
            else
            {
                issues.Add("找不到 Main Camera，無法檢查 Projection / Field Of View / Tag。");
                report.AppendLine("(略過：找不到 Main Camera)");
            }

            report.AppendLine();
            report.AppendLine("=============================================");

            bool passed = issues.Count == 0;
            report.AppendLine(passed ? "RESULT: PASS" : $"RESULT: FAILED ({issues.Count} issue(s))");

            if (!passed)
            {
                report.AppendLine();
                report.AppendLine("Issues:");

                foreach (var issue in issues)
                    report.AppendLine($"- {issue}");
            }

            if (passed)
                Debug.Log(report.ToString());
            else
                Debug.LogWarning(report.ToString());

            EditorUtility.DisplayDialog(
                "MainMenu Scene Validation",
                passed ? "PASS — 完整結果請看 Console。" : $"FAILED（{issues.Count} 項問題）— 完整結果請看 Console。",
                "OK");
        }

        private static GameObject FindByTag(GameObject[] roots, string tag)
        {
            foreach (var root in roots)
            {
                var found = FindInHierarchyByTag(root.transform, tag);

                if (found != null)
                    return found;
            }

            return null;
        }

        private static GameObject FindInHierarchyByTag(Transform current, string tag)
        {
            if (current.CompareTag(tag))
                return current.gameObject;

            foreach (Transform child in current)
            {
                var found = FindInHierarchyByTag(child, tag);

                if (found != null)
                    return found;
            }

            return null;
        }

        /// <summary>
        /// Bug 2 修正：改用 Object.FindObjectsByType&lt;Light&gt;() 掃描目前開啟的 Scene，
        /// 只要有任何 GameObject 的 Light.type == LightType.Directional 就算通過，
        /// 不依賴物件名稱、不限定「Directional Light」這個特定名字，也不限定階層深度
        /// （含未啟用的 GameObject 也會被掃到）。
        /// </summary>
        private static GameObject FindDirectionalLight(Scene scene)
        {
            var lights = Object.FindObjectsByType<Light>(FindObjectsInactive.Include, FindObjectsSortMode.None);

            foreach (var light in lights)
            {
                if (light.type == LightType.Directional && light.gameObject.scene == scene)
                    return light.gameObject;
            }

            return null;
        }

        private static GameObject FindRootByName(GameObject[] roots, string name)
        {
            foreach (var root in roots)
            {
                if (root.name == name)
                    return root;
            }

            return null;
        }

        private static void CheckExists(StringBuilder report, List<string> issues, string label, bool exists)
        {
            report.AppendLine(exists ? $"[PASS] {label}" : $"[FAIL] {label} — 找不到");

            if (!exists)
                issues.Add($"{label} 不存在。");
        }

        private static void CheckCondition(StringBuilder report, List<string> issues, string label, bool ok, string detail)
        {
            report.AppendLine(ok ? $"[PASS] {label}" : $"[FAIL] {label} — {detail}");

            if (!ok)
                issues.Add($"{label} 不符合（{detail}）。");
        }
    }
}
