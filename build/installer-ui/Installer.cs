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
    public static readonly Color Ink = Color.FromArgb(0x1E, 0x1A, 0x3C);
    public static readonly Color Sub = Color.FromArgb(0x75, 0x71, 0x8C);
    public static readonly Color Desc = Color.FromArgb(0x8B, 0x88, 0x9E);
    public static readonly Color Brand = Color.FromArgb(0x5A, 0x36, 0xDE);
    public static readonly Color BrandHi = Color.FromArgb(0x7B, 0x5C, 0xE8);
    public static readonly Color BrandDim = Color.FromArgb(0xEE, 0xEA, 0xFD);
    public static readonly Color Line = Color.FromArgb(0xE9, 0xE6, 0xF5);
    public static readonly Color CardBg = Color.FromArgb(0xFB, 0xFA, 0xFE);
    public static readonly Color Ok = Color.FromArgb(0x22, 0xA0, 0x6B);
    public static readonly Color Bad = Color.FromArgb(0xD9, 0x3A, 0x4E);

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

    const int W = 620, H = 560;
    /* 2 倍超采样:内部按 1240×1120 绘制再缩回窗口。GDI+ 在 1 倍像素下字体和圆角边缘明显发虚,
       放大一档绘制是 WinForms 能做到的最接近网页的细腻度 */
    const int SS = 2;
    Bitmap frame;

    Page page = Page.Welcome;
    bool agree = false;
    bool showShortcuts = false;
    bool toDesktop = true;
    bool toStartMenu = false;   // 按需求:开始菜单默认不勾
    bool runAfter = true;
    bool hoverInstall, hoverClose, hoverFinish, hoverToggle;
    string stageText = "正在准备…";
    string errorText = "";
    int fakePercent = 0;
    bool installing = false;
    Bitmap logo;
    System.Windows.Forms.Timer tick;

    Rectangle rInstall, rAgree, rClose, rToggle, rDesktop, rStartMenu, rFinish, rRunAfter;
    Rectangle rCard1, rCard2;

    public InstallerForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(W, H);
        DoubleBuffered = true;
        BackColor = Color.White;
        Text = "TongZip 安装向导";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"))
        {
            if (s != null) logo = new Bitmap(s);
        }
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        Layout();
        tick = new System.Windows.Forms.Timer();
        tick.Interval = 120;
        tick.Tick += delegate
        {
            if (page != Page.Progress) return;
            if (fakePercent < 88) fakePercent += (88 - fakePercent) / 22 + 1;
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
            using (Region r = Region.FromHrgn(Native.CreateRoundRectRgn(0, 0, W + 1, H + 1, 28, 28)))
                Region = r;
        }
        catch { }
    }

    void Layout()
    {
        rClose = new Rectangle(W - 46, 12, 30, 30);
        rInstall = new Rectangle(36, 216, 300, 46);
        rAgree = new Rectangle(36, 282, 330, 22);
        rCard1 = new Rectangle(28, 322, 272, 78);
        rCard2 = new Rectangle(320, 322, 272, 78);
        rToggle = new Rectangle(36, 418, 300, 24);
        rDesktop = new Rectangle(60, 448, 300, 22);
        rStartMenu = new Rectangle(60, 474, 300, 22);
        rFinish = new Rectangle(36, 470, 180, 44);
        rRunAfter = new Rectangle(36, 424, 300, 22);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (frame == null) frame = new Bitmap(W * SS, H * SS, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        using (Graphics g = Graphics.FromImage(frame))
        {
            g.Clear(Color.White);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.ScaleTransform(SS, SS);
            PaintShell(g);
            if (page == Page.Welcome) PaintWelcome(g);
            else if (page == Page.Progress) PaintProgress(g);
            else if (page == Page.Done) PaintDone(g);
            else PaintError(g);
            PaintClose(g);
        }
        e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
        e.Graphics.DrawImage(frame, new Rectangle(0, 0, W, H));
    }

    protected override void OnPaintBackground(PaintEventArgs e) { /* 全部自绘,不刷底色 */ }

    void PaintShell(Graphics g)
    {
        Rectangle full = new Rectangle(0, 0, W, H);
        /* 背景做成圆角矩形,与窗口 Region 一致,避免边缘露出直角白块 */
        using (GraphicsPath bgp = C.Round(full, 14))
        using (LinearGradientBrush bg = new LinearGradientBrush(full, Color.White, Color.FromArgb(0xF6, 0xF4, 0xFD), 45f))
            g.FillPath(bg, bgp);

        // 右上装饰:三块淡紫圆角,模拟图一的抽象几何
        GraphicsState st = g.Save();
        g.TranslateTransform(560, 40);
        g.RotateTransform(28);
        FillRound(g, new Rectangle(-80, -40, 230, 230), 30, Color.FromArgb(0xFA, 0xF8, 0xFF));
        FillRound(g, new Rectangle(10, 70, 190, 190), 26, Color.FromArgb(0xF1, 0xEC, 0xFE));
        FillRound(g, new Rectangle(70, 150, 150, 150), 20, Color.FromArgb(0xE7, 0xE0, 0xFD));
        g.Restore(st);

        // 标题栏:小 logo + 名称
        if (logo != null) g.DrawImage(logo, new Rectangle(20, 12, 22, 22));
        using (Font f = C.F(10.5f, true))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0x3A, 0x36, 0x52)))
            g.DrawString("TongZip 安装向导", f, b, 50, 15);
    }

    void PaintClose(Graphics g)
    {
        Color c = hoverClose ? C.Ink : C.Sub;
        using (Pen p = new Pen(c, 1.6f))
        {
            g.DrawLine(p, rClose.X + 11, rClose.Y + 11, rClose.Right - 11, rClose.Bottom - 11);
            g.DrawLine(p, rClose.Right - 11, rClose.Y + 11, rClose.X + 11, rClose.Bottom - 11);
        }
    }

    void PaintWelcome(Graphics g)
    {
        if (logo != null) g.DrawImage(logo, new Rectangle(36, 66, 76, 76));

        using (Font f = C.F(30, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("TongZip", f, b, 128, 66);
        using (Font f = C.F(13.5f, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
            g.DrawString("更快 · 更安全 · 更简单", f, b, 131, 122);
        using (Font f = C.F(11.5f, false))
        using (SolidBrush b = new SolidBrush(C.Desc))
            g.DrawString("专业的压缩与解压工具，支持多种格式，轻松处理你的文件。", f, b, 36, 172);

        // 立即安装按钮
        bool enabled = agree;
        Color c1 = enabled ? C.Brand : Color.FromArgb(0xD6, 0xD3, 0xE4);
        Color c2 = enabled ? C.BrandHi : Color.FromArgb(0xE2, 0xE0, 0xEC);
        using (GraphicsPath p = C.Round(rInstall, 10))
        using (LinearGradientBrush br = new LinearGradientBrush(rInstall, c1, c2, 0f))
            g.FillPath(br, p);
        if (enabled && hoverInstall)
        {
            using (GraphicsPath p = C.Round(rInstall, 10))
            using (SolidBrush br = new SolidBrush(Color.FromArgb(24, 255, 255, 255)))
                g.FillPath(br, p);
        }
        using (Font f = C.F(13, true))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Center;
            g.DrawString("立即安装", f, Brushes.White, rInstall, sf);
        }

        // 协议勾选
        DrawCheck(g, rAgree, agree);
        using (Font f = C.F(10, false))
        {
            float x = rAgree.X + 28;
            float y = rAgree.Y + 1;
            using (SolidBrush b = new SolidBrush(C.Ink))
                g.DrawString("我已阅读并同意 ", f, b, x, y);
            x += g.MeasureString("我已阅读并同意 ", f).Width - 4;
            using (SolidBrush b = new SolidBrush(C.Brand))
                g.DrawString("用户协议", f, b, x, y);
            x += g.MeasureString("用户协议", f).Width - 2;
            using (SolidBrush b = new SolidBrush(C.Ink))
                g.DrawString(" 和 ", f, b, x, y);
            x += g.MeasureString(" 和 ", f).Width - 2;
            using (SolidBrush b = new SolidBrush(C.Brand))
                g.DrawString("隐私政策", f, b, x, y);
        }

        PaintCard(g, rCard1, "默认程序", "安装后设为常见压缩文件的", "默认打开程序。", 0);
        PaintCard(g, rCard2, "右键菜单", "在文件和文件夹右键菜单提供", "压缩、解压等快捷操作。", 1);

        // 「创建快捷方式」折叠区
        using (Pen p = new Pen(C.Brand, 1.6f))
        {
            g.DrawEllipse(p, rToggle.X, rToggle.Y + 4, 8, 8);
            g.DrawEllipse(p, rToggle.X + 8, rToggle.Y + 10, 8, 8);
            g.DrawLine(p, rToggle.X + 8, rToggle.Y + 10, rToggle.X + 11, rToggle.Y + 8);
        }
        using (Font f = C.F(10.5f, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("创建快捷方式", f, b, rToggle.X + 26, rToggle.Y + 1);
        // 展开箭头
        using (Pen p = new Pen(hoverToggle ? C.Brand : C.Sub, 1.8f))
        {
            int ax = W - 60, ay = rToggle.Y + 9;
            if (showShortcuts)
            {
                g.DrawLine(p, ax, ay + 5, ax + 5, ay);
                g.DrawLine(p, ax + 5, ay, ax + 10, ay + 5);
            }
            else
            {
                g.DrawLine(p, ax, ay, ax + 5, ay + 5);
                g.DrawLine(p, ax + 5, ay + 5, ax + 10, ay);
            }
        }
        if (showShortcuts)
        {
            DrawCheck(g, rDesktop, toDesktop);
            DrawCheck(g, rStartMenu, toStartMenu);
            using (Font f = C.F(10, false))
            using (SolidBrush b = new SolidBrush(C.Ink))
            {
                g.DrawString("在桌面创建快捷方式", f, b, rDesktop.X + 28, rDesktop.Y + 1);
                g.DrawString("在开始菜单创建快捷方式", f, b, rStartMenu.X + 28, rStartMenu.Y + 1);
            }
        }

        using (Font f = C.F(9, false))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xB4, 0xB1, 0xC4)))
            g.DrawString("版本 1.0.0", f, b, 36, H - 40);
    }

    void PaintCard(Graphics g, Rectangle r, string title, string l1, string l2, int kind)
    {
        using (GraphicsPath p = C.Round(r, 12))
        using (SolidBrush b = new SolidBrush(C.CardBg))
            g.FillPath(b, p);
        using (GraphicsPath p = C.Round(r, 12))
        using (Pen pen = new Pen(C.Line, 1f))
            g.DrawPath(pen, p);
        using (SolidBrush b = new SolidBrush(C.BrandDim))
            g.FillEllipse(b, r.X + 16, r.Y + 16, 34, 34);
        using (Pen pen = new Pen(C.Brand, 1.6f))
        {
            if (kind == 0)
            {
                g.DrawRectangle(pen, r.X + 27, r.Y + 27, 14, 10);
                g.DrawLine(pen, r.X + 32, r.Y + 37, r.X + 32, r.Y + 42);
                g.DrawLine(pen, r.X + 29, r.Y + 42, r.X + 36, r.Y + 42);
            }
            else
            {
                g.DrawRectangle(pen, r.X + 26, r.Y + 25, 14, 15);
                g.DrawLine(pen, r.X + 30, r.Y + 30, r.X + 36, r.Y + 30);
                g.DrawLine(pen, r.X + 30, r.Y + 34, r.X + 34, r.Y + 34);
            }
        }
        using (Font f = C.F(10.5f, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString(title, f, b, r.X + 62, r.Y + 16);
        using (Font f = C.F(8.5f, false))
        using (SolidBrush b = new SolidBrush(C.Desc))
        {
            g.DrawString(l1, f, b, r.X + 62, r.Y + 40);
            g.DrawString(l2, f, b, r.X + 62, r.Y + 56);
        }
    }

    void DrawCheck(Graphics g, Rectangle r, bool on)
    {
        Rectangle box = new Rectangle(r.X, r.Y + 1, 18, 18);
        using (GraphicsPath p = C.Round(box, 5))
        {
            if (on)
            {
                using (LinearGradientBrush br = new LinearGradientBrush(box, C.Brand, C.BrandHi, 45f))
                    g.FillPath(br, p);
            }
            else
            {
                using (SolidBrush br = new SolidBrush(Color.White)) g.FillPath(br, p);
                using (Pen pen = new Pen(Color.FromArgb(0xCF, 0xCB, 0xDE), 1.2f)) g.DrawPath(pen, p);
            }
        }
        if (on)
        {
            using (Pen pen = new Pen(Color.White, 2f))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                g.DrawLine(pen, box.X + 5, box.Y + 9, box.X + 8, box.Y + 12);
                g.DrawLine(pen, box.X + 8, box.Y + 12, box.X + 13, box.Y + 6);
            }
        }
    }

    void PaintProgress(Graphics g)
    {
        if (logo != null) g.DrawImage(logo, new Rectangle(36, 66, 76, 76));
        using (Font f = C.F(24, true))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("正在安装", f, b, 128, 74);
        using (Font f = C.F(11, false))
        using (SolidBrush b = new SolidBrush(C.Sub))
            g.DrawString(stageText, f, b, 130, 118);

        Rectangle track = new Rectangle(36, 300, W - 72, 10);
        using (GraphicsPath p = C.Round(track, 5))
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xEC, 0xE9, 0xF8)))
            g.FillPath(b, p);
        int wpx = (int)(track.Width * Math.Min(100, fakePercent) / 100.0);
        if (wpx > 4)
        {
            Rectangle fill = new Rectangle(track.X, track.Y, wpx, track.Height);
            using (GraphicsPath p = C.Round(fill, 5))
            using (LinearGradientBrush br = new LinearGradientBrush(fill, C.Brand, C.BrandHi, 0f))
                g.FillPath(br, p);
        }
        using (Font f = C.F(9.5f, false))
        using (SolidBrush b = new SolidBrush(C.Desc))
        {
            g.DrawString("请稍候，安装过程中请不要关闭此窗口。", f, b, 36, 330);
            string pct = Math.Min(100, fakePercent) + "%";
            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Far;
            g.DrawString(pct, f, b, new RectangleF(36, 330, W - 72, 20), sf);
            sf.Dispose();
        }
    }

    void PaintDone(Graphics g)
    {
        int cx = W / 2, cy = 150;
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xE8, 0xF7, 0xEF)))
            g.FillEllipse(b, cx - 44, cy - 44, 88, 88);
        using (Pen p = new Pen(C.Ok, 4f))
        {
            p.StartCap = LineCap.Round; p.EndCap = LineCap.Round;
            g.DrawLine(p, cx - 18, cy + 2, cx - 4, cy + 16);
            g.DrawLine(p, cx - 4, cy + 16, cx + 20, cy - 12);
        }
        using (Font f = C.F(20, true))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center;
            using (SolidBrush b = new SolidBrush(C.Ink))
                g.DrawString("安装完成", f, b, new RectangleF(0, 218, W, 34), sf);
            sf.Dispose();
        }
        using (Font f = C.F(10.5f, false))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center;
            using (SolidBrush b = new SolidBrush(C.Sub))
                g.DrawString("TongZip 已成功安装到你的电脑。", f, b, new RectangleF(0, 256, W, 22), sf);
            sf.Dispose();
        }
        DrawCheck(g, rRunAfter, runAfter);
        using (Font f = C.F(10, false))
        using (SolidBrush b = new SolidBrush(C.Ink))
            g.DrawString("立即运行 TongZip", f, b, rRunAfter.X + 28, rRunAfter.Y + 1);

        Color c1 = hoverFinish ? C.BrandHi : C.Brand;
        using (GraphicsPath p = C.Round(rFinish, 10))
        using (LinearGradientBrush br = new LinearGradientBrush(rFinish, c1, C.BrandHi, 0f))
            g.FillPath(br, p);
        using (Font f = C.F(12, true))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
            g.DrawString("完成", f, Brushes.White, rFinish, sf);
            sf.Dispose();
        }
    }

    void PaintError(Graphics g)
    {
        int cx = W / 2, cy = 150;
        using (SolidBrush b = new SolidBrush(Color.FromArgb(0xFC, 0xEB, 0xED)))
            g.FillEllipse(b, cx - 44, cy - 44, 88, 88);
        using (Pen p = new Pen(C.Bad, 4f))
        {
            p.StartCap = LineCap.Round; p.EndCap = LineCap.Round;
            g.DrawLine(p, cx - 16, cy - 16, cx + 16, cy + 16);
            g.DrawLine(p, cx + 16, cy - 16, cx - 16, cy + 16);
        }
        using (Font f = C.F(20, true))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center;
            using (SolidBrush b = new SolidBrush(C.Ink))
                g.DrawString("安装失败", f, b, new RectangleF(0, 218, W, 34), sf);
            sf.Dispose();
        }
        using (Font f = C.F(10, false))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center;
            using (SolidBrush b = new SolidBrush(C.Desc))
                g.DrawString(errorText, f, b, new RectangleF(40, 258, W - 80, 60), sf);
            sf.Dispose();
        }
        Color c1 = hoverFinish ? C.BrandHi : C.Brand;
        using (GraphicsPath p = C.Round(rFinish, 10))
        using (LinearGradientBrush br = new LinearGradientBrush(rFinish, c1, C.BrandHi, 0f))
            g.FillPath(br, p);
        using (Font f = C.F(12, true))
        using (StringFormat sf = new StringFormat())
        {
            sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
            g.DrawString("关闭", f, Brushes.White, rFinish, sf);
            sf.Dispose();
        }
    }

    void FillRound(Graphics g, Rectangle r, int rad, Color color)
    {
        using (GraphicsPath p = C.Round(r, rad))
        using (SolidBrush b = new SolidBrush(color))
            g.FillPath(b, p);
    }

    // ---------- 交互 ----------

    protected override void OnMouseMove(MouseEventArgs e)
    {
        bool a = rInstall.Contains(e.Location), b = rClose.Contains(e.Location),
             c = rToggle.Contains(e.Location), d = (page == Page.Done || page == Page.Error) && rFinish.Contains(e.Location);
        if (a != hoverInstall || b != hoverClose || c != hoverToggle || d != hoverFinish)
        {
            hoverInstall = a; hoverClose = b; hoverToggle = c; hoverFinish = d;
            Cursor = (a && agree) || b || c || d ? Cursors.Hand : Cursors.Default;
            Invalidate();
        }
        base.OnMouseMove(e);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        /* 只有标题栏区域允许拖动窗口。若整窗都可拖,SendMessage(WM_NCLBUTTONDOWN) 会把
           鼠标捕获交给系统拖拽循环,后续 MouseUp 不再回到 WinForms,复选框/按钮全部点不动 */
        if (e.Button == MouseButtons.Left && e.Y < 44 && !rClose.Contains(e.Location))
        {
            Native.ReleaseCapture();
            Native.SendMessage(Handle, 0x00A1, 0x0002, 0);
        }
        base.OnMouseDown(e);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        Point p = e.Location;
        if (rClose.Contains(p)) { Close(); return; }

        if (page == Page.Welcome)
        {
            if (rAgree.Contains(p)) { agree = !agree; Invalidate(); return; }
            if (rToggle.Contains(p)) { showShortcuts = !showShortcuts; Invalidate(); return; }
            if (showShortcuts && rDesktop.Contains(p)) { toDesktop = !toDesktop; Invalidate(); return; }
            if (showShortcuts && rStartMenu.Contains(p)) { toStartMenu = !toStartMenu; Invalidate(); return; }
            if (rInstall.Contains(p) && agree) { BeginInstall(); return; }
        }
        else if (page == Page.Done)
        {
            if (rRunAfter.Contains(p)) { runAfter = !runAfter; Invalidate(); return; }
            if (rFinish.Contains(p)) { FinishAndClose(); return; }
        }
        else if (page == Page.Error)
        {
            if (rFinish.Contains(p)) { Close(); return; }
        }
        base.OnMouseUp(e);
    }

    void BeginInstall()
    {
        page = Page.Progress;
        installing = true;
        fakePercent = 6;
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
                    installing = false;
                    if (final == 0)
                    {
                        /* 快捷方式走 WScript.Shell(STA COM),必须在 UI 线程执行:后台线程是 MTA,创建会失败 */
                        try { Core.CreateShortcuts(toDesktop, toStartMenu); Dbg.W("shortcuts done"); }
                        catch (Exception ex2) { Dbg.W("shortcut ex: " + ex2.Message); }
                        fakePercent = 100;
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
        try { BeginInvoke((MethodInvoker)delegate { stageText = s; Invalidate(); }); }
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
