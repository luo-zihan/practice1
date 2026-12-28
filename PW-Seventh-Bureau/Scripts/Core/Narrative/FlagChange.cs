using System;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 單一旗標異動，附掛在 DialogueChoice 上。
    /// flagId 使用 snake_case 字串鍵值，delta 為套用時要疊加的量。
    /// </summary>
    [Serializable]
    public class FlagChange
    {
        public string flagId;
        public int delta = 1;
    }
}
