using UnityEditor;
using UnityEngine;

namespace SeventhBureau.EditorTools
{
    /// <summary>
    /// Editor-only 一鍵產生 MainMenu Exterior Blockout 工具（v2）。
    /// 只使用 Unity Primitive（Cube / Plane / Empty）+ Transform 擺放，
    /// 不建立 Material 資產、不指定貼圖、不上色、不建立 UI / Canvas / Prefab / Animation / Lighting，
    /// 不修改任何既有 Script 或 Gameplay 邏輯。
    ///
    /// 注意：GameObject.CreatePrimitive 會自動掛上 MeshRenderer 並參照 Unity
    /// 內建的 Default-Material（這是引擎內建資源，不是專案裡新建的 .mat 資產），
    /// 這是 Unity Primitive 的預設行為，本工具沒有另外建立或指定任何 Material。
    ///
    /// v2 變更：Hierarchy 改為固定結構，Transform 數值直接寫死在 Generator 內，
    /// 不再依賴「參考 Concept Art 自行判斷」，之後 Review 需要調整時直接改這支腳本的數值。
    /// MainBuilding 從單一 Cube 改成容器 Empty，底下掛 CenterTower / LeftCore / RightCore
    /// 三個 Cube，對應概念圖裡主樓由多個量體堆疊而成的觀察。
    ///
    /// 提醒：HeroCameraGenerator.cs 目前仍是用 GameObject.Find("MainBuilding") 取
    /// Renderer.bounds 來 LookAt／Frame，MainBuilding 變成 Empty 之後該物件不再有
    /// Renderer，HeroCameraGenerator 會自動退回用 MainBuilding 的座標點（不會報錯，
    /// 只是取不到量體大小）。本輪沒有被要求修改 HeroCameraGenerator.cs，這裡先如實
    /// 記錄，之後如果要讓它改 LookAt HeroTarget，需要另外一輪處理該檔案。
    /// </summary>
    public static class MainMenuBlockoutGenerator
    {
        private const string RootName = "MainMenu_Blockout";

        [MenuItem("Tools/Seventh Bureau/Generate MainMenu Blockout")]
        public static void GenerateBlockout()
        {
            var existing = GameObject.Find(RootName);

            if (existing != null)
            {
                bool replace = EditorUtility.DisplayDialog(
                    "MainMenu_Blockout 已存在",
                    "場景裡已經有 MainMenu_Blockout，要 Replace Existing 嗎？",
                    "Yes",
                    "No");

                if (!replace)
                    return;

                Undo.DestroyObjectImmediate(existing);
            }

            BuildBlockout();
        }

        private static void BuildBlockout()
        {
            var root = new GameObject(RootName);
            Undo.RegisterCreatedObjectUndo(root, "Generate MainMenu Blockout");

            CreatePlane("Ground", root.transform, new Vector3(0f, 0f, 20f), new Vector3(6f, 1f, 10f));
            CreatePlane("Road", root.transform, new Vector3(0f, 0.05f, 15f), new Vector3(1f, 1f, 8f));
            CreatePlane("Plaza", root.transform, new Vector3(0f, 0.06f, 32f), new Vector3(3f, 1f, 3f));

            CreateEmpty("HeroTarget", root.transform, new Vector3(0f, 15f, 40f));
            CreateEmpty("SpotlightOrigin", root.transform, new Vector3(-25f, 20f, 10f));

            CreateCube("PatrolCar", root.transform, new Vector3(6f, 0.75f, 25f), new Vector3(2f, 1.5f, 4.5f));

            var mainBuilding = CreateEmpty("MainBuilding", root.transform, new Vector3(0f, 0f, 45f));
            CreateCube("CenterTower", mainBuilding.transform, new Vector3(0f, 20f, 0f), new Vector3(10f, 40f, 8f));
            CreateCube("LeftCore", mainBuilding.transform, new Vector3(-9f, 15f, 0f), new Vector3(8f, 30f, 7f));
            CreateCube("RightCore", mainBuilding.transform, new Vector3(9f, 15f, 0f), new Vector3(8f, 30f, 7f));

            CreateCube("LeftWing", root.transform, new Vector3(-14f, 15f, 45f), new Vector3(10f, 30f, 8f));
            CreateCube("RightWing", root.transform, new Vector3(14f, 15f, 45f), new Vector3(10f, 30f, 8f));
            CreateCube("Gate", root.transform, new Vector3(0f, 3f, 39f), new Vector3(4f, 6f, 2f));
            CreateCube("LeftTower", root.transform, new Vector3(-25f, 10f, 10f), new Vector3(4f, 20f, 4f));
            CreateCube("RightTower", root.transform, new Vector3(25f, 10f, 10f), new Vector3(4f, 20f, 4f));
            CreateEmpty("Fence", root.transform, new Vector3(0f, 0f, 10f));

            Selection.activeGameObject = root;
        }

        private static GameObject CreateCube(string name, Transform parent, Vector3 position, Vector3 scale)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            ConfigureTransform(go, name, parent, position, scale);
            return go;
        }

        private static GameObject CreatePlane(string name, Transform parent, Vector3 position, Vector3 scale)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Plane);
            ConfigureTransform(go, name, parent, position, scale);
            return go;
        }

        private static GameObject CreateEmpty(string name, Transform parent, Vector3 position)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = position;
            Undo.RegisterCreatedObjectUndo(go, "Generate MainMenu Blockout");
            return go;
        }

        private static void ConfigureTransform(GameObject go, string name, Transform parent, Vector3 position, Vector3 scale)
        {
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = position;
            go.transform.localScale = scale;
            Undo.RegisterCreatedObjectUndo(go, "Generate MainMenu Blockout");
        }
    }
}
