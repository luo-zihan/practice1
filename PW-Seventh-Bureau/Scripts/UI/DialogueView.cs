using System;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem.UI;
using UnityEngine.UI;

namespace SeventhBureau.UI
{
    /// <summary>
    /// 最小可行對話顯示層。執行期用程式碼組出陽春的 UGUI 階層
    /// （Canvas / TextMeshProUGUI / Button），完全沒有美術、動畫、音效。
    /// 只負責「顯示台詞」「顯示選項並回報點擊」「顯示結束狀態」，
    /// 不含任何劇情或角色邏輯，未來可直接替換成正式美術版本。
    /// 文字元件一律使用 TextMeshProUGUI，不使用 UnityEngine.UI.Text。
    /// </summary>
    public class DialogueView : MonoBehaviour
    {
        private TextMeshProUGUI _lineText;
        private Transform _choiceContainer;
        private readonly List<Button> _choiceButtons = new List<Button>();

        private void Awake()
        {
            BuildHierarchy();
        }

        private void BuildHierarchy()
        {
            var canvasGO = new GameObject("Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvasGO.transform.SetParent(transform, false);
            var canvas = canvasGO.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;

            if (FindAnyObjectByType<EventSystem>() == null)
                new GameObject("EventSystem", typeof(EventSystem), typeof(InputSystemUIInputModule));

            var textGO = new GameObject("LineText", typeof(TextMeshProUGUI));
            textGO.transform.SetParent(canvasGO.transform, false);
            _lineText = textGO.GetComponent<TextMeshProUGUI>();
            ApplyDefaultFont(_lineText);
            _lineText.fontSize = 24;
            _lineText.color = Color.black;
            _lineText.alignment = TextAlignmentOptions.TopLeft;
            var lineRect = textGO.GetComponent<RectTransform>();
            lineRect.anchorMin = new Vector2(0.05f, 0.6f);
            lineRect.anchorMax = new Vector2(0.95f, 0.9f);
            lineRect.offsetMin = Vector2.zero;
            lineRect.offsetMax = Vector2.zero;

            var containerGO = new GameObject("Choices", typeof(RectTransform));
            containerGO.transform.SetParent(canvasGO.transform, false);
            _choiceContainer = containerGO.transform;
            var containerRect = containerGO.GetComponent<RectTransform>();
            containerRect.anchorMin = new Vector2(0.05f, 0.1f);
            containerRect.anchorMax = new Vector2(0.95f, 0.55f);
            containerRect.offsetMin = Vector2.zero;
            containerRect.offsetMax = Vector2.zero;
        }

        public void ShowLine(string speakerLabel, string text)
        {
            ClearChoices();
            _lineText.text = string.IsNullOrEmpty(speakerLabel) ? text : $"{speakerLabel}：{text}";
        }

        public void ShowChoices(IReadOnlyList<string> labels, Action<int> onSelected)
        {
            ClearChoices();

            for (int i = 0; i < labels.Count; i++)
            {
                int index = i;

                var buttonGO = new GameObject($"Choice_{index}", typeof(Image), typeof(Button));
                buttonGO.transform.SetParent(_choiceContainer, false);
                var rect = buttonGO.GetComponent<RectTransform>();
                rect.sizeDelta = new Vector2(0, 50);
                rect.anchorMin = new Vector2(0, 1);
                rect.anchorMax = new Vector2(1, 1);
                rect.pivot = new Vector2(0.5f, 1);
                rect.anchoredPosition = new Vector2(0, -index * 60f);

                var labelGO = new GameObject("Label", typeof(TextMeshProUGUI));
                labelGO.transform.SetParent(buttonGO.transform, false);
                var label = labelGO.GetComponent<TextMeshProUGUI>();
                ApplyDefaultFont(label);
                label.text = labels[index];
                label.alignment = TextAlignmentOptions.Center;
                label.color = Color.black;
                var labelRect = labelGO.GetComponent<RectTransform>();
                labelRect.anchorMin = Vector2.zero;
                labelRect.anchorMax = Vector2.one;
                labelRect.offsetMin = Vector2.zero;
                labelRect.offsetMax = Vector2.zero;

                var button = buttonGO.GetComponent<Button>();
                button.onClick.AddListener(() => onSelected?.Invoke(index));
                _choiceButtons.Add(button);
            }
        }

        public void ShowEnded()
        {
            ClearChoices();
            _lineText.text = "[Demo End]";
        }

        private void ClearChoices()
        {
            foreach (var button in _choiceButtons)
            {
                if (button != null)
                    Destroy(button.gameObject);
            }

            _choiceButtons.Clear();
        }

        /// <summary>
        /// 只使用 Unity 官方 TMP 預設字體資源（TMP_Settings.defaultFontAsset），
        /// 不自建字體。若專案尚未匯入 TMP Essential Resources，
        /// defaultFontAsset 會是 null，此時交給 TMP 內部的預設行為處理，
        /// 不在這裡硬塞自訂字體。
        /// </summary>
        private static void ApplyDefaultFont(TextMeshProUGUI text)
        {
            if (TMP_Settings.defaultFontAsset != null)
                text.font = TMP_Settings.defaultFontAsset;
        }
    }
}
