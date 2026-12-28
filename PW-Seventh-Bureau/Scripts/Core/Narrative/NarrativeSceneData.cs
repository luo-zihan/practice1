using System.Collections.Generic;
using UnityEngine;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 一段對話劇情的容器：一組 DialogueNode + 起始節點 ID。
    /// 刻意不叫 "Scene"，避免與 UnityEngine.SceneManagement.Scene 混淆。
    /// </summary>
    [CreateAssetMenu(fileName = "NarrativeSceneData", menuName = "SeventhBureau/Narrative/Scene Data")]
    public class NarrativeSceneData : ScriptableObject
    {
        public string sceneId;
        public string startNodeId;
        public List<DialogueNode> nodes = new List<DialogueNode>();

        public DialogueNode GetNode(string nodeId)
        {
            if (string.IsNullOrEmpty(nodeId))
                return null;

            return nodes.Find(n => n.nodeId == nodeId);
        }
    }
}
