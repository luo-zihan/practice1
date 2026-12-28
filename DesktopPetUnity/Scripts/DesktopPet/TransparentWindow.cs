#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
using System;
using System.Collections;
using System.Runtime.InteropServices;
using Unity.Collections;
using Process = System.Diagnostics.Process;
#endif
using UnityEngine;

namespace DesktopPet
{
    /// <summary>
    /// P2.1-R3 - Desktop pet window setup.
    /// Makes the Windows Standalone player window borderless, always-on-top,
    /// and gives it true per-pixel alpha transparency: the source Camera is
    /// rendered into a RenderTexture, read back on the CPU every frame, and
    /// pushed to the native window via UpdateLayeredWindow (ULW_ALPHA). This
    /// replaces the earlier LWA_COLORKEY chroma-key approach, which relies on
    /// the classic Blt-model presentation path and does not composite
    /// correctly with Unity's D3D swap chain. Per-pixel alpha bypasses that
    /// path entirely: the visible window content is whatever was last pushed
    /// via UpdateLayeredWindow, not whatever the swap chain presents.
    ///
    /// All Win32 interop for the desktop-pet window is centralized in this file.
    /// This script intentionally does nothing outside of a Windows Standalone
    /// Player build (it is skipped in the Editor and on any non-Windows platform).
    ///
    /// Out of scope for this step (P2.1): dragging, blinking, right-click menu,
    /// state machine, click-through input passing.
    /// </summary>
    public class TransparentWindow : MonoBehaviour
    {
        [Header("Rendering Source")]
        [Tooltip("Camera whose output becomes the layered window content. Defaults to Camera.main if left empty.")]
        [SerializeField] private Camera sourceCamera;

        [Header("Window Behaviour")]
        [SerializeField] private bool makeBorderless = true;
        [SerializeField] private bool keepAlwaysOnTop = true;

#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
        // ---- Win32 constants ----
        private const int GWL_STYLE = -16;
        private const int GWL_EXSTYLE = -20;

        private const uint WS_POPUP = 0x80000000;
        private const uint WS_VISIBLE = 0x10000000;
        private const uint WS_CAPTION = 0x00C00000;
        private const uint WS_THICKFRAME = 0x00040000;
        private const uint WS_MINIMIZEBOX = 0x00020000;
        private const uint WS_MAXIMIZEBOX = 0x00010000;
        private const uint WS_SYSMENU = 0x00080000;

        private const uint WS_EX_LAYERED = 0x00080000;

        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const uint SWP_FRAMECHANGED = 0x0020;

        private const uint ULW_ALPHA = 0x00000002;
        private const byte AC_SRC_OVER = 0x00;
        private const byte AC_SRC_ALPHA = 0x01;
        private const uint BI_RGB = 0;
        private const uint DIB_RGB_COLORS = 0;

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SIZE
        {
            public int cx;
            public int cy;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BLENDFUNCTION
        {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BITMAPINFOHEADER
        {
            public uint biSize;
            public int biWidth;
            public int biHeight;
            public ushort biPlanes;
            public ushort biBitCount;
            public uint biCompression;
            public uint biSizeImage;
            public int biXPelsPerMeter;
            public int biYPelsPerMeter;
            public uint biClrUsed;
            public uint biClrImportant;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BITMAPINFO
        {
            public BITMAPINFOHEADER bmiHeader;
            public uint bmiColors; // unused: no color table needed for 32bpp BI_RGB
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        // ---- user32.dll ----
        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, uint dwNewLong);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UpdateLayeredWindow(IntPtr hWnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pptSrc, uint crKey, ref BLENDFUNCTION pblend, uint dwFlags);

        // ---- gdi32.dll ----
        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFO pbmi, uint usage, out IntPtr ppvBits, IntPtr hSection, uint offset);

        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern bool DeleteObject(IntPtr hObject);

        private IntPtr windowHandle = IntPtr.Zero;
        private IntPtr screenDC = IntPtr.Zero;
        private IntPtr memoryDC = IntPtr.Zero;
        private IntPtr dibHandle = IntPtr.Zero;
        private IntPtr dibOldObject = IntPtr.Zero;
        private IntPtr dibBits = IntPtr.Zero;

        private RenderTexture renderTexture;
        private Texture2D readbackTexture;
        private byte[] dibScratch;

        private int windowWidth;
        private int windowHeight;
        private POINT windowPos;
        private bool firstFrameLogged;
#endif

        private void Start()
        {
#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
            if (sourceCamera == null)
            {
                sourceCamera = Camera.main;
            }

            StartCoroutine(SetupWindowWhenReady());
#else
            Debug.Log("[TransparentWindow] Skipped: this component is only active in a Windows Standalone build.");
#endif
        }

#if UNITY_STANDALONE_WIN && !UNITY_EDITOR
        private const int MaxWindowSearchRetries = 30;
        private const float WindowSearchRetryInterval = 0.1f;

        private IEnumerator SetupWindowWhenReady()
        {
            int currentProcessId = Process.GetCurrentProcess().Id;
            windowHandle = IntPtr.Zero;

            for (int attempt = 1; attempt <= MaxWindowSearchRetries; attempt++)
            {
                windowHandle = FindProcessTopLevelWindow((uint)currentProcessId);

                if (windowHandle != IntPtr.Zero)
                {
                    GetWindowThreadProcessId(windowHandle, out uint ownerPid);
                    Debug.Log($"[TransparentWindow] Found window handle 0x{windowHandle.ToInt64():X} on attempt {attempt}, owning process id: {ownerPid}.");
                    break;
                }

                yield return new WaitForSeconds(WindowSearchRetryInterval);
            }

            if (windowHandle == IntPtr.Zero)
            {
                Debug.LogError("[TransparentWindow] Failed to find Unity player window after retries.");
                yield break;
            }

            if (sourceCamera == null)
            {
                Debug.LogWarning("[TransparentWindow] Could not retrieve the source camera.");
                yield break;
            }

            ApplyLayeredExStyle();

            if (makeBorderless)
            {
                ApplyBorderless();
            }

            // GWL_STYLE / GWL_EXSTYLE changes are not guaranteed to be picked up by
            // the compositor until the frame is explicitly invalidated.
            SetWindowPos(windowHandle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);

            if (keepAlwaysOnTop)
            {
                ApplyAlwaysOnTop();
            }

            SetupAlphaPipeline();

            Debug.Log("[TransparentWindow] Window settings (layered/borderless/topmost) applied successfully.");

            while (true)
            {
                yield return new WaitForEndOfFrame();
                PushFrameToWindow();
            }
        }

        // Finds a visible top-level window owned by the given process id.
        // GetActiveWindow() is scoped to the calling thread's message queue and
        // returns IntPtr.Zero whenever that thread does not itself own an
        // "active" window - which is exactly what happens with Unity's player,
        // since the coroutine/script callback thread is not guaranteed to be the
        // thread the OS considers active/focused for the native window. Searching
        // by process id via EnumWindows does not depend on thread affinity or
        // activation state, so it reliably finds the real player window.
        private static IntPtr FindProcessTopLevelWindow(uint processId)
        {
            IntPtr foreground = GetForegroundWindow();
            if (IsVisibleWindowOfProcess(foreground, processId))
            {
                return foreground;
            }

            IntPtr found = IntPtr.Zero;

            EnumWindows((hWnd, lParam) =>
            {
                if (IsVisibleWindowOfProcess(hWnd, processId))
                {
                    found = hWnd;
                    return false; // stop enumeration
                }

                return true; // continue enumeration
            }, IntPtr.Zero);

            return found;
        }

        private static bool IsVisibleWindowOfProcess(IntPtr hWnd, uint processId)
        {
            if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd))
            {
                return false;
            }

            GetWindowThreadProcessId(hWnd, out uint windowProcessId);
            return windowProcessId == processId;
        }

        private void ApplyLayeredExStyle()
        {
            int exStyle = GetWindowLong(windowHandle, GWL_EXSTYLE);
            exStyle |= (int)WS_EX_LAYERED;
            SetWindowLong(windowHandle, GWL_EXSTYLE, (uint)exStyle);
        }

        private void ApplyBorderless()
        {
            int style = GetWindowLong(windowHandle, GWL_STYLE);
            style &= ~(int)(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU);
            style |= unchecked((int)(WS_POPUP | WS_VISIBLE));
            SetWindowLong(windowHandle, GWL_STYLE, (uint)style);
        }

        private void ApplyAlwaysOnTop()
        {
            SetWindowPos(windowHandle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
        }

        private void SetupAlphaPipeline()
        {
            windowWidth = Screen.width;
            windowHeight = Screen.height;

            GetWindowRect(windowHandle, out RECT rect);
            windowPos = new POINT { x = rect.Left, y = rect.Top };

            // depth must be non-zero: URP's Render Graph API requires a Camera's
            // Output Texture to carry a valid Depth/Stencil format (it rejects
            // depthStencilFormat == None), even though this RenderTexture is
            // only ever read back for its color+alpha channels.
            renderTexture = new RenderTexture(windowWidth, windowHeight, 24, RenderTextureFormat.ARGB32)
            {
                antiAliasing = 1
            };
            Debug.Log($"[TransparentWindow] RenderTexture created. Width={renderTexture.width}, Height={renderTexture.height}, Format={renderTexture.format}, Depth={renderTexture.depth}");

            sourceCamera.targetTexture = renderTexture;
            Debug.Log("[TransparentWindow] Camera target texture assigned.");

            readbackTexture = new Texture2D(windowWidth, windowHeight, TextureFormat.RGBA32, false, false);
            dibScratch = new byte[windowWidth * windowHeight * 4];

            screenDC = GetDC(IntPtr.Zero);
            memoryDC = CreateCompatibleDC(screenDC);

            var bmi = new BITMAPINFO
            {
                bmiHeader = new BITMAPINFOHEADER
                {
                    biSize = (uint)Marshal.SizeOf<BITMAPINFOHEADER>(),
                    biWidth = windowWidth,
                    biHeight = windowHeight, // positive = bottom-up, matches GetRawTextureData<Color32> row order
                    biPlanes = 1,
                    biBitCount = 32,
                    biCompression = BI_RGB
                }
            };

            dibHandle = CreateDIBSection(screenDC, ref bmi, DIB_RGB_COLORS, out dibBits, IntPtr.Zero, 0);
            dibOldObject = SelectObject(memoryDC, dibHandle);
        }

        private void PushFrameToWindow()
        {
            if (dibBits == IntPtr.Zero)
            {
                return;
            }

            bool isFirstFrame = !firstFrameLogged;

            RenderTexture previousActive = RenderTexture.active;
            RenderTexture.active = renderTexture;
            readbackTexture.ReadPixels(new Rect(0, 0, windowWidth, windowHeight), 0, 0, false);
            RenderTexture.active = previousActive;

            if (isFirstFrame)
            {
                Debug.Log("[TransparentWindow] First frame readback completed.");
            }

            NativeArray<Color32> pixels = readbackTexture.GetRawTextureData<Color32>();

            int transparentCount = 0;
            int opaqueCount = 0;
            int partialCount = 0;

            for (int i = 0; i < pixels.Length; i++)
            {
                Color32 c = pixels[i];
                int offset = i * 4;
                // Premultiplied BGRA - required by AC_SRC_ALPHA blending.
                dibScratch[offset] = (byte)(c.b * c.a / 255);
                dibScratch[offset + 1] = (byte)(c.g * c.a / 255);
                dibScratch[offset + 2] = (byte)(c.r * c.a / 255);
                dibScratch[offset + 3] = c.a;

                if (isFirstFrame)
                {
                    if (c.a == 0)
                    {
                        transparentCount++;
                    }
                    else if (c.a == 255)
                    {
                        opaqueCount++;
                    }
                    else
                    {
                        partialCount++;
                    }
                }
            }

            if (isFirstFrame)
            {
                Debug.Log($"[TransparentWindow] Alpha stats: transparent={transparentCount}, opaque={opaqueCount}, partial={partialCount}");
            }

            Marshal.Copy(dibScratch, 0, dibBits, dibScratch.Length);

            var size = new SIZE { cx = windowWidth, cy = windowHeight };
            var srcPoint = new POINT { x = 0, y = 0 };
            var blend = new BLENDFUNCTION
            {
                BlendOp = AC_SRC_OVER,
                BlendFlags = 0,
                SourceConstantAlpha = 255,
                AlphaFormat = AC_SRC_ALPHA
            };

            bool ok = UpdateLayeredWindow(windowHandle, IntPtr.Zero, ref windowPos, ref size, memoryDC, ref srcPoint, 0, ref blend, ULW_ALPHA);

            if (isFirstFrame)
            {
                if (ok)
                {
                    Debug.Log("[TransparentWindow] First UpdateLayeredWindow succeeded.");
                }
                else
                {
                    int firstErrorCode = Marshal.GetLastWin32Error();
                    Debug.LogError($"[TransparentWindow] UpdateLayeredWindow failed. Win32 error code: {firstErrorCode}");
                }

                firstFrameLogged = true;
            }
            else if (!ok)
            {
                int errorCode = Marshal.GetLastWin32Error();
                Debug.LogError($"[TransparentWindow] UpdateLayeredWindow failed. Win32 error code: {errorCode}");
            }
        }

        private void OnDestroy()
        {
            if (sourceCamera != null)
            {
                sourceCamera.targetTexture = null;
            }

            if (renderTexture != null)
            {
                renderTexture.Release();
            }

            if (dibOldObject != IntPtr.Zero)
            {
                SelectObject(memoryDC, dibOldObject);
            }

            if (dibHandle != IntPtr.Zero)
            {
                DeleteObject(dibHandle);
            }

            if (memoryDC != IntPtr.Zero)
            {
                DeleteDC(memoryDC);
            }

            if (screenDC != IntPtr.Zero)
            {
                ReleaseDC(IntPtr.Zero, screenDC);
            }
        }
#endif
    }
}
