using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

namespace SeventhBureau.EditorTools.Foundation
{
    /// <summary>
    /// Editor-only Blockout 材質建立／指定工具。
    ///
    /// 只建立 Material 資產與把它們指定到 MainMenu_Blockout 底下對應的物件上，
    /// 不動 Camera、Lighting、Sky、Environment、Fog、Rain、Spotlight、Gameplay，
    /// 也不修改任何 Generator 腳本。
    ///
    /// 材質已存在時直接重複使用（用 AssetDatabase.LoadAssetAtPath 讀取既有資產），
    /// 不會重建、不會覆蓋既有材質的參數。
    /// </summary>
    public static class MainMenuBlockoutMaterialSetup
    {
        private const string MaterialFolder = "Assets/_Project/Materials/Blockout";
        private const string BlockoutRootName = "MainMenu_Blockout";
        private const string MainBuildingName = "MainBuilding";

        private const string ConcreteName = "Blockout_Concrete";
        private const string AsphaltName = "Blockout_Asphalt";
        private const string StoneName = "Blockout_Stone";
        private const string MetalName = "Blockout_Metal";

        [MenuItem("Tools/Seventh Bureau/Foundation/Setup Blockout Materials")]
        public static void SetupBlockoutMaterials()
        {
            EnsureMaterialFolder();

            var concrete = GetOrCreateMaterial(ConcreteName, new Color(0.25f, 0.25f, 0.26f), metallic: 0f, smoothness: 0.25f);
            var asphalt = GetOrCreateMaterial(AsphaltName, new Color(0.08f, 0.08f, 0.09f), metallic: 0f, smoothness: 0.2f);
            var stone = GetOrCreateMaterial(StoneName, new Color(0.30f, 0.29f, 0.28f), metallic: 0f, smoothness: 0.3f);
            var metal = GetOrCreateMaterial(MetalName, new Color(0.15f, 0.16f, 0.18f), metallic: 0.6f, smoothness: 0.4f);

            var blockoutGO = GameObject.Find(BlockoutRootName);

            if (blockoutGO == null)
            {
                Debug.LogWarning($"[MainMenuBlockoutMaterialSetup] 場景內找不到 {BlockoutRootName}，材質已建立但沒有指定到任何物件。請先執行 Generate MainMenu Blockout。");
                return;
            }

            var assignments = new List<string>();
            var root = blockoutGO.transform;

            AssignMaterial(root, MainBuildingName, concrete, assignments);
            AssignMaterial(root, "LeftWing", concrete, assignments);
            AssignMaterial(root, "RightWing", concrete, assignments);
            AssignMaterial(root, "LeftTower", concrete, assignments);
            AssignMaterial(root, "RightTower", concrete, assignments);

            AssignMaterial(root, "Ground", asphalt, assignments);
            AssignMaterial(root, "Road", asphalt, assignments);

            AssignMaterial(root, "Plaza", stone, assignments);

            AssignMaterial(root, "Gate", metal, assignments);
            AssignMaterial(root, "PatrolCar", metal, assignments);

            EditorUtility.SetDirty(blockoutGO);

            Debug.Log("[MainMenuBlockoutMaterialSetup] Blockout 材質指定完成：\n" + string.Join("\n", assignments));
        }

        private static void EnsureMaterialFolder()
        {
            if (AssetDatabase.IsValidFolder(MaterialFolder))
                return;

            if (!AssetDatabase.IsValidFolder("Assets/_Project/Materials"))
                AssetDatabase.CreateFolder("Assets/_Project", "Materials");

            AssetDatabase.CreateFolder("Assets/_Project/Materials", "Blockout");
        }

        private static Material GetOrCreateMaterial(string name, Color albedo, float metallic, float smoothness)
        {
            string path = $"{MaterialFolder}/{name}.mat";
            var existing = AssetDatabase.LoadAssetAtPath<Material>(path);

            if (existing != null)
                return existing;

            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            var material = new Material(shader) { name = name };

            SetAlbedo(material, albedo);

            if (material.HasProperty("_Metallic"))
                material.SetFloat("_Metallic", metallic);

            if (material.HasProperty("_Smoothness"))
                material.SetFloat("_Smoothness", smoothness);
            else if (material.HasProperty("_Glossiness"))
                material.SetFloat("_Glossiness", smoothness);

            AssetDatabase.CreateAsset(material, path);
            return material;
        }

        private static void SetAlbedo(Material material, Color color)
        {
            if (material.HasProperty("_BaseColor"))
                material.SetColor("_BaseColor", color);
            else if (material.HasProperty("_Color"))
                material.SetColor("_Color", color);
        }

        /// <summary>
        /// 找到 root 底下名稱為 childName 的物件，把 material 指定給它自己的 Renderer；
        /// 如果它自己沒有 Renderer（例如 MainBuilding 是容器 Empty），
        /// 改成指定給它底下所有子物件的 Renderer（CenterTower / LeftCore / RightCore）。
        /// </summary>
        private static void AssignMaterial(Transform root, string childName, Material material, List<string> assignments)
        {
            var child = root.Find(childName);

            if (child == null)
            {
                assignments.Add($"[SKIP] {childName} — 找不到物件");
                return;
            }

            var directRenderer = child.GetComponent<Renderer>();

            if (directRenderer != null)
            {
                directRenderer.sharedMaterial = material;
                assignments.Add($"[OK] {childName} -> {material.name}");
                return;
            }

            var childRenderers = child.GetComponentsInChildren<Renderer>();

            if (childRenderers.Length == 0)
            {
                assignments.Add($"[SKIP] {childName} — 本身與子物件都沒有 Renderer");
                return;
            }

            foreach (var renderer in childRenderers)
                renderer.sharedMaterial = material;

            assignments.Add($"[OK] {childName} 底下 {childRenderers.Length} 個子物件 -> {material.name}");
        }
    }
}
