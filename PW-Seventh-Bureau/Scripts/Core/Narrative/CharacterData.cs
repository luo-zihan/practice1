using UnityEngine;

namespace SeventhBureau.Narrative
{
    /// <summary>
    /// 角色的最小靜態識別資料。本輪只有 ID 與顯示名稱，
    /// 立繪、語音、狀態等欄位留待後續角色系統加入。
    /// </summary>
    [CreateAssetMenu(fileName = "CharacterData", menuName = "SeventhBureau/Narrative/Character Data")]
    public class CharacterData : ScriptableObject
    {
        public string characterId;
        public string displayName;
    }
}
