using System;
using SeventhBureau.Narrative;

namespace SeventhBureau.Dialogue
{
    /// <summary>
    /// 對話播放核心。純 C# 類別，不繼承 MonoBehaviour、不直接碰 UI，
    /// 只透過事件把「目前該顯示什麼」告訴外部（例如 UI 層或 Demo）。
    ///
    /// 職責：
    /// - 載入 NarrativeSceneData 並定位起始節點
    /// - 顯示目前節點（台詞 / 選項）
    /// - 無選項時依 nextNodeId 前進一句
    /// - 有選項時依玩家選擇寫入 Flag 並跳轉
    /// - 節點為 null（nextNodeId 或 targetNodeId 為空）時觸發結束事件
    /// </summary>
    public class DialogueRunner
    {
        public FlagStore Flags { get; } = new FlagStore();

        public event Action<DialogueNode> OnLineShown;
        public event Action<DialogueNode> OnChoicesAvailable;
        public event Action OnDialogueEnded;

        private NarrativeSceneData _scene;
        private DialogueNode _current;

        public void Load(NarrativeSceneData scene)
        {
            _scene = scene;
            _current = scene != null ? scene.GetNode(scene.startNodeId) : null;
        }

        public void ShowCurrent()
        {
            if (_current == null)
            {
                OnDialogueEnded?.Invoke();
                return;
            }

            OnLineShown?.Invoke(_current);

            if (_current.choices != null && _current.choices.Count > 0)
                OnChoicesAvailable?.Invoke(_current);
        }

        /// <summary>
        /// 只在目前節點沒有選項時才會前進；有選項時必須呼叫 SelectChoice。
        /// </summary>
        public void Next()
        {
            if (_current == null)
                return;

            if (_current.choices != null && _current.choices.Count > 0)
                return;

            AdvanceTo(_current.nextNodeId);
        }

        public void SelectChoice(int index)
        {
            if (_current?.choices == null || index < 0 || index >= _current.choices.Count)
                return;

            var choice = _current.choices[index];

            if (choice.flagChanges != null)
            {
                foreach (var change in choice.flagChanges)
                    Flags.AddFlag(change.flagId, change.delta);
            }

            AdvanceTo(choice.targetNodeId);
        }

        private void AdvanceTo(string nodeId)
        {
            _current = string.IsNullOrEmpty(nodeId) ? null : _scene.GetNode(nodeId);
            ShowCurrent();
        }
    }
}
