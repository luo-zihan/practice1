using System;
using System.Collections.Generic;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 一個可點擊的選項。targetNodeId 為空字串代表選完直接結束對話。
    /// </summary>
    [Serializable]
    public class DialogueChoice
    {
        public string choiceId;
        public string choiceText;
        public string targetNodeId;
        public List<FlagChange> flagChanges = new List<FlagChange>();
    }
}
