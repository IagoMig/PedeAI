using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace PedeAi.PrintBridge
{
    internal static class RawPrinterHelper
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
        public class DOCINFOA
        {
            [MarshalAs(UnmanagedType.LPStr)]
            public string pDocName;
            [MarshalAs(UnmanagedType.LPStr)]
            public string pOutputFile;
            [MarshalAs(UnmanagedType.LPStr)]
            public string pDataType;
        }

        [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

        [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool ClosePrinter(IntPtr hPrinter);

        [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

        [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool EndDocPrinter(IntPtr hPrinter);

        [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool StartPagePrinter(IntPtr hPrinter);

        [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool EndPagePrinter(IntPtr hPrinter);

        [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
        private static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

        public static bool SendBytesToPrinter(string printerName, byte[] bytes, string docName, out string error)
        {
            error = null;
            if (string.IsNullOrWhiteSpace(printerName))
            {
                error = "Nome da impressora vazio.";
                return false;
            }
            if (bytes == null || bytes.Length == 0)
            {
                error = "Arquivo ESC/POS vazio.";
                return false;
            }

            IntPtr hPrinter = IntPtr.Zero;
            IntPtr unmanagedBytes = IntPtr.Zero;
            bool docStarted = false;
            bool pageStarted = false;

            try
            {
                if (!OpenPrinter(printerName.Normalize(), out hPrinter, IntPtr.Zero))
                {
                    int winErr = Marshal.GetLastWin32Error();
                    error = string.Format("OpenPrinter falhou para '{0}' (Win32 error {1}).", printerName, winErr);
                    return false;
                }

                DOCINFOA di = new DOCINFOA();
                di.pDocName = string.IsNullOrEmpty(docName) ? "PedeAi ESC/POS Job" : docName;
                di.pDataType = "RAW";

                if (!StartDocPrinter(hPrinter, 1, di))
                {
                    int winErr = Marshal.GetLastWin32Error();
                    error = string.Format("StartDocPrinter falhou (Win32 error {0}).", winErr);
                    return false;
                }
                docStarted = true;

                if (!StartPagePrinter(hPrinter))
                {
                    int winErr = Marshal.GetLastWin32Error();
                    error = string.Format("StartPagePrinter falhou (Win32 error {0}).", winErr);
                    return false;
                }
                pageStarted = true;

                unmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
                Marshal.Copy(bytes, 0, unmanagedBytes, bytes.Length);

                int written = 0;
                if (!WritePrinter(hPrinter, unmanagedBytes, bytes.Length, out written))
                {
                    int winErr = Marshal.GetLastWin32Error();
                    error = string.Format("WritePrinter falhou (Win32 error {0}).", winErr);
                    return false;
                }

                if (written != bytes.Length)
                {
                    error = string.Format("Escrita incompleta no spooler: {0}/{1} bytes.", written, bytes.Length);
                    return false;
                }

                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
            finally
            {
                if (unmanagedBytes != IntPtr.Zero)
                {
                    Marshal.FreeCoTaskMem(unmanagedBytes);
                }
                if (pageStarted && hPrinter != IntPtr.Zero)
                {
                    EndPagePrinter(hPrinter);
                }
                if (docStarted && hPrinter != IntPtr.Zero)
                {
                    EndDocPrinter(hPrinter);
                }
                if (hPrinter != IntPtr.Zero)
                {
                    ClosePrinter(hPrinter);
                }
            }
        }

        public static string ListPrintersJson()
        {
            PrinterSettings defaultSettings = new PrinterSettings();
            string defaultName = defaultSettings.PrinterName ?? string.Empty;

            List<string> items = new List<string>();
            foreach (string printer in PrinterSettings.InstalledPrinters)
            {
                bool isDefault = string.Equals(printer, defaultName, StringComparison.OrdinalIgnoreCase);
                bool isValid = false;
                try
                {
                    PrinterSettings ps = new PrinterSettings();
                    ps.PrinterName = printer;
                    isValid = ps.IsValid;
                }
                catch
                {
                    isValid = false;
                }

                items.Add(string.Format(
                    "{{\"name\":\"{0}\",\"isDefault\":{1},\"isValid\":{2}}}",
                    EscapeJson(printer),
                    isDefault ? "true" : "false",
                    isValid ? "true" : "false"
                ));
            }

            return "[" + string.Join(",", items.ToArray()) + "]";
        }

        private static string EscapeJson(string value)
        {
            if (string.IsNullOrEmpty(value)) return string.Empty;
            StringBuilder sb = new StringBuilder(value.Length + 8);
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ')
                        {
                            sb.AppendFormat("\\u{0:x4}", (int)c);
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }
            return sb.ToString();
        }
    }

    internal sealed class BridgeMainForm : Form
    {
        private const string DaemonUrl = "http://127.0.0.1:4789";

        private static readonly Color ColorBordo = Color.FromArgb(112, 44, 59);     // #702C3B
        private static readonly Color ColorBordoDark = Color.FromArgb(90, 34, 47);  // #5A222F
        private static readonly Color ColorCanvas = Color.FromArgb(247, 245, 242);  // #F7F5F2
        private static readonly Color ColorSurface = Color.FromArgb(255, 255, 255); // #FFFFFF
        private static readonly Color ColorInk = Color.FromArgb(37, 37, 37);        // #252525
        private static readonly Color ColorMuted = Color.FromArgb(107, 107, 107);   // #6B6B6B
        private static readonly Color ColorBorder = Color.FromArgb(229, 227, 223);  // #E5E3DF
        private static readonly Color ColorOk = Color.FromArgb(45, 106, 79);        // #2D6A4F
        private static readonly Color ColorErr = Color.FromArgb(155, 34, 38);       // #9B2226

        private readonly NotifyIcon _trayIcon;
        private readonly System.Windows.Forms.Timer _pollTimer;
        private readonly Label _statusDot;
        private readonly Label _statusTitle;
        private readonly Label _statusDetail;
        private readonly Label _feedbackLabel;
        private readonly Button _btnOpenPanel;
        private readonly Button _btnTestPrint;
        private readonly Button _btnRefresh;
        private bool _forceExit;
        private bool _checking;

        public BridgeMainForm()
        {
            this.Text = "PedeAí Print Bridge";
            this.Size = new Size(440, 320);
            this.MinimumSize = new Size(440, 320);
            this.MaximumSize = new Size(440, 320);
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = ColorCanvas;
            this.ForeColor = ColorInk;
            this.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            Icon appIcon = CreateBrandIcon();
            this.Icon = appIcon;

            // Header bar (flat, no gradients)
            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Height = 62;
            header.BackColor = ColorSurface;
            header.Paint += delegate(object sender, PaintEventArgs e)
            {
                using (Pen pen = new Pen(ColorBorder, 1))
                {
                    e.Graphics.DrawLine(pen, 0, header.Height - 1, header.Width, header.Height - 1);
                }
            };

            Panel mark = new Panel();
            mark.Size = new Size(34, 34);
            mark.Location = new Point(20, 14);
            mark.BackColor = ColorBordo;
            mark.Paint += delegate(object sender, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (Font f = new Font("Segoe UI", 14f, FontStyle.Bold))
                using (SolidBrush br = new SolidBrush(Color.White))
                {
                    SizeF sz = e.Graphics.MeasureString("P", f);
                    e.Graphics.DrawString("P", f, br, (mark.Width - sz.Width) / 2f + 1f, (mark.Height - sz.Height) / 2f);
                }
            };

            Label title = new Label();
            title.Text = "PedeAí Print Bridge";
            title.Font = new Font("Segoe UI", 12f, FontStyle.Bold);
            title.ForeColor = ColorInk;
            title.AutoSize = true;
            title.Location = new Point(64, 12);

            Label subtitle = new Label();
            subtitle.Text = "Ponte de impressão térmica Windows (USB / Rede)";
            subtitle.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            subtitle.ForeColor = ColorMuted;
            subtitle.AutoSize = true;
            subtitle.Location = new Point(65, 34);

            header.Controls.Add(mark);
            header.Controls.Add(title);
            header.Controls.Add(subtitle);

            // Flat status surface (single card on canvas)
            Panel card = new Panel();
            card.Location = new Point(20, 82);
            card.Size = new Size(384, 118);
            card.BackColor = ColorSurface;
            card.Paint += delegate(object sender, PaintEventArgs e)
            {
                using (Pen pen = new Pen(ColorBorder, 1))
                {
                    e.Graphics.DrawRectangle(pen, 0, 0, card.Width - 1, card.Height - 1);
                }
            };

            _statusDot = new Label();
            _statusDot.Text = "●";
            _statusDot.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
            _statusDot.ForeColor = ColorMuted;
            _statusDot.AutoSize = true;
            _statusDot.Location = new Point(16, 16);

            _statusTitle = new Label();
            _statusTitle.Text = "Verificando daemon local...";
            _statusTitle.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            _statusTitle.ForeColor = ColorInk;
            _statusTitle.AutoSize = true;
            _statusTitle.Location = new Point(36, 16);

            _statusDetail = new Label();
            _statusDetail.Text = string.Format("Endereço: {0}\nAguardando resposta do serviço.", DaemonUrl);
            _statusDetail.Font = new Font("Segoe UI", 8.75f, FontStyle.Regular);
            _statusDetail.ForeColor = ColorMuted;
            _statusDetail.Location = new Point(18, 44);
            _statusDetail.Size = new Size(348, 42);

            _feedbackLabel = new Label();
            _feedbackLabel.Text = "";
            _feedbackLabel.Font = new Font("Segoe UI", 8.25f, FontStyle.Regular);
            _feedbackLabel.ForeColor = ColorOk;
            _feedbackLabel.Location = new Point(18, 90);
            _feedbackLabel.Size = new Size(348, 20);

            card.Controls.Add(_statusDot);
            card.Controls.Add(_statusTitle);
            card.Controls.Add(_statusDetail);
            card.Controls.Add(_feedbackLabel);

            // Buttons
            _btnOpenPanel = new Button();
            _btnOpenPanel.Text = "Abrir Painel Local";
            _btnOpenPanel.Location = new Point(20, 218);
            _btnOpenPanel.Size = new Size(162, 38);
            _btnOpenPanel.FlatStyle = FlatStyle.Flat;
            _btnOpenPanel.FlatAppearance.BorderSize = 0;
            _btnOpenPanel.BackColor = ColorBordo;
            _btnOpenPanel.ForeColor = Color.White;
            _btnOpenPanel.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            _btnOpenPanel.Cursor = Cursors.Hand;
            _btnOpenPanel.Click += delegate { OpenPanel(); };
            _btnOpenPanel.MouseEnter += delegate { _btnOpenPanel.BackColor = ColorBordoDark; };
            _btnOpenPanel.MouseLeave += delegate { _btnOpenPanel.BackColor = ColorBordo; };

            _btnTestPrint = new Button();
            _btnTestPrint.Text = "Teste de Impressão";
            _btnTestPrint.Location = new Point(192, 218);
            _btnTestPrint.Size = new Size(132, 38);
            _btnTestPrint.FlatStyle = FlatStyle.Flat;
            _btnTestPrint.FlatAppearance.BorderColor = ColorBorder;
            _btnTestPrint.FlatAppearance.BorderSize = 1;
            _btnTestPrint.BackColor = ColorSurface;
            _btnTestPrint.ForeColor = ColorInk;
            _btnTestPrint.Cursor = Cursors.Hand;
            _btnTestPrint.Click += delegate { TriggerTestPrint(); };

            _btnRefresh = new Button();
            _btnRefresh.Text = "Atualizar";
            _btnRefresh.Location = new Point(332, 218);
            _btnRefresh.Size = new Size(72, 38);
            _btnRefresh.FlatStyle = FlatStyle.Flat;
            _btnRefresh.FlatAppearance.BorderColor = ColorBorder;
            _btnRefresh.FlatAppearance.BorderSize = 1;
            _btnRefresh.BackColor = ColorSurface;
            _btnRefresh.ForeColor = ColorInk;
            _btnRefresh.Cursor = Cursors.Hand;
            _btnRefresh.Click += delegate { CheckDaemonStatusAsync(); };

            this.Controls.Add(header);
            this.Controls.Add(card);
            this.Controls.Add(_btnOpenPanel);
            this.Controls.Add(_btnTestPrint);
            this.Controls.Add(_btnRefresh);

            // System Tray
            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("Abrir PedeAí Print Bridge", delegate { RestoreWindow(); });
            menu.MenuItems.Add("Abrir Painel Web", delegate { OpenPanel(); });
            menu.MenuItems.Add("Imprimir Teste", delegate { TriggerTestPrint(); });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("Sair", delegate
            {
                _forceExit = true;
                _trayIcon.Visible = false;
                Application.Exit();
            });

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "PedeAí Print Bridge";
            _trayIcon.ContextMenu = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { RestoreWindow(); };

            _pollTimer = new System.Windows.Forms.Timer();
            _pollTimer.Interval = 5000;
            _pollTimer.Tick += delegate { CheckDaemonStatusAsync(); };
            _pollTimer.Start();

            CheckDaemonStatusAsync();
        }

        private void RestoreWindow()
        {
            this.Show();
            this.WindowState = FormWindowState.Normal;
            this.Activate();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_forceExit && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                this.Hide();
                _trayIcon.ShowBalloonTip(2000, "PedeAí Print Bridge", "O aplicativo continua ativo na bandeja do sistema.", ToolTipIcon.Info);
                return;
            }
            _pollTimer.Stop();
            _trayIcon.Visible = false;
            base.OnFormClosing(e);
        }

        private void OpenPanel()
        {
            try
            {
                Process.Start(new ProcessStartInfo(DaemonUrl) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                SetFeedback("Não foi possível abrir o navegador: " + ex.Message, false);
            }
        }

        private void SetFeedback(string message, bool ok)
        {
            if (this.IsDisposed) return;
            if (this.InvokeRequired)
            {
                this.BeginInvoke(new Action(delegate { SetFeedback(message, ok); }));
                return;
            }
            _feedbackLabel.ForeColor = ok ? ColorOk : ColorErr;
            _feedbackLabel.Text = message;
        }

        private void UpdateStatusUi(bool online, string title, string detail)
        {
            if (this.IsDisposed) return;
            if (this.InvokeRequired)
            {
                this.BeginInvoke(new Action(delegate { UpdateStatusUi(online, title, detail); }));
                return;
            }
            _statusDot.ForeColor = online ? ColorOk : ColorErr;
            _statusTitle.Text = title;
            _statusDetail.Text = detail;
            _trayIcon.Text = online ? "PedeAí Print Bridge — Online" : "PedeAí Print Bridge — Daemon offline";
        }

        private void CheckDaemonStatusAsync()
        {
            if (_checking) return;
            _checking = true;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(DaemonUrl + "/api/status");
                    req.Method = "GET";
                    req.Timeout = 2500;
                    req.ReadWriteTimeout = 2500;
                    using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                    using (StreamReader reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                    {
                        string body = reader.ReadToEnd();
                        bool paired = body.IndexOf("\"paired\":true", StringComparison.OrdinalIgnoreCase) >= 0;
                        string detail = paired
                            ? "Daemon online e pareado ao PedeAí.\nPainel local: " + DaemonUrl
                            : "Daemon online (aguardando pareamento).\nAbra o painel local para informar o código.";
                        UpdateStatusUi(true, paired ? "Conectado e pronto" : "Online — não pareado", detail);
                    }
                }
                catch
                {
                    UpdateStatusUi(
                        false,
                        "Daemon local não encontrado",
                        "Inicie com: npm.cmd run print-bridge:dev\nEndereço esperado: " + DaemonUrl
                    );
                }
                finally
                {
                    _checking = false;
                }
            });
        }

        private void TriggerTestPrint()
        {
            SetFeedback("Enviando teste de impressão...", true);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    byte[] payload = Encoding.UTF8.GetBytes("{\"ticketType\":\"test\"}");
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(DaemonUrl + "/api/test-print");
                    req.Method = "POST";
                    req.ContentType = "application/json";
                    req.ContentLength = payload.Length;
                    req.Timeout = 8000;
                    using (Stream stream = req.GetRequestStream())
                    {
                        stream.Write(payload, 0, payload.Length);
                    }
                    using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                    {
                        SetFeedback("Teste concluído! Confira a impressora ou o painel.", true);
                    }
                }
                catch (WebException ex)
                {
                    SetFeedback("Falha no teste: verifique se o daemon está ativo.", false);
                    Debug.WriteLine(ex.Message);
                }
                catch (Exception ex)
                {
                    SetFeedback("Erro: " + ex.Message, false);
                }
            });
        }

        private static Icon CreateBrandIcon()
        {
            Bitmap bmp = new Bitmap(32, 32);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                using (SolidBrush bg = new SolidBrush(ColorBordo))
                {
                    g.FillRectangle(bg, 1, 1, 30, 30);
                }
                using (Font f = new Font("Segoe UI", 17f, FontStyle.Bold))
                using (SolidBrush fg = new SolidBrush(Color.White))
                {
                    StringFormat sf = new StringFormat();
                    sf.Alignment = StringAlignment.Center;
                    sf.LineAlignment = StringAlignment.Center;
                    g.DrawString("P", f, fg, new RectangleF(0, 1, 32, 32), sf);
                }
            }
            return Icon.FromHandle(bmp.GetHicon());
        }
    }

    internal static class Program
    {
        private static void WriteUtf8Line(Stream stream, string text)
        {
            byte[] bytes = new UTF8Encoding(false).GetBytes(text + Environment.NewLine);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        [STAThread]
        private static int Main(string[] args)
        {
            if (args != null && args.Length > 0)
            {
                Stream stdout = Console.OpenStandardOutput();
                Stream stderr = Console.OpenStandardError();

                string cmd = args[0].Trim().ToLowerInvariant();
                if (cmd == "--list-printers")
                {
                    try
                    {
                        WriteUtf8Line(stdout, RawPrinterHelper.ListPrintersJson());
                        return 0;
                    }
                    catch (Exception ex)
                    {
                        WriteUtf8Line(stderr, ex.Message);
                        return 2;
                    }
                }

                if (cmd == "--raw-print")
                {
                    if (args.Length < 3)
                    {
                        WriteUtf8Line(stderr, "Uso: PedeAiPrintBridge.exe --raw-print <NomeImpressora> <ArquivoBin>");
                        return 1;
                    }
                    string printerName = args[1];
                    string filePath = args[2];
                    if (!File.Exists(filePath))
                    {
                        WriteUtf8Line(stderr, "Arquivo binário não encontrado: " + filePath);
                        return 3;
                    }

                    try
                    {
                        byte[] data = File.ReadAllBytes(filePath);
                        string error;
                        bool ok = RawPrinterHelper.SendBytesToPrinter(printerName, data, Path.GetFileName(filePath), out error);
                        if (!ok)
                        {
                            WriteUtf8Line(stderr, error ?? "Falha ao enviar bytes RAW ao spooler Windows.");
                            return 4;
                        }
                        WriteUtf8Line(stdout, string.Format("OK: {0} bytes enviados para '{1}'.", data.Length, printerName));
                        return 0;
                    }
                    catch (Exception ex)
                    {
                        WriteUtf8Line(stderr, ex.Message);
                        return 5;
                    }
                }

                if (cmd == "--help" || cmd == "-h")
                {
                    WriteUtf8Line(stdout, "PedeAí Print Bridge — Helper Windows & Bandeja");
                    WriteUtf8Line(stdout, "  (sem argumentos)                              Abre a janela e ícone na bandeja");
                    WriteUtf8Line(stdout, "  --list-printers                               Lista impressoras instaladas em JSON");
                    WriteUtf8Line(stdout, "  --raw-print <NomeImpressora> <ArquivoBin>     Envia bytes ESC/POS raw para o spooler");
                    return 0;
                }

                WriteUtf8Line(stderr, "Argumento desconhecido: " + args[0]);
                return 1;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new BridgeMainForm());
            return 0;
        }
    }
}
