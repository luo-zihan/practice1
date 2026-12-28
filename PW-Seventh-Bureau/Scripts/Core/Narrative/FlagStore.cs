using System.Collections.Generic;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 執行期旗標狀態容器。純 C#，不依賴 UnityEngine，方便未來單元測試。
    /// 每個 DialogueRunner 各自持有一份 FlagStore 實例，不共用靜態資料，
    /// 確保重新進入場景時狀態不會互相污染。
    /// </summary>
    public class FlagStore
    {
        private readonly Dictionary<string, int> _values = new Dictionary<string, int>();

        public void AddFlag(string flagId, int delta)
        {
            if (string.IsNullOrEmpty(flagId))
                return;

            _values.TryGetValue(flagId, out var current);
            _values[flagId] = current + delta;
        }

        public int GetValue(string flagId)
        {
            return _values.TryGetValue(flagId, out var value) ? value : 0;
        }

        public bool HasFlag(string flagId)
        {
            return _values.TryGetValue(flagId, out var value) && value != 0;
        }

        public IReadOnlyDictionary<string, int> All => _values;
    }
}
