using System;
using System.Drawing;
using System.Windows.Forms;
using System.IO;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

partial class DesktopCat
{
    CoreWebView2Environment webEnv;
    CoreWebView2Controller controller;
    CoreWebView2 view;
    CoreWebView2SharedBuffer sharedBuf;
    ulong sharedBufCap;
    TaskCompletionSource<string> pendingReply;
    bool loaded;
    int networkRequests;
    int lastDirtySide, lastDirtyY0 = -1, lastDirtyY1 = -1;
    bool lastHadYarn;
    const string page = @"<!DOCTYPE html><meta charset=utf-8>
    <meta http-equiv='Content-Security-Policy' content=""default-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none';"">";
    static string Resource(string name)
    {
        using (var stream = typeof(DesktopCat).Assembly.GetManifestResourceStream(name))
        {
            if (stream == null)
                throw new InvalidDataException("缺少内置资源 " + name);
            using (var reader = new StreamReader(stream))
                return reader.ReadToEnd();
        }
    }

    void EndRenderer()
    {
        var tcs = pendingReply;
        pendingReply = null;
        if (tcs != null)
            tcs.TrySetCanceled();
        if (sharedBuf != null)
        {
            try { sharedBuf.Close(); } catch { }
            try { sharedBuf.Dispose(); } catch { }
            sharedBuf = null;
        }
        if (controller != null)
            controller.Close();
    }
    void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        var tcs = pendingReply;
        if (tcs != null)
        {
            pendingReply = null;
            tcs.TrySetResult(e.TryGetWebMessageAsString());
        }
    }
    Task<string> CallBridge(string payload)
    {
        var tcs = new TaskCompletionSource<string>();
        pendingReply = tcs;
        view.PostWebMessageAsString(payload);
        return tcs.Task;
    }
    async Task BeginRenderer()
    {
        string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PawCursor", test ? "OfflineCheck" : "Offline");
        var options = new CoreWebView2EnvironmentOptions("--disable-background-networking");
        var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
        webEnv = env;
        if (IsDisposed)
            throw new ObjectDisposedException("Window");
        controller = await env.CreateCoreWebView2ControllerAsync(Handle);
        controller.IsVisible = false;
        controller.Bounds = new Rectangle(0, 0, 4, 4);
        view = controller.CoreWebView2;
        view.IsMuted = true;
        view.Settings.AreHostObjectsAllowed = false;
        view.Settings.IsWebMessageEnabled = true;
        view.Settings.AreDefaultScriptDialogsEnabled = false;
        view.PermissionRequested += (s, a) => a.State = CoreWebView2PermissionState.Deny;
        view.NewWindowRequested += (s, a) => a.Handled = true;
        view.NavigationStarting += (s, a) => { if (loaded || a.Uri != "about:blank" && !a.Uri.StartsWith("data:text/html")) a.Cancel = true; };
        view.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        view.WebResourceRequested += (s, a) =>
        {
            networkRequests++;
            a.Response = env.CreateWebResourceResponse(null, 403, "Denied", "");
        };
        view.WebMessageReceived += OnWebMessage;
        if (test)
        {
            await view.CallDevToolsProtocolMethodAsync("Network.enable", "{}");
            await view.CallDevToolsProtocolMethodAsync("Network.setCacheDisabled", "{\"cacheDisabled\":true}");
            await view.CallDevToolsProtocolMethodAsync("Network.emulateNetworkConditions",
                "{\"offline\":true,\"latency\":0,\"downloadThroughput\":0,\"uploadThroughput\":0}");
        }

        var navigation = new TaskCompletionSource<bool>();
        view.NavigationCompleted += (s, e) => navigation.TrySetResult(e.IsSuccess);
        view.NavigateToString(page);
        if (!await navigation.Task)
            throw new Exception("无法打开本地画布");
        if (test && await view.ExecuteScriptAsync("navigator.onLine") != "false")
            throw new Exception("离线检测失败");
        if (await view.ExecuteScriptAsync(Resource("Animation.js") + "\n;" + Resource("Bridge.js")) != "true")
            throw new Exception("动画初始化失败");

        await EnsureSharedBufferAsync(512UL * 512UL * 4UL);

        loaded = true;
        tray.Text = "PawCursor · 右键设置，双击退出";
    }
    async Task EnsureSharedBufferAsync(ulong needed)
    {
        if (sharedBuf != null && sharedBufCap >= needed)
            return;
        if (sharedBuf != null)
        {
            try { sharedBuf.Close(); } catch { }
            try { sharedBuf.Dispose(); } catch { }
            sharedBuf = null;
        }
        ulong alloc = Math.Max(needed, 512UL * 512UL * 4UL);
        sharedBuf = webEnv.CreateSharedBuffer(alloc);
        sharedBufCap = alloc;
        view.PostSharedBufferToScript(sharedBuf, CoreWebView2SharedBufferAccess.ReadWrite, "{}");
        if (await CallBridge("init") != "ready")
            throw new Exception("共享内存初始化失败");
    }
    static int Number(string value)
    {
        return int.Parse(value, CultureInfo.InvariantCulture);
    }
    async Task<Pose> Render(Input i)
    {
        ulong needBytes = (ulong)side * (ulong)side * 4UL;
        if (needBytes > sharedBufCap)
            await EnsureSharedBufferAsync(needBytes);
        string payload = String.Format(CultureInfo.InvariantCulture,
            "{0}|{1}|{2}|{3}|{4}|{5}|{6}|{7}|{8}|{9}|{10}|{11}|{12}|{13}|{14}|{15}",
            i.pointer.X - area.X, i.pointer.Y - area.Y, area.Width, area.Height, dpi, scale, side, coat,
            i.press, i.scroll, i.reset ? 1 : 0, test ? i.time * 1000 : -1, i.grab ? 1 : 0, i.busy ? 1 : 0, i.volume, i.demo);
        string result = await CallBridge(payload);
        if (IsDisposed || !ready || paused || sharedBuf == null || dibPixels == IntPtr.Zero)
            return null;
        if (networkRequests != 0)
            throw new Exception("意外的渲染器请求");
        string[] parts = result.Split('|');
        if (parts.Length != 10)
            throw new Exception("无法读取动画帧 " + i.demo + " " + count);
        var pose = new Pose
        {
            origin = new Point(area.X + Number(parts[0]), area.Y + Number(parts[1])),
            state = parts[2],
            hit = Number(parts[3]),
            voice = parts[4] == "1",
            ballBehind = parts[7] == "1"
        };
        if (parts[5] != "")
            pose.ball = new PointF(Number(parts[5]), Number(parts[6]));

        int y0 = Number(parts[8]);
        int y1 = Number(parts[9]);
        int stride = side * 4;

        // 零拷贝共享内存直写 DIBSection（跳过 PNG 编解码、Base64 与 GDI+ 整图拷贝）
        if (lastDirtySide != side || lastHadYarn)
        {
            ZeroMemory(dibPixels, (UIntPtr)(side * stride));
        }
        else if (lastDirtyY0 >= 0 && lastDirtyY1 >= lastDirtyY0)
        {
            int clearTop = Math.Max(0, lastDirtyY0);
            int clearBot = Math.Min(side - 1, lastDirtyY1);
            if (y1 < y0)
            {
                ZeroMemory(IntPtr.Add(dibPixels, clearTop * stride), (UIntPtr)((clearBot - clearTop + 1) * stride));
            }
            else
            {
                if (clearTop < y0)
                {
                    int rows = Math.Min(clearBot, y0 - 1) - clearTop + 1;
                    if (rows > 0)
                        ZeroMemory(IntPtr.Add(dibPixels, clearTop * stride), (UIntPtr)(rows * stride));
                }
                if (clearBot > y1)
                {
                    int start = Math.Max(clearTop, y1 + 1);
                    int rows = clearBot - start + 1;
                    if (rows > 0)
                        ZeroMemory(IntPtr.Add(dibPixels, start * stride), (UIntPtr)(rows * stride));
                }
            }
        }

        if (y0 >= 0 && y1 >= y0 && y1 < side)
        {
            int offset = y0 * stride;
            int bytes = (y1 - y0 + 1) * stride;
            CopyMemory(IntPtr.Add(dibPixels, offset), IntPtr.Add(sharedBuf.Buffer, offset), (UIntPtr)bytes);
        }

        lastDirtySide = side;
        lastDirtyY0 = y0;
        lastDirtyY1 = y1;
        lastHadYarn = pose.ball.HasValue && (test || yarn);
        return pose;
    }
}
