using System.Collections.Generic;
using UnityEngine;
using SeventhBureau.Narrative;
using SeventhBureau.Dialogue;
using SeventhBureau.UI;

namespace SeventhBureau.Demo
{
    /// <summary>
    /// P0.1.1 Demo 專用。掛在空場景的空 GameObject 上，Play 後：
    /// 1. 在記憶體中組出假的 NarrativeSceneData（周予安開場白 + 選項 A / B）
    /// 2. 建立 DialogueRunner 與 DialogueView，把兩者串起來
    /// 3. 點擊任一選項後結束對話並印出寫入的 Flag
    ///
    /// 這不是正式劇情內容，資料全部是假資料。未來正式內容上線後，
    /// 這支腳本應整包移除或替換，不要在這支腳本上疊加真正的劇情。
    /// </summary>
    public class DialogueDemoBootstrap : MonoBehaviour
    {
        private DialogueRunner _runner;
        private DialogueView _view;
        private Dictionary<string, CharacterData> _characters;

        private void Start()
        {
            _characters = BuildFakeCharacters();
            var sceneData = BuildFakeScene();

            _view = gameObject.AddComponent<DialogueView>();

            _runner = new DialogueRunner();
            _runner.OnLineShown += HandleLineShown;
            _runner.OnChoicesAvailable += HandleChoicesAvailable;
            _runner.OnDialogueEnded += HandleDialogueEnded;

            _runner.Load(sceneData);
            _runner.ShowCurrent();
        }

        private void HandleLineShown(DialogueNode node)
        {
            var speakerName = _characters.TryGetValue(node.speakerId, out var character)
                ? character.displayName
                : node.speakerId;

            _view.ShowLine(speakerName, node.text);
        }

        private void HandleChoicesAvailable(DialogueNode node)
        {
            var labels = new List<string>();

            foreach (var choice in node.choices)
                labels.Add(choice.choiceText);

            _view.ShowChoices(labels, OnChoiceSelected);
        }

        private void OnChoiceSelected(int index)
        {
            _runner.SelectChoice(index);
        }

        private void HandleDialogueEnded()
        {
            _view.ShowEnded();
            Debug.Log("[DialogueDemo] Ended. Flags: " + DescribeFlags());
        }

        private string DescribeFlags()
        {
            var parts = new List<string>();

            foreach (var kv in _runner.Flags.All)
                parts.Add($"{kv.Key}={kv.Value}");

            return parts.Count > 0 ? string.Join(", ", parts) : "(none)";
        }

        private Dictionary<string, CharacterData> BuildFakeCharacters()
        {
            var zhou = ScriptableObject.CreateInstance<CharacterData>();
            zhou.characterId = "zhou_yuan_an";
            zhou.displayName = "周予安";

            return new Dictionary<string, CharacterData> { { zhou.characterId, zhou } };
        }

        private NarrativeSceneData BuildFakeScene()
        {
            var scene = ScriptableObject.CreateInstance<NarrativeSceneData>();
            scene.sceneId = "demo_p0_1_1";
            scene.startNodeId = "n1";

            var node = new DialogueNode
            {
                nodeId = "n1",
                speakerId = "zhou_yuan_an",
                text = "歡迎來到第七監管局。",
                nextNodeId = "",
                choices = new List<DialogueChoice>
                {
                    new DialogueChoice
                    {
                        choiceId = "a",
                        choiceText = "A",
                        targetNodeId = "",
                        flagChanges = new List<FlagChange>
                        {
                            new FlagChange { flagId = "demo_choice_a", delta = 1 }
                        }
                    },
                    new DialogueChoice
                    {
                        choiceId = "b",
                        choiceText = "B",
                        targetNodeId = "",
                        flagChanges = new List<FlagChange>
                        {
                            new FlagChange { flagId = "demo_choice_b", delta = 1 }
                        }
                    }
                }
            };

            scene.nodes.Add(node);
            return scene;
        }
    }
}
