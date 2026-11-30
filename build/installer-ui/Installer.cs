// TongZip 安装器外壳(WinForms 自绘,无第三方依赖,由系统 csc.exe 编译)
// 职责:提供品牌化安装界面;真实安装由内嵌的 NSIS 载荷以 /S 静默完成,
//       因此自动更新、卸载器、注册表清理、升级保留数据等链路全部沿用 electron-builder 产物。
// 参数:/S 静默安装;--updated 升级模式(electron-updater 调用,不重建快捷方式)
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class Dbg
{
    public static string File_ = Path.Combine(Path.GetTempPath(), "tz-installer-shell.log");
    public static void W(string s)
    {
        try { File.AppendAllText(File_, DateTime.Now.ToString("HH:mm:ss.fff") + " " + s + Environment.NewLine); }
        catch { }
    }
}

static class Native
{
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int w, int h);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")]
    public static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);
}

static class C
{
    // 与应用内 shadcn 主题一致:zinc 中性色 + 竹影紫 #5A36DE
    public static readonly Color Ink = Color.FromArgb(0x18, 0x18, 0x1B);
    public static readonly Color Ink2 = Color.FromArgb(0x3F, 0x3F, 0x46);
    public static readonly Color Sub = Color.FromArgb(0x71, 0x71, 0x7A);
    public static readonly Color Muted = Color.FromArgb(0xA1, 0xA1, 0xAA);
    public static readonly Color Brand = Color.FromArgb(0x5A, 0x36, 0xDE);
    public static readonly Color BrandHover = Color.FromArgb(0x6A, 0x45, 0xE6);
    public static readonly Color BrandPress = Color.FromArgb(0x4B, 0x2B, 0xC4);
    public static readonly Color BrandSoft = Color.FromArgb(0xF3, 0xEF, 0xFE);
    public static readonly Color Line = Color.FromArgb(0xE8, 0xE5, 0xF2);
    public static readonly Color LineSoft = Color.FromArgb(0xF0, 0xED, 0xF8);
    public static readonly Color CardBg = Color.FromArgb(0xFB, 0xFA, 0xFE);
    public static readonly Color SideTop = Color.FromArgb(0xFA, 0xF8, 0xFF);
    public static readonly Color SideBottom = Color.FromArgb(0xF1, 0xEC, 0xFD);
    public static readonly Color Ok = Color.FromArgb(0x16, 0xA3, 0x4A);
    public static readonly Color Bad = Color.FromArgb(0xDC, 0x26, 0x26);

    public static Font F(float size, bool bold)
    {
        FontStyle st = bold ? FontStyle.Bold : FontStyle.Regular;
        string[] names = new string[] { "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI" };
        for (int i = 0; i < names.Length; i++)
        {
            try { return new Font(names[i], size, st, GraphicsUnit.Point); }
            catch { }
        }
        return new Font("Arial", size, st, GraphicsUnit.Point);
    }

    public static GraphicsPath Round(Rectangle r, int rad)
    {
        GraphicsPath p = new GraphicsPath();
        int d = rad * 2;
        if (d <= 0) { p.AddRectangle(r); return p; }
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    public static string Fit(Graphics g, string s, Font f, float maxW)
    {
        if (string.IsNullOrEmpty(s)) return "";
        if (g.MeasureString(s, f).Width <= maxW) return s;
        string t = s;
        while (t.Length > 1 && g.MeasureString(t + "…", f).Width > maxW) t = t.Substring(0, t.Length - 1);
        return t + "…";
    }
}

/// <summary>安装核心:解出内嵌 NSIS 载荷并静默执行,再按用户选择落快捷方式。</summary>
static class Core
{
    public static string PayloadName = "tongzip-setup-payload.exe";

    public static string ExtractPayload()
    {
        Assembly asm = Assembly.GetExecutingAssembly();
        Stream s = null;
        string[] names = asm.GetManifestResourceNames();
        for (int i = 0; i < names.Length; i++)
        {
            if (names[i].EndsWith(PayloadName, StringComparison.OrdinalIgnoreCase)) { s = asm.GetManifestResourceStream(names[i]); break; }
        }
        if (s == null) throw new InvalidOperationException("安装载荷缺失(资源未嵌入)");
        string dir = Path.Combine(Path.GetTempPath(), "tz-setup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
        Directory.CreateDirectory(dir);
        string exe = Path.Combine(dir, "TongZip.Setup.exe");
        using (s)
        using (FileStream f = File.Create(exe))
        {
            byte[] buf = new byte[81920];
            int n;
            while ((n = s.Read(buf, 0, buf.Length)) > 0) f.Write(buf, 0, n);
        }
        return exe;
    }

    public static int RunPayload(string payload, bool updated, Action<string> onStage)
    {
        string args = updated ? "/S --updated" : "/S";
        if (onStage != null) onStage("正在释放程序文件…");
        ProcessStartInfo psi = new ProcessStartInfo(payload, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WorkingDirectory = Path.GetDirectoryName(payload);
        using (Process p = Process.Start(psi))
        {
            while (!p.HasExited)
            {
                if (onStage != null) onStage("正在写入文件与注册表…");
                Thread.Sleep(400);
            }
            if (onStage != null && p.ExitCode == 0) onStage("正在完成安装…");
            return p.ExitCode;
        }
    }

    public static string InstallDir()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "TongZip");
    }

    public static void MakeShortcut(string lnkPath)
    {
        string exe = Path.Combine(InstallDir(), "TongZip.exe");
        if (!File.Exists(exe)) return;
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        if (t == null) return;
        object sh = Activator.CreateInstance(t);
        object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnkPath });
        Type lt = lnk.GetType();
        lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { exe });
        lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { InstallDir() });
        lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { exe + ",0" });
        lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "TongZip 压缩包管理器" });
        lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
    }

    public static void CreateShortcuts(bool desktop, bool startMenu)
    {
        if (desktop)
        {
            string d = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            if (!string.IsNullOrEmpty(d)) MakeShortcut(Path.Combine(d, "TongZip.lnk"));
        }
        if (startMenu)
        {
            string s = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            if (!string.IsNullOrEmpty(s)) MakeShortcut(Path.Combine(s, "TongZip.lnk"));
        }
    }

    /// <summary>静默安装(供 /S 与自动更新调用)。返回退出码:0 成功。</summary>
    public static int Silent(bool updated)
    {
        string payload = null;
        try
        {
            payload = ExtractPayload();
            int rc = RunPayload(payload, updated, null);
            if (rc != 0) return rc;
            if (!updated) CreateShortcuts(true, false);
            return 0;
        }
        catch { return 1; }
        finally
        {
            try { if (payload != null) Directory.Delete(Path.GetDirectoryName(payload), true); } catch { }
        }
    }
}

class InstallerForm : Form
{
    enum Page { Welcome, Progress, Done, Error }

    const int W = 720, H = 520;
    const int SIDEBAR = 248;
    const int PAD = 36;
    const int CONTENT_X = SIDEBAR + PAD;              // 284
    const int CONTENT_W = W - CONTENT_X - PAD;        // 400
    const string AppVersion = "1.0.0";

    /* 2 倍超采样:内部按 1440×1040 绘制再缩回窗口。GDI+ 在 1 倍像素下字体和圆角边缘明显发虚,
       放大一档绘制是 WinForms 能做到的最接近网页的细腻度 */
    const int SS = 2;

    float uiScale = 1f;
    Bitmap frame;

    Page page = Page.Welcome;
    bool agree = false;
    bool toDesktop = true;
    bool toStartMenu = false;   // 按需求:开始菜单默认不勾
    bool runAfter = true;
    bool hoverInstall, hoverClose, hoverFinish, hoverAgree, hoverOpenDir;
    bool hoverOpt1, hoverOpt2, hoverRunAfter;
    string stageText = "正在准备…";
    string errorText = "";
    int stageIndex = 0;
    float percent = 0f;
    Bitmap logo;
    System.Windows.Forms.Timer tick;

    Rectangle rClose, rInstall, rAgree, rOpt1, rOpt2, rRunAfter, rFinish, rOpenDir;

    public InstallerForm()
    {
        try
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) uiScale = Math.Max(1f, Math.Min(2f, g.DpiX / 96f));
        }
        catch { uiScale = 1f; }

        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size((int)Math.Round(W * uiScale), (int)Math.Round(H * uiScale));
        DoubleBuffered = true;
        BackColor = Color.White;
        Text = "TongZip 安装向导";
        KeyPreview = true;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"))
        {
            if (s != null) logo = new Bitmap(s);
        }
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        BuildLayout();
        tick = new System.Windows.Forms.Timer();
        tick.Interval = 33;
        tick.Tick += delegate
        {
            if (page != Page.Progress) return;
            if (percent < 88f) percent += (88f - percent) * 0.055f + 0.12f;
            if (percent > 88f) percent = 88f;
            Invalidate();
        };
        tick.Start();
    }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            cp.ClassStyle |= 0x00020000; // CS_DROPSHADOW
            return cp;
        }
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        /* 句柄就绪后才裁剪圆角(构造函数里设会因 GetHrgn 失败打断初始化) */
        try
        {
            int d = (int)Math.Round(32 * uiScale);
            using (Region r = Region.FromHrgn(Native.CreateRoundRectRgn(0, 0, ClientSize.Width + 1, ClientSize.Height + 1, d, d)))
                Region = r;
        }
        catch { }
    }

    void BuildLayout()
    {
        rClose = new Rectangle(W - 44, 14, 28, 28);
        rInstall = new Rectangle(CONTENT_X, 446, CONTENT_W, 46);
        rOpt1 = new Rectangle(CONTENT_X, 146, CONTENT_W, 64);
        rOpt2 = new Rectangle(CONTENT_X, 218, CONTENT_W, 64);
        rAgree = new Rectangle(CONTENT_X, 328, CONTENT_W, 24);
        rRunAfter = new Rectangle(CONTENT_X + 100, 316, 200, 24);
        rFinish = new Rectangle(CONTENT_X + (CONTENT_W - 160) / 2, 414, 160, 46);
        rOpenDir = new Rectangle(CONTENT_X + (CONTENT_W - 160) / 2, 278, 160, 22);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        int fw = (int)Math.Ceiling(W * uiScale * SS);
        int fh = (int)Math.Ceiling(H * uiScale * SS);
        if (frame == null || frame.Width != fw || frame.Height != fh)
        {
            if (frame != null) frame.Dispose();
            frame = new Bitmap(fw, fh, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        }
        using (Graphics g = Graphics.FromImage(frame))
        {
            g.Clear(Color.White);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.ScaleTransform(SS * uiScale, SS * uiScale);
            PaintShell(g);
            if (page == Page.Welcome) PaintWelcome(g);
            else if (page == Page.Progress) PaintProgress(g);
            else if (page == Page.Done) PaintDone(g);
            else PaintError(g);
            PaintClose(g);
            PaintBorder(g);
        }
        e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
        e.Graphics.DrawImage(frame, new Rectangle(0, 0, ClientSize.Width, ClientSize.Height));
    }

    protected override void OnPaintBackground(PaintEventArgs e) { /* 全部自绘,不刷底色 */ }

    // ---------- 外壳 ----------

    void PaintShell(Graphics g)
    {
        Rectangle full = new Rectangle(0, 0, W, H);
        using (GraphicsPath bgp = C.Round(full, 16))
        using (SolidBrush b = new SolidBrush(Color.White))
            g.FillPath(b, bgp);

        Rectangle side = new Rectangle(0, 0, SIDEBAR, H);
        GraphicsState st = g.Save();
        using (GraphicsPath clip = C.Round(full, 16)) g.SetClip(clip);
        using (LinearGradientBrush bg = new LinearGradientBrush(side, C.SideTop, C.SideBottom, 90f))
            g.FillRectangle(bg, side);

        // 左下角低饱和光晕,给浅色栏一点层次(不抢文字)
        using (SolidBrush b = new SolidBrush(Color.FromArgb(70, 0xDE, 0xD2, 0xFB)))
            g.FillEllipse(b, -86, H - 206, 250, 250);
        using (SolidBrush b = new SolidBrush(Color.FromArgb(52, 0xCF, 0xBF, 0xF8)))
            g.FillEllipse(b, 96, H - 132, 190, 190);
        g.Restore(st);

        // 右侧顶部极淡的光晕,避免纯白过冷
        st = g.Save();
        using (GraphicsPath clip = C.Round(full, 16)) g.SetClip(clip);
        using (SolidBrush b = new SolidBrush(Color.FromArgb(26, 0xEA, 0xE3, 0xFD)))
            g.FillEllipse(b, W - 170, -130, 300, 300);
        g.Restore(st);

        using (Pen p = new Pen(C.Line, 1f))
            g.DrawLine(p, SIDEBAR, 0, SIDEBAR, H);

        PaintSidebar(g);
    }

    void PaintSidebar(Graphics g)
    {
        Rectangle logoR = new Rectangle(28, 34, 56, 56);
        using (GraphicsPath sh = C.Round(new Rectangle(logoR.X, logoR.Y + 3, logoR.Width, logoR.Height), 13))
        using (SolidBrush sb = new SolidBrush(Color.FromArgb(26, 0x2B, 0x18, 0x63)))
            g.FillPath(sb, sh);
        if (logo != null)
        {
            GraphicsState ls = g.Save();
            using (GraphicsPath lp = C.Round(logoR, 13)) g.SetClip(lp);
            g.DrawImage(logo, logoR);
            g.Restore(ls);
        }
        using (GraphicsPath lp = C.Round(logoR, 13))
        using (Pen p = new Pen(Color.FromArgb(30, 0x2B, 0x18, 0x63), 1f))
            g.DrawPath(p, lp);

        using (Font f = C.F(22, true))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0x22, 0x1C, 0x3F)))
            g.DrawString("TongZip", f, b, 27, 104);
        using (Font f = C.F(8.8f, false))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0x7A, 0x73, 0x95)))
            g.DrawString("更快 · 更安全 · 更简单", f, b, 29, 146);

        using (Pen p = new Pen(Color.FromArgb(0xE4, 0xDE, 0xF5), 1f))
            g.DrawLine(p, 28, 176, SIDEBAR - 28, 176);

        PaintFeature(g, 28, 198, 0, "全格式支持", "7z · ZIP · RAR · TAR");
        PaintFeature(g, 28, 246, 1, "系统深度集成", "右键菜单与文件关联");
        PaintFeature(g, 28, 294, 2, "安全可靠", "加密 · 分卷 · 完整性校验");

        using (Font f = C.F(8.2f, false))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xA2, 0x9B, 0xB8)))
        {
            g.DrawString("版本 " + AppVersion, f, b, 28, H - 54);
            using (Font f2 = C.F(7.8f, false))
            using (SolidBrush b2 = new SolidBrush(Color.FromArgb(0xB2, 0xAC, 0xC6)))
                g.DrawString("Windows 10 / 11 · 64 位", f2, b2, 28, H - 34);
        }
    }

    void PaintFeature(Graphics g, int x, int y, int kind, string title, string desc)
    {
        Rectangle tile = new Rectangle(x, y, 28, 28);
        using (GraphicsPath p = C.Round(tile, 8))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xFA, 0xF8, 0xFF)))
            g.FillPath(b, p);
        using (GraphicsPath p = C.Round(tile, 8))
        using (Pen pen = new Pen(Color.FromArgb(0xE9, 0xE2, 0xFB), 1f))
            g.DrawPath(pen, p);

        using (Pen pen = new Pen(C.Brand, 1.5f))
        {
            pen.StartCap = LineCap.Round;
            pen.EndCap = LineCap.Round;
            pen.LineJoin = LineJoin.Round;
            int cx = x + 14, cy = y + 14;
            if (kind == 0)
            {
                g.DrawRectangle(pen, cx - 6, cy - 4, 12, 9);
                g.DrawLine(pen, cx - 6, cy - 1, cx + 6, cy - 1);
                g.DrawLine(pen, cx - 2, cy + 5, cx - 2, cy + 7);
                g.DrawLine(pen, cx + 2, cy + 5, cx + 2, cy + 7);
            }
            else if (kind == 1)
            {
                g.DrawRectangle(pen, cx - 7, cy - 5, 14, 10);
                g.DrawLine(pen, cx - 4, cy - 2, cx + 4, cy - 2);
                g.DrawLine(pen, cx - 4, cy + 1, cx + 1, cy + 1);
            }
            else
            {
                GraphicsPath sh = new GraphicsPath();
                sh.AddLine(cx, cy - 7, cx + 6, cy - 4);
                sh.AddLine(cx + 6, cy - 4, cx + 6, cy + 1);
                sh.AddLine(cx + 6, cy + 1, cx + 3, cy + 5);
                sh.AddLine(cx + 3, cy + 5, cx, cy + 7);
                sh.AddLine(cx, cy + 7, cx - 3, cy + 5);
                sh.AddLine(cx - 3, cy + 5, cx - 6, cy + 1);
                sh.AddLine(cx - 6, cy + 1, cx - 6, cy - 4);
                sh.AddLine(cx - 6, cy - 4, cx, cy - 7);
                g.DrawPath(pen, sh);
                g.DrawLine(pen, cx - 2, cy, cx, cy + 2);
                g.DrawLine(pen, cx, cy + 2, cx + 3, cy - 2);
            }
        }

        using (Font f = C.F(9.2f, true))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0x3B, 0x35, 0x55)))
            g.DrawString(title, f, b, x + 38, y - 1);
        using (Font f = C.F(7.8f, false))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0x8E, 0x88, 0xA6)))
            g.DrawString(C.Fit(g, desc, f, SIDEBAR - x - 46), f, b, x + 38, y + 15);
    }

    void PaintBorder(Graphics g)
    {
        using (GraphicsPath p = C.Round(new Rectangle(0, 0, W - 1, H - 1), 16))
        using (Pen pen = new Pen(Color.FromArgb(0xE3, 0xDF, 0xEE), 1f))
            g.DrawPath(pen, p);
    }

    void PaintClose(Graphics g)
    {
        bool disabled = page == Page.Progress;
        Color c = disabled ? Color.FromArgb(0xD4, 0xD0, 0xE2) : (hoverClose ? C.Ink : C.Sub);
        if (!disabled && hoverClose)
        {
            using (GraphicsPath p = C.Round(rClose, 7))
            using (SolidBrush b = new SolidBrush(Color.FromArgb(0xF4, 0xF2, 0xFA)))
                g.FillPath(b, p);
        }
        using (Pen p = new Pen(c, 1.5f))
        {
            p.StartCap = LineCap.Round;
            p.EndCap = LineCap.Round;
            int x1 = rClose.X + 10, y1 = rClose.Y + 10, x2 = rClose.Right - 10, y2 = rClose.Bottom - 10;
            g.DrawLine(p, x1, y1, x2, y2);
            g.DrawLine(p, x2, y1, x1, y2);
        }
    }

    // ---------- 欢迎页 ----------

    void PaintWelcome(Graphics g)
    {
        using (Font f = C.F(20, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("安装 TongZip", f, b, CONTENT_X, 48);
        using (Font f = C.F(9.8f, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
            g.DrawString("选择安装选项，然后开始安装。", f, b, CONTENT_X, 84);

        using (Font f = C.F(8.3f, true))
        using (SolidBrush b = new SolidBrush(C.Muted))
            g.DrawString("安装选项", f, b, CONTENT_X, 122);

        PaintOption(g, rOpt1, 0, toDesktop, hoverOpt1, "创建桌面快捷方式", "在桌面放置 TongZip 图标");
        PaintOption(g, rOpt2, 1, toStartMenu, hoverOpt2, "创建开始菜单快捷方式", "在开始菜单中显示 TongZip");

        using (Font f = C.F(8.3f, false))
        using (SolidBrush b = new SolidBrush(C.Muted))
            g.DrawString("其余系统集成可在安装完成后，于应用「设置」中调整。", f, b, CONTENT_X, 294);

        // 协议
        DrawCheck(g, new Rectangle(rAgree.X, rAgree.Y + 3, 18, 18), agree, hoverAgree);
        using (Font f = C.F(8.6f, false))
        {
            float x = rAgree.X + 26, y = rAgree.Y + 2;
            using (SolidBrush b = new SolidBrush(C.Ink2))
                g.DrawString("我已阅读并同意 ", f, b, x, y);
            x += g.MeasureString("我已阅读并同意 ", f).Width - 3;
            using (SolidBrush b = new SolidBrush(C.Brand))
                g.DrawString("《用户协议》", f, b, x, y);
            x += g.MeasureString("《用户协议》", f).Width - 2;
            using (SolidBrush b = new SolidBrush(C.Ink2))
                g.DrawString("和", f, b, x, y);
            x += g.MeasureString("和", f).Width + 1;
            using (SolidBrush b = new SolidBrush(C.Brand))
                g.DrawString("《隐私政策》", f, b, x, y);
        }

        PaintPathBox(g, new Rectangle(CONTENT_X, 376, CONTENT_W, 44));

        PaintButton(g, rInstall, "立即安装", agree, hoverInstall, false);
    }

    void PaintOption(Graphics g, Rectangle r, int kind, bool on, bool hover, string title, string desc)
    {
        using (GraphicsPath p = C.Round(r, 11))
        using (SolidBrush b = new SolidBrush(hover ? Color.FromArgb(0xFC, 0xFB, 0xFF) : Color.White))
            g.FillPath(b, p);
        using (GraphicsPath p = C.Round(r, 11))
        using (Pen pen = new Pen(hover ? Color.FromArgb(0xD3, 0xC9, 0xF5) : C.Line, 1f))
            g.DrawPath(pen, p);

        Rectangle tile = new Rectangle(r.X + 14, r.Y + 15, 34, 34);
        using (GraphicsPath p = C.Round(tile, 9))
        using (SolidBrush b = new SolidBrush(C.BrandSoft))
            g.FillPath(b, p);

        using (Pen pen = new Pen(C.Brand, 1.5f))
        {
            pen.StartCap = LineCap.Round;
            pen.EndCap = LineCap.Round;
            int cx = tile.X + 17, cy = tile.Y + 17;
            if (kind == 0)
            {
                g.DrawRectangle(pen, cx - 8, cy - 6, 16, 11);
                g.DrawLine(pen, cx - 4, cy + 5, cx - 4, cy + 8);
                g.DrawLine(pen, cx + 4, cy + 5, cx + 4, cy + 8);
                g.DrawLine(pen, cx - 7, cy + 8, cx + 7, cy + 8);
            }
            else
            {
                g.DrawRectangle(pen, cx - 8, cy - 8, 6, 6);
                g.DrawRectangle(pen, cx + 2, cy - 8, 6, 6);
                g.DrawRectangle(pen, cx - 8, cy + 2, 6, 6);
                g.DrawRectangle(pen, cx + 2, cy + 2, 6, 6);
            }
        }

        using (Font f = C.F(9.6f, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString(title, f, b, r.X + 60, r.Y + 13);
        using (Font f = C.F(8.2f, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
            g.DrawString(desc, f, b, r.X + 60, r.Y + 34);

        DrawCheck(g, new Rectangle(r.Right - 34, r.Y + 22, 20, 20), on, hover);
    }

    void PaintPathBox(Graphics g, Rectangle r)
    {
        using (GraphicsPath p = C.Round(r, 9))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xFA, 0xFA, 0xFC)))
            g.FillPath(b, p);
        using (GraphicsPath p = C.Round(r, 9))
        using (Pen pen = new Pen(C.LineSoft, 1f))
            g.DrawPath(pen, p);

        using (Pen pen = new Pen(Color.FromArgb(0x9A, 0x8F, 0xC0), 1.4f))
        {
            pen.StartCap = LineCap.Round;
            pen.EndCap = LineCap.Round;
            int x = r.X + 15, y = r.Y + 13;
            g.DrawRectangle(pen, x, y + 3, 15, 10);
            g.DrawLine(pen, x + 1, y + 3, x + 5, y - 1);
            g.DrawLine(pen, x + 5, y - 1, x + 11, y - 1);
            g.DrawLine(pen, x + 11, y - 1, x + 13, y + 3);
        }

        using (Font f = C.F(7.6f, false))
        using (SolidBrush b = new SolidBrush(C.Muted))
            g.DrawString("安装位置", f, b, r.X + 40, r.Y + 5);

        string path = Core.InstallDir();
        using (Font f = C.F(8.3f, false))
        using (SolidBrush b = new SolidBrush(C.Ink2))
            g.DrawString(C.Fit(g, path, f, r.Width - 52), f, b, r.X + 40, r.Y + 21);
    }

    // ---------- 进度页 ----------

    void PaintProgress(Graphics g)
    {
        using (Font f = C.F(20, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("正在安装", f, b, CONTENT_X, 52);
        using (Font f = C.F(9.8f, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
            g.DrawString(stageText, f, b, CONTENT_X, 90);

        int pct = (int)Math.Round(percent);
        if (pct > 100) pct = 100;
        using (Font f = C.F(10, true))
        using (SolidBrush b = new SolidBrush(C.Brand))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Far;
            g.DrawString(pct + "%", f, b, new RectangleF(CONTENT_X, 118, CONTENT_W, 20), sf);
            sf.Dispose();
        }

        Rectangle track = new Rectangle(CONTENT_X, 148, CONTENT_W, 8);
        using (GraphicsPath p = C.Round(track, 4))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xEF, 0xEC, 0xF8)))
            g.FillPath(b, p);

        int wpx = (int)(track.Width * Math.Min(100f, percent) / 100f);
        if (wpx > 6)
        {
            Rectangle fill = new Rectangle(track.X, track.Y, wpx, track.Height);
            using (GraphicsPath fp = C.Round(fill, 4))
            {
                using (LinearGradientBrush br = new LinearGradientBrush(fill, C.Brand, Color.FromArgb(0x8B, 0x6C, 0xF0), 0f))
                    g.FillPath(br, fp);

                // 流动高光,让等待过程不显得卡死
                GraphicsState st = g.Save();
                g.SetClip(fp);
                int sx = track.X - 40 + (int)((Environment.TickCount / 5) % (track.Width + 80));
                using (SolidBrush sb = new SolidBrush(Color.FromArgb(34, 255, 255, 255)))
                    g.FillRectangle(sb, sx, track.Y, 26, track.Height);
                g.Restore(st);
            }
        }

        string[] steps = new string[] { "释放安装包", "安装到本机", "创建快捷方式" };
        string[] descs = new string[] { "解压安装文件到临时目录", "写入程序文件与注册表", "完成最后的配置" };
        for (int i = 0; i < 3; i++)
        {
            int y = 196 + i * 46;
            bool done = i < stageIndex;
            bool active = i == stageIndex;

            Rectangle dot = new Rectangle(CONTENT_X, y + 1, 20, 20);
            if (done)
            {
                using (SolidBrush b = new SolidBrush(Color.FromArgb(0xE9, 0xF9, 0xF0)))
                    g.FillEllipse(b, dot);
                using (Pen p = new Pen(C.Ok, 1.8f))
                {
                    p.StartCap = LineCap.Round;
                    p.EndCap = LineCap.Round;
                    g.DrawLine(p, dot.X + 5, dot.Y + 10, dot.X + 9, dot.Y + 14);
                    g.DrawLine(p, dot.X + 9, dot.Y + 14, dot.X + 15, dot.Y + 6);
                }
            }
            else if (active)
            {
                using (SolidBrush b = new SolidBrush(C.BrandSoft))
                    g.FillEllipse(b, dot);
                float ang = (Environment.TickCount / 4) % 360;
                using (Pen p = new Pen(C.Brand, 1.8f))
                {
                    p.StartCap = LineCap.Round;
                    p.EndCap = LineCap.Round;
                    g.DrawArc(p, dot.X + 3, dot.Y + 3, 14, 14, ang, 100);
                }
            }
            else
            {
                using (Pen p = new Pen(Color.FromArgb(0xD8, 0xD3, 0xE8), 1.4f))
                    g.DrawEllipse(p, dot.X + 1, dot.Y + 1, 18, 18);
            }

            Color tc = active ? C.Ink : (done ? C.Ink2 : C.Muted);
            using (Font f = C.F(9.3f, active))
            using (SolidBrush b = new SolidBrush(tc))
                g.DrawString(steps[i], f, b, CONTENT_X + 34, y);
            using (Font f = C.F(7.9f, false))
            using (SolidBrush b = new SolidBrush(active ? C.Sub : C.Muted))
                g.DrawString(descs[i], f, b, CONTENT_X + 34, y + 16);
        }

        using (Font f = C.F(8.4f, false))
        using (SolidBrush b = new SolidBrush(C.Muted))
            g.DrawString("安装过程约需 10 秒，请勿关闭此窗口。", f, b, CONTENT_X, 342);
    }

    // ---------- 完成 / 失败 ----------

    void PaintDone(Graphics g)
    {
        int cx = CONTENT_X + CONTENT_W / 2;
        int cy = 112;
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xE9, 0xF9, 0xF0)))
            g.FillEllipse(b, cx - 32, cy - 32, 64, 64);
        using (Pen p = new Pen(C.Ok, 3.2f))
        {
            p.StartCap = LineCap.Round;
            p.EndCap = LineCap.Round;
            g.DrawLine(p, cx - 13, cy + 1, cx - 3, cy + 11);
            g.DrawLine(p, cx - 3, cy + 11, cx + 14, cy - 9);
        }

        CenterText(g, "安装完成", C.F(20, true), C.Ink, 160, 30);
        CenterText(g, "TongZip 已成功安装到你的电脑。", C.F(9.8f, false), C.Sub, 194, 22);

        Rectangle pill = new Rectangle(CONTENT_X + 20, 228, CONTENT_W - 40, 34);
        using (GraphicsPath p = C.Round(pill, 9))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xFA, 0xFA, 0xFC)))
            g.FillPath(b, p);
        using (GraphicsPath p = C.Round(pill, 9))
        using (Pen pen = new Pen(C.LineSoft, 1f))
            g.DrawPath(pen, p);
        using (Font f = C.F(8.2f, false))
        using (SolidBrush b = new SolidBrush(C.Ink2))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Center;
            sf.Trimming = StringTrimming.EllipsisPath;
            g.DrawString(Core.InstallDir(), f, b, pill, sf);
            sf.Dispose();
        }

        using (Font f = C.F(8.8f, false))
        using (SolidBrush b = new SolidBrush(hoverOpenDir ? C.BrandHover : C.Brand))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            g.DrawString("打开安装文件夹", f, b, rOpenDir, sf);
            sf.Dispose();
        }
        if (hoverOpenDir)
        {
            using (Pen p = new Pen(C.Brand, 1f))
                g.DrawLine(p, rOpenDir.X + 52, rOpenDir.Bottom - 2, rOpenDir.Right - 52, rOpenDir.Bottom - 2);
        }

        DrawCheck(g, new Rectangle(rRunAfter.X, rRunAfter.Y + 3, 18, 18), runAfter, hoverRunAfter);
        using (Font f = C.F(9.2f, false))
        using (SolidBrush b = new SolidBrush(C.Ink2))
            g.DrawString("立即运行 TongZip", f, b, rRunAfter.X + 26, rRunAfter.Y + 2);

        PaintButton(g, rFinish, "完成", true, hoverFinish, false);
    }

    void PaintError(Graphics g)
    {
        int cx = CONTENT_X + CONTENT_W / 2;
        int cy = 112;
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xFD, 0xEC, 0xEC)))
            g.FillEllipse(b, cx - 32, cy - 32, 64, 64);
        using (Pen p = new Pen(C.Bad, 3.2f))
        {
            p.StartCap = LineCap.Round;
            p.EndCap = LineCap.Round;
            g.DrawLine(p, cx - 12, cy - 12, cx + 12, cy + 12);
            g.DrawLine(p, cx + 12, cy - 12, cx - 12, cy + 12);
        }

        CenterText(g, "安装失败", C.F(20, true), C.Ink, 160, 30);
        using (Font f = C.F(9.2f, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Near;
            RectangleF box = new RectangleF(CONTENT_X + 20, 200, CONTENT_W - 40, 110);
            g.DrawString(errorText, f, b, box, sf);
            sf.Dispose();
        }

        PaintButton(g, rFinish, "关闭", true, hoverFinish, false);
    }

    void CenterText(Graphics g, string s, Font f, Color c, int y, int h)
    {
        using (f)
        using (SolidBrush b = new SolidBrush(c))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Center;
            g.DrawString(s, f, b, new RectangleF(CONTENT_X, y, CONTENT_W, h), sf);
            sf.Dispose();
        }
    }

    // ---------- 通用控件 ----------

    void PaintButton(Graphics g, Rectangle r, string text, bool enabled, bool hover, bool pressed)
    {
        if (enabled)
        {
            using (GraphicsPath sp = C.Round(new Rectangle(r.X, r.Y + 3, r.Width, r.Height), 10))
            using (SolidBrush sb = new SolidBrush(Color.FromArgb(26, 0x4B, 0x2B, 0xC4)))
                g.FillPath(sb, sp);
        }

        Color c1;
        if (!enabled) c1 = Color.FromArgb(0xE7, 0xE3, 0xF3);
        else if (pressed) c1 = C.BrandPress;
        else if (hover) c1 = C.BrandHover;
        else c1 = C.Brand;

        using (GraphicsPath p = C.Round(r, 10))
        using (SolidBrush b = new SolidBrush(c1))
            g.FillPath(b, p);

        using (Font f = C.F(11.5f, true))
        using (SolidBrush b = new SolidBrush(enabled ? Color.White : Color.FromArgb(0xA9, 0xA2, 0xC4)))
        {
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Center;
            g.DrawString(text, f, b, r, sf);
            sf.Dispose();
        }
    }

    void DrawCheck(Graphics g, Rectangle box, bool on, bool hover)
    {
        using (GraphicsPath p = C.Round(box, 5))
        {
            if (on)
            {
                using (SolidBrush br = new SolidBrush(C.Brand))
                    g.FillPath(br, p);
            }
            else
            {
                using (SolidBrush br = new SolidBrush(Color.White)) g.FillPath(br, p);
                using (Pen pen = new Pen(hover ? Color.FromArgb(0xB9, 0xAC, 0xEC) : Color.FromArgb(0xD4, 0xD4, 0xD8), 1.2f))
                    g.DrawPath(pen, p);
            }
        }
        if (on)
        {
            using (Pen pen = new Pen(Color.White, 1.9f))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                g.DrawLine(pen, box.X + 5, box.Y + 10, box.X + 9, box.Y + 14);
                g.DrawLine(pen, box.X + 9, box.Y + 14, box.X + 15, box.Y + 6);
            }
        }
    }

    // ---------- 交互 ----------

    Point Logical(MouseEventArgs e)
    {
        return new Point((int)Math.Round(e.X / uiScale), (int)Math.Round(e.Y / uiScale));
    }

    bool In(Rectangle r, Point p) { return r.Contains(p); }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        Point p = Logical(e);
        bool closeOk = page != Page.Progress;
        bool a = page == Page.Welcome && In(rInstall, p) && agree;
        bool b = closeOk && In(rClose, p);
        bool d = (page == Page.Done || page == Page.Error) && In(rFinish, p);
        bool e1 = page == Page.Welcome && In(rOpt1, p);
        bool e2 = page == Page.Welcome && In(rOpt2, p);
        bool e4 = page == Page.Welcome && In(rAgree, p);
        bool e5 = page == Page.Done && In(rRunAfter, p);
        bool e6 = page == Page.Done && In(rOpenDir, p);

        if (a != hoverInstall || b != hoverClose || d != hoverFinish || e1 != hoverOpt1 || e2 != hoverOpt2
            || e4 != hoverAgree || e5 != hoverRunAfter || e6 != hoverOpenDir)
        {
            hoverInstall = a; hoverClose = b; hoverFinish = d;
            hoverOpt1 = e1; hoverOpt2 = e2; hoverAgree = e4; hoverRunAfter = e5; hoverOpenDir = e6;
            bool hand = a || b || d || e1 || e2 || e4 || e5 || e6;
            Cursor = hand ? Cursors.Hand : Cursors.Default;
            Invalidate();
        }
        base.OnMouseMove(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        Point p = Logical(e);
        /* 只有标题栏区域允许拖动窗口。若整窗都可拖,SendMessage(WM_NCLBUTTONDOWN) 会把
           鼠标捕获交给系统拖拽循环,后续 MouseUp 不再回到 WinForms,复选框/按钮全部点不动 */
        if (e.Button == MouseButtons.Left && p.Y < 52 && !In(rClose, p))
        {
            Native.ReleaseCapture();
            Native.SendMessage(Handle, 0x00A1, 0x0002, 0);
        }
        base.OnMouseDown(e);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        Point p = Logical(e);

        if (page != Page.Progress && In(rClose, p)) { Close(); return; }

        if (page == Page.Welcome)
        {
            if (In(rAgree, p)) { agree = !agree; Invalidate(); return; }
            if (In(rOpt1, p)) { toDesktop = !toDesktop; Invalidate(); return; }
            if (In(rOpt2, p)) { toStartMenu = !toStartMenu; Invalidate(); return; }
            if (In(rInstall, p) && agree) { BeginInstall(); return; }
        }
        else if (page == Page.Done)
        {
            if (In(rRunAfter, p)) { runAfter = !runAfter; Invalidate(); return; }
            if (In(rOpenDir, p)) { OpenInstallDir(); return; }
            if (In(rFinish, p)) { FinishAndClose(); return; }
        }
        else if (page == Page.Error)
        {
            if (In(rFinish, p)) { Close(); return; }
        }
        base.OnMouseUp(e);
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Escape && page != Page.Progress) { Close(); return; }
        if (e.KeyCode == Keys.Enter)
        {
            if (page == Page.Welcome && agree) { BeginInstall(); return; }
            if (page == Page.Done) { FinishAndClose(); return; }
            if (page == Page.Error) { Close(); return; }
        }
        base.OnKeyDown(e);
    }

    void OpenInstallDir()
    {
        try
        {
            string dir = Core.InstallDir();
            if (Directory.Exists(dir)) Process.Start(new ProcessStartInfo("explorer.exe", "\"" + dir + "\"") { UseShellExecute = true });
        }
        catch { }
    }

    void BeginInstall()
    {
        page = Page.Progress;
        percent = 6f;
        stageIndex = 0;
        stageText = "正在准备安装…";
        Invalidate();
        Dbg.W("BeginInstall desktop=" + toDesktop + " start=" + toStartMenu);
        Thread t = new Thread(delegate ()
        {
            string payload = null;
            int rc = 1;
            string err = "";
            try
            {
                payload = Core.ExtractPayload();
                Dbg.W("payload extracted: " + payload);
                SetStage("正在释放程序文件…");
                rc = Core.RunPayload(payload, false, SetStage);
                Dbg.W("payload exit=" + rc);
            }
            catch (Exception ex)
            {
                err = ex.Message;
                rc = -1;
                Dbg.W("install ex: " + ex);
            }
            finally
            {
                try { if (payload != null) Directory.Delete(Path.GetDirectoryName(payload), true); } catch { }
            }
            int final = rc;
            string ferr = err;
            try
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    Dbg.W("ui callback final=" + final);
                    if (final == 0)
                    {
                        /* 快捷方式走 WScript.Shell(STA COM),必须在 UI 线程执行:后台线程是 MTA,创建会失败 */
                        try { Core.CreateShortcuts(toDesktop, toStartMenu); Dbg.W("shortcuts done"); }
                        catch (Exception ex2) { Dbg.W("shortcut ex: " + ex2.Message); }
                        percent = 100f;
                        page = Page.Done;
                    }
                    else
                    {
                        errorText = string.IsNullOrEmpty(ferr) ? ("安装程序返回错误码 " + final + "。请关闭杀毒软件后重试。") : ferr;
                        page = Page.Error;
                    }
                    Invalidate();
                });
            }
            catch (Exception ex3) { Dbg.W("begininvoke ex: " + ex3.Message); }
        });
        t.IsBackground = true;
        t.Start();
    }

    void SetStage(string s)
    {
        try
        {
            BeginInvoke((MethodInvoker)delegate
            {
                stageText = s;
                if (s.IndexOf("释放") >= 0) stageIndex = 0;
                else if (s.IndexOf("写入") >= 0) stageIndex = 1;
                else if (s.IndexOf("完成") >= 0) stageIndex = 2;
                Invalidate();
            });
        }
        catch { }
    }

    void FinishAndClose()
    {
        if (runAfter)
        {
            try
            {
                string exe = Path.Combine(Core.InstallDir(), "TongZip.exe");
                if (File.Exists(exe)) Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true });
            }
            catch { }
        }
        Close();
    }
}

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        bool silent = false, updated = false;
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i].ToLowerInvariant();
            if (a == "/s" || a == "-s" || a == "/silent") silent = true;
            if (a == "--updated" || a == "/updated") { updated = true; silent = true; }
        }
        if (silent) return Core.Silent(updated);

        Application.ThreadException += delegate (object s, ThreadExceptionEventArgs ev) { Dbg.W("ui ex: " + ev.Exception); };
        AppDomain.CurrentDomain.UnhandledException += delegate (object s, UnhandledExceptionEventArgs ev) { Dbg.W("domain ex: " + ev.ExceptionObject); };
        Dbg.W("shell start args=" + string.Join(" ", args));

        try { Native.SetProcessDPIAware(); } catch { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { Application.Run(new InstallerForm()); }
        catch (Exception ex) { Dbg.W("run ex: " + ex); return 1; }
        Dbg.W("shell exit");
        return 0;
    }
}
