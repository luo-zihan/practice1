using System;
using System.Collections.Generic;
using UnityEngine;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 一句台詞 + 可選的選項清單。
    /// 若 choices 為空，播放完由 nextNodeId 決定下一句（空字串代表結束）。
    /// 若 choices 不為空，必須由玩家選擇後才會前進，nextNodeId 不使用。
    /// </summary>
    [Serializable]
    public class DialogueNode
    {
        public string nodeId;
        public string speakerId;

        [TextArea]
        public string text;

        public string nextNodeId;
        public List<DialogueChoice> choices = new List<DialogueChoice>();
    }
}
