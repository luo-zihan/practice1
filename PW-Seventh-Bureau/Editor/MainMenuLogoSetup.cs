using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UI;

namespace SeventhBureau.EditorTools
{
    /// <summary>
    /// Editor-only MainMenu Logo 建立工具（P1.3.1）。
    ///
    /// 只建立／重建 Canvas（沒有的話）與 LogoRoot（TitleCN / TitleEN / Divider）。
    /// 不建立 Button、不建立動畫、不建立背景圖、不建立 EventSystem 或任何互動事件，
    /// 不動 Camera、Blockout、Lighting、Fog、Material、Spotlight、Gameplay。
    /// </summary>
    public static class MainMenuLogoSetup
    {
        private const string CanvasName = "Canvas";
        private const string LogoRootName = "LogoRoot";
        private const string TitleCNName = "TitleCN";
        private const string TitleENName = "TitleEN";
        private const string DividerName = "Divider";

        private const string MainFontPath = "Assets/_Project/Fonts/TMP/SB_Main_Font.asset";

        private const string TitleCNText = "第七監管局";
        private const string TitleENText = "THE SEVENTH BUREAU";

        [MenuItem("Tools/Seventh Bureau/Setup MainMenu Logo")]
        public static void SetupMainMenuLogo()
        {
            var fontAsset = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(MainFontPath);

            if (fontAsset == null)
            {
                Debug.LogWarning($"[MainMenuLogoSetup] 找不到指定字體資產：{MainFontPath}。已停止，沒有建立任何 UI 物件，也沒有使用替代字體或 Legacy Text。");
                return;
            }

            var canvasGO = EnsureCanvas(out bool canvasCreated);
            var existingLogoRoot = canvasGO.transform.Find(LogoRootName);

            if (existingLogoRoot != null)
            {
                bool replace = EditorUtility.DisplayDialog(
                    "LogoRoot 已存在",
                    "MainMenu Scene 內已經有 LogoRoot。要刪掉重建嗎？",
                    "Yes", "No");

                if (!replace)
                {
                    Debug.Log("[MainMenuLogoSetup] 使用者選擇 No，取消本次執行，沒有做任何修改。");
                    return;
                }

                Undo.DestroyObjectImmediate(existingLogoRoot.gameObject);
            }

            var logoRoot = BuildLogoRoot(canvasGO.transform, fontAsset);

            EditorSceneManager.MarkSceneDirty(EditorSceneManager.GetActiveScene());
            Selection.activeGameObject = logoRoot;

            Debug.Log($"[MainMenuLogoSetup] 完成。Canvas {(canvasCreated ? "已新建" : "重用既有")}；LogoRoot 已建立／重建完成。");
        }

        /// <summary>
        /// 找場景內任何既有 Canvas（不限名稱）直接重用；找不到才新建一個，
        /// 並套用本輪指定的 Render Mode / Canvas Scaler 設定。重用既有 Canvas 時
        /// 不會去改它原本的 Scaler 設定。
        /// </summary>
        private static GameObject EnsureCanvas(out bool created)
        {
            var scene = EditorSceneManager.GetActiveScene();
            var canvases = Object.FindObjectsByType<Canvas>(FindObjectsInactive.Include, FindObjectsSortMode.None);

            foreach (var canvas in canvases)
            {
                if (canvas.gameObject.scene == scene)
                {
                    created = false;
                    return canvas.gameObject;
                }
            }

            var canvasGO = new GameObject(CanvasName, typeof(Canvas), typeof(CanvasScaler));
            Undo.RegisterCreatedObjectUndo(canvasGO, "Setup MainMenu Logo");

            var canvasComp = canvasGO.GetComponent<Canvas>();
            canvasComp.renderMode = RenderMode.ScreenSpaceOverlay;

            var scaler = canvasGO.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920f, 1080f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0.5f;

            created = true;
            return canvasGO;
        }

        private static GameObject BuildLogoRoot(Transform canvasTransform, TMP_FontAsset fontAsset)
        {
            var logoRootGO = new GameObject(LogoRootName, typeof(RectTransform));
            Undo.RegisterCreatedObjectUndo(logoRootGO, "Setup MainMenu Logo");
            logoRootGO.transform.SetParent(canvasTransform, false);

            var logoRootRT = logoRootGO.GetComponent<RectTransform>();
            logoRootRT.anchorMin = new Vector2(0.5f, 1f);
            logoRootRT.anchorMax = new Vector2(0.5f, 1f);
            logoRootRT.pivot = new Vector2(0.5f, 1f);
            logoRootRT.anchoredPosition = new Vector2(0f, -80f);

            // 寬 640、高 170（規格沒有指定 LogoRoot 的 Size，這裡取足以容納三行內容、
            // 同時满足「不超過畫面上方 25%」的值）：頂端在 Y=-80，底部在 Y=-250，
            // 25% 門檻是 1080 * 0.25 = 270，250 < 270，符合限制。
            logoRootRT.sizeDelta = new Vector2(640f, 170f);

            // TitleCN：字距規格沒有指定，維持預設 0。
            CreateTitle(logoRootGO.transform, TitleCNName, TitleCNText, fontAsset,
                fontSize: 80f, color: Color.white, characterSpacing: 0f,
                anchoredY: 0f, height: 110f);

            // TitleEN：沿用與 TitleCN 相同的字體資產（規格只指定了 TitleCN 的字體）。
            CreateTitle(logoRootGO.transform, TitleENName, TitleENText, fontAsset,
                fontSize: 26f, color: new Color(200f / 255f, 200f / 255f, 200f / 255f, 1f), characterSpacing: 20f,
                anchoredY: -110f, height: 45f);

            CreateDivider(logoRootGO.transform);

            return logoRootGO;
        }

        /// <summary>
        /// 建立（或重用同名子物件）一個滿版寬度、頂端對齊的 TMP 文字列。
        /// Alignment 統一用 Center（水平置中＋垂直置中），規格沒有另外指定 TitleEN 的
        /// Alignment，這裡沿用與 TitleCN 一致的設定。
        /// </summary>
        private static void CreateTitle(Transform parent, string name, string text, TMP_FontAsset fontAsset,
            float fontSize, Color color, float characterSpacing, float anchoredY, float height)
        {
            var existing = parent.Find(name);
            GameObject go;

            if (existing != null)
            {
                go = existing.gameObject;
            }
            else
            {
                go = new GameObject(name, typeof(RectTransform));
                Undo.RegisterCreatedObjectUndo(go, "Setup MainMenu Logo");
                go.transform.SetParent(parent, false);
            }

            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0f, 1f);
            rt.anchorMax = new Vector2(1f, 1f);
            rt.pivot = new Vector2(0.5f, 1f);
            rt.anchoredPosition = new Vector2(0f, anchoredY);
            rt.sizeDelta = new Vector2(0f, height);

            var tmp = go.GetComponent<TextMeshProUGUI>();

            if (tmp == null)
                tmp = go.AddComponent<TextMeshProUGUI>();

            Undo.RecordObject(tmp, "Setup MainMenu Logo");

            tmp.font = fontAsset;
            tmp.text = text;
            tmp.fontSize = fontSize;
            tmp.color = color;
            tmp.characterSpacing = characterSpacing;
            tmp.alignment = TextAlignmentOptions.Center;
            tmp.fontStyle = FontStyles.Normal;
            tmp.enableWordWrapping = false;
            tmp.overflowMode = TextOverflowModes.Overflow;
            tmp.raycastTarget = false;
        }

        private static void CreateDivider(Transform parent)
        {
            var existing = parent.Find(DividerName);
            GameObject go;

            if (existing != null)
            {
                go = existing.gameObject;
            }
            else
            {
                go = new GameObject(DividerName, typeof(RectTransform));
                Undo.RegisterCreatedObjectUndo(go, "Setup MainMenu Logo");
                go.transform.SetParent(parent, false);
            }

            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0.5f, 1f);
            rt.anchorMax = new Vector2(0.5f, 1f);
            rt.pivot = new Vector2(0.5f, 1f);
            rt.anchoredPosition = new Vector2(0f, -160f);
            rt.sizeDelta = new Vector2(320f, 2f);

            var image = go.GetComponent<Image>();

            if (image == null)
                image = go.AddComponent<Image>();

            Undo.RecordObject(image, "Setup MainMenu Logo");

            // 不指定 sprite：用 Unity 內建的純色白底 Image，靠 color tint 出結果，
            // 不需要任何外部圖片素材。
            image.sprite = null;
            image.color = new Color(160f / 255f, 160f / 255f, 160f / 255f, 1f);
            image.raycastTarget = false;
        }
    }
}
