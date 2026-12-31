/* Caliber HR Scanner: lets the Scan button of HR Pulse (Employee Master > Document Checklist) use the scanner of this computer.

   Owner, 31 Dec 2026: "build step 2 Scan button". It is a program of its own beside the MIS "Caliber Scanner" (port 4174),
   which is not touched. One file, no Node.js, built with the C# compiler of Windows (build.ps1).

   - Run once: it copies itself to %LOCALAPPDATA%\CaliberHRScanner, starts with Windows for this user, and listens on
     127.0.0.1:4176 only. "--remove" (also in Windows > Apps) takes it away.
   - HR Pulse opens the small window http://127.0.0.1:4176/. The person presses Scan there; the pages go to the HR Pulse
     page that opened the window and to nobody else (scanner.js names the only addresses).
   - Scanned papers are kept in memory only, never written on the disk, and forgotten once sent, cleared or after 15 minutes.
   - "--serve --demo" is a stand-in scanner for tests: it draws pages marked TEST. HR Pulse's live page never accepts it.
   C# 5: that is what the compiler of Windows knows. */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Caliber HR Scanner")]
[assembly: AssemblyProduct("Caliber HR Scanner")]
[assembly: AssemblyCompany("Caliber Mining and Logistics Limited")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class Program {
  public const string Version = "1.0.0";
  public const int Port = 4176;
  const string Title = "Caliber HR Scanner";

  [STAThread]
  static int Main(string[] args) {
    var has = new HashSet<string>(args, StringComparer.OrdinalIgnoreCase);
    // Tests give a folder of their own: nothing of Windows is changed then.
    string test = Environment.GetEnvironmentVariable("CALIBER_HR_SCANNER_HOME");
    bool quiet = has.Contains("--quiet");
    try {
      if (has.Contains("--serve")) return Serve(has.Contains("--demo"));
      if (has.Contains("--list")) { Console.WriteLine(new JavaScriptSerializer().Serialize(new WiaSource().List())); return 0; }
      if (has.Contains("--remove")) {
        if (!quiet && MessageBox.Show("Remove Caliber HR Scanner from this computer? The Scan button of HR Pulse will stop working here. The MIS scanner is not changed.", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
        Setup.Remove(test);
        if (!quiet) MessageBox.Show("Caliber HR Scanner was removed.", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        return 0;
      }
      if (!quiet && MessageBox.Show("Install Caliber HR Scanner " + Version + " for this Windows user?\n\nIt lets the Scan button of HR Pulse use the scanner of this computer, and starts by itself with Windows. The MIS scanner is not changed. The scanner's own Windows driver must be installed too.", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
      Setup.Install(test);
      if (!quiet) MessageBox.Show("Installed. Go back to HR Pulse and press Scan from the scanner.", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
      return 0;
    } catch (Exception error) {
      if (quiet) Console.Error.WriteLine(error.Message); else MessageBox.Show("Caliber HR Scanner could not finish: " + error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }

  static int Serve(bool demo) {
    var listener = new TcpListener(IPAddress.Loopback, Port);
    // Two of them never run side by side: the port belongs to the first.
    listener.ExclusiveAddressUse = true;
    try { listener.Start(20); } catch (SocketException) { return 2; }
    var web = new Web(demo ? (ISource)new DemoSource() : new WiaSource(), demo);
    while (true) { var client = listener.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(_ => web.Handle(client)); }
  }
}

/* ---- the scanner ---- */
class Device { public string id; public string name; }
/** What a scan says while it runs. */
class ScanRequest { public string device; public bool both; public bool colour; }
interface ISource { List<Device> List(); /** onPage: one side as a JPEG, false to stop. Returns a note for the person, or "". flatbed: one page was laid on the glass. */ string Scan(ScanRequest ask, int most, Func<byte[], bool> onPage, out bool flatbed); }

class WiaSource : ISource {
  const string Bmp = "{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}";
  const int Feeder = 1, Flatbed = 2, Duplex = 4;
  static object Manager() { return Activator.CreateInstance(Type.GetTypeFromProgID("WIA.DeviceManager", true)); }
  static dynamic Find(dynamic target, int id) { foreach (dynamic one in target.Properties) if ((int)one.PropertyID == id) return one; return null; }
  static bool Set(dynamic target, int id, int value) { try { dynamic one = Find(target, id); if (one == null) return false; one.Value = value; return true; } catch { return false; } }
  static int Read(dynamic target, int id) { try { dynamic one = Find(target, id); return one == null ? 0 : Convert.ToInt32(one.Value); } catch { return 0; } }
  /** The WIA code in an error, however deep it is wrapped. */
  static uint Code(Exception error) { for (; error != null; error = error.InnerException) { uint code = unchecked((uint)System.Runtime.InteropServices.Marshal.GetHRForException(error)); if ((code & 0xFFFF0000) == 0x80210000) return code; } return 0; }
  static string Words(Exception error) {
    switch (Code(error)) {
      case 0x80210002: return "Paper is jammed in the scanner. Take it out and scan the rest.";
      case 0x80210003: return "The feeder is empty. Put the papers in and press Scan.";
      case 0x80210004: return "The scanner has a problem with the paper. Straighten the papers and scan the rest.";
      case 0x80210005: return "The scanner is switched off or not connected.";
      case 0x80210006: return "The scanner is busy. Close other scanning programs and try again.";
      case 0x80210007: return "The scanner is warming up. Wait a little and try again.";
      case 0x80210008: return "The scanner needs attention. Look at its display or lights.";
      case 0x8021000A: return "The connection to the scanner was lost. Check its cable.";
      case 0x80210016: return "The cover of the scanner is open. Close it and try again.";
      default: return "The scanner answered: " + (error.InnerException ?? error).Message.Trim();
    }
  }
  public List<Device> List() {
    var found = new List<Device>(); dynamic manager = Manager();
    foreach (dynamic info in manager.DeviceInfos) {
      if ((int)info.Type != 1) continue;
      string name = ""; foreach (dynamic one in info.Properties) if ((string)one.Name == "Name") { name = Convert.ToString(one.Value); break; }
      found.Add(new Device { id = (string)info.DeviceID, name = name == "" ? "Scanner" : name });
    }
    return found;
  }
  public string Scan(ScanRequest ask, int most, Func<byte[], bool> onPage, out bool flatbed) {
    flatbed = false; int count = 0;
    try {
      dynamic manager = Manager(), chosen = null;
      foreach (dynamic info in manager.DeviceInfos) if ((string)info.DeviceID == ask.device) chosen = info;
      if (chosen == null) throw new Problem("The chosen scanner is not connected. Press Look again.");
      dynamic device = chosen.Connect(); int can = Read(device, 3086); string note = "";
      bool feeder = (can & Feeder) != 0, both = feeder && ask.both && (can & Duplex) != 0;
      if (both && !Set(device, 3088, Feeder | Duplex)) both = false;
      if (!both) Set(device, 3088, feeder ? Feeder : Flatbed);
      if (feeder && ask.both && !both) note = "This scanner reads one side only. For back sides, turn the papers over and scan them too.";
      flatbed = !feeder;
      Set(device, 3096, 1); // one side for each transfer
      dynamic item = device.Items[1];
      double wide = 0, high = 0; int x = Read(item, 6147), y = Read(item, 6148);
      if (x > 0 && y > 0) { wide = (double)Read(item, 6151) / x; high = (double)Read(item, 6152) / y; }
      Set(item, 6146, ask.colour ? 1 : 2); // colour or grey
      Set(item, 6147, 300); Set(item, 6148, 300);
      if (wide > 0 && high > 0) { Set(item, 6151, (int)(wide * Read(item, 6147))); Set(item, 6152, (int)(high * Read(item, 6148))); }
      while (count < most) {
        dynamic image;
        try { image = item.Transfer(Bmp); } catch (Exception error) { if (Code(error) == 0x80210003 && count > 0) break; throw; }
        byte[] raw = (byte[])image.FileData.BinaryData;
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(image);
        count++;
        if (!onPage(Picture.Jpeg(raw))) return note;
        if (!feeder) break;
      }
      if (feeder && count >= most) note = (note + " Scanning stopped at " + most + " sides. If papers are left in the feeder, upload them after these.").Trim();
      return note;
    } catch (Problem) { throw; } catch (Exception error) { throw new Problem(Words(error)); }
  }
}
class Problem : Exception { public Problem(string words) : base(words) { } }

/** The test scanner: three papers, back sides empty. */
class DemoSource : ISource {
  public List<Device> List() { return new List<Device> { new Device { id = "demo", name = "TEST scanner (no real paper)" } }; }
  public string Scan(ScanRequest ask, int most, Func<byte[], bool> onPage, out bool flatbed) {
    flatbed = false; int side = 0;
    for (int paper = 1; paper <= 3; paper++) for (int face = 0; face < (ask.both ? 2 : 1) && side < most; face++) {
      Thread.Sleep(150); side++;
      using (var map = new Bitmap(1240, 1754)) using (var on = Graphics.FromImage(map)) {
        on.Clear(Color.White);
        if (face == 0) using (var font = new Font("Arial", 40)) { on.FillRectangle(ask.colour ? Brushes.Purple : Brushes.Gray, 0, 0, 1240, 90); on.DrawString("TEST PAPER " + paper, font, Brushes.Black, 80, 200); }
        using (var file = new MemoryStream()) { map.Save(file, ImageFormat.Bmp); if (!onPage(Picture.Jpeg(file.ToArray()))) return ""; }
      }
    }
    return "";
  }
}
static class Picture {
  /** A JPEG of at most 2,480 dots on its longer side's A4 width: clear for a small card, small enough to send. */
  public static byte[] Jpeg(byte[] raw) {
    using (var from = new MemoryStream(raw)) using (var image = Image.FromStream(from)) {
      double scale = Math.Min(1.0, 3508.0 / Math.Max(image.Width, image.Height));
      using (var map = new Bitmap(Math.Max(1, (int)(image.Width * scale)), Math.Max(1, (int)(image.Height * scale)), PixelFormat.Format24bppRgb)) {
        using (var on = Graphics.FromImage(map)) { on.Clear(Color.White); on.InterpolationMode = InterpolationMode.HighQualityBicubic; on.DrawImage(image, 0, 0, map.Width, map.Height); }
        ImageCodecInfo codec = null; foreach (var one in ImageCodecInfo.GetImageEncoders()) if (one.MimeType == "image/jpeg") codec = one;
        using (var with = new EncoderParameters(1)) using (var to = new MemoryStream()) { with.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L); map.Save(to, codec, with); return to.ToArray(); }
      }
    }
  }
}

/* ---- the small web server of the window ---- */
class Web {
  const int Most = 40;
  readonly ISource source; readonly bool demo; readonly object gate = new object(); readonly JavaScriptSerializer json = new JavaScriptSerializer();
  readonly List<byte[]> pages = new List<byte[]>();
  // A new one each time the program starts; only the window it serves knows it.
  readonly string key = Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N");
  bool running, stop, flatbed; string problem = "", note = ""; DateTime touched = DateTime.UtcNow;
  readonly System.Threading.Timer sweep;
  public Web(ISource source, bool demo) {
    this.source = source; this.demo = demo;
    sweep = new System.Threading.Timer(_ => { lock (gate) if (!running && pages.Count > 0 && DateTime.UtcNow - touched > TimeSpan.FromMinutes(15)) pages.Clear(); }, null, 60000, 60000);
  }
  /** COM of the scanner wants a thread of its own kind. */
  static void Apart(ThreadStart work) { var thread = new Thread(work); thread.SetApartmentState(ApartmentState.STA); thread.IsBackground = true; thread.Start(); }

  public void Handle(TcpClient client) {
    using (client) try {
      client.ReceiveTimeout = 10000; client.SendTimeout = 60000;
      var stream = client.GetStream(); var head = new List<byte>(); int b;
      while ((b = stream.ReadByte()) != -1) { head.Add((byte)b); int n = head.Count; if (n > 16384) return; if (n > 3 && b == 10 && head[n - 2] == 13 && head[n - 3] == 10 && head[n - 4] == 13) break; }
      if (b == -1) return;
      var lines = Encoding.ASCII.GetString(head.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.None); var first = lines[0].Split(' ');
      if (first.Length < 2) return;
      var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
      for (int i = 1; i < lines.Length; i++) { int at = lines[i].IndexOf(':'); if (at > 0) headers[lines[i].Substring(0, at).Trim()] = lines[i].Substring(at + 1).Trim(); }
      string body = ""; int length; string given;
      if (headers.TryGetValue("Content-Length", out given) && int.TryParse(given, out length) && length > 0) {
        if (length > 4096) { Send(stream, 413, "text/plain", Encoding.UTF8.GetBytes("Too large")); return; }
        var data = new byte[length]; int have = 0, got; while (have < length && (got = stream.Read(data, have, length - have)) > 0) have += got; body = Encoding.UTF8.GetString(data, 0, have);
      }
      Answer(stream, first[0], first[1].Split('?')[0], headers, body);
    } catch (IOException) { } catch (SocketException) { } catch (ObjectDisposedException) { }
  }
  static string Get(Dictionary<string, string> from, string name) { string value; return from.TryGetValue(name, out value) ? value : ""; }
  static byte[] Resource(string name) { using (var from = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) using (var to = new MemoryStream()) { from.CopyTo(to); return to.ToArray(); } }

  void Answer(Stream to, string method, string path, Dictionary<string, string> headers, string body) {
    string self = "127.0.0.1:" + Program.Port, origin = Get(headers, "Origin");
    // Another name for this address (a rebound domain) and another website are refused before anything is looked at.
    if (Get(headers, "Host") != self || (origin != "" && origin != "http://" + self)) { Fail(to, 403, "Open the scanner window from HR Pulse."); return; }
    if (method == "GET" && path == "/") { Send(to, 200, "text/html; charset=utf-8", Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(Resource("scanner.html")).Replace("{{KEY}}", key).Replace("{{VERSION}}", Program.Version).Replace("{{DEMO}}", demo ? "1" : ""))); return; }
    if (method == "GET" && path == "/scanner.js") { Send(to, 200, "text/javascript; charset=utf-8", Resource("scanner.js")); return; }
    if (Get(headers, "X-Caliber-HR-Scanner") != key) { Fail(to, 403, "Open the scanner window from HR Pulse."); return; }
    if (method == "GET" && path == "/api/devices") {
      List<Device> found = null; string why = ""; var done = new ManualResetEvent(false);
      Apart(() => { try { found = source.List(); } catch (Exception) { why = "Windows could not look for scanners. Check that the scanner's driver is installed."; } done.Set(); });
      if (!done.WaitOne(20000)) why = "Windows is taking too long to look for scanners. Check the scanner and press Look again.";
      Reply(to, 200, new { devices = found ?? new List<Device>(), error = why }); return;
    }
    if (method == "GET" && path == "/api/job") { lock (gate) { touched = DateTime.UtcNow; Reply(to, 200, new { running = running, pages = pages.Count, error = problem, note = note, flatbed = flatbed, most = Most }); } return; }
    if (method == "GET" && path.StartsWith("/api/page/")) {
      int number; byte[] page = null; if (int.TryParse(path.Substring(10), out number)) lock (gate) { touched = DateTime.UtcNow; if (number >= 1 && number <= pages.Count) page = pages[number - 1]; }
      if (page == null) Fail(to, 404, "This page is no longer here. Scan again."); else Send(to, 200, "image/jpeg", page); return;
    }
    if (method == "POST" && path == "/api/clear") { lock (gate) { if (running) stop = true; else pages.Clear(); problem = note = ""; } Reply(to, 200, new { ok = true }); return; }
    if (method == "POST" && path == "/api/scan") {
      ScanRequest ask; try { ask = json.Deserialize<ScanRequest>(body); } catch (Exception) { ask = null; }
      if (ask == null || string.IsNullOrEmpty(ask.device)) { Fail(to, 400, "Choose the scanner."); return; }
      int room;
      lock (gate) {
        if (running) { Fail(to, 409, "The scanner is already scanning."); return; }
        room = Most - pages.Count; if (room < 1) { Fail(to, 409, "There are " + Most + " pages already. Send them first."); return; }
        running = true; stop = false; problem = note = ""; touched = DateTime.UtcNow;
      }
      Apart(() => {
        string why = "", said = ""; bool glass = false;
        try { said = source.Scan(ask, room, page => { lock (gate) { if (stop) return false; pages.Add(page); touched = DateTime.UtcNow; return true; } }, out glass); }
        catch (Problem error) { why = error.Message; } catch (Exception) { why = "The scan could not be finished. Check the scanner and try again."; }
        lock (gate) { if (stop) pages.Clear(); running = false; stop = false; problem = why; note = said; flatbed = glass; touched = DateTime.UtcNow; }
      });
      Reply(to, 202, new { ok = true }); return;
    }
    Fail(to, 404, "Not found.");
  }
  void Fail(Stream to, int status, string words) { Reply(to, status, new { error = words }); }
  void Reply(Stream to, int status, object data) { Send(to, status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json.Serialize(data))); }
  static void Send(Stream to, int status, string type, byte[] data) {
    var head = "HTTP/1.1 " + status + " " + (status < 300 ? "OK" : "Refused") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + data.Length + "\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
      + "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n\r\n";
    var bytes = Encoding.ASCII.GetBytes(head); to.Write(bytes, 0, bytes.Length); to.Write(data, 0, data.Length); to.Flush();
  }
}

/* ---- putting it on the computer ---- */
static class Setup {
  const string AppKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\CaliberHRScanner";
  static string Folder(string test) { return test ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CaliberHRScanner"); }
  static string Exe(string test) { return Path.Combine(Folder(test), "CaliberHRScanner.exe"); }
  static string Link(string test) { return Path.Combine(test ?? Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Caliber HR Scanner.lnk"); }
  /** Only the copy installed in this folder is stopped, never another program. */
  static void Stop(string exe) {
    foreach (var one in Process.GetProcessesByName("CaliberHRScanner")) using (one) try { if (string.Equals(one.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) { one.Kill(); one.WaitForExit(5000); } } catch (Exception) { }
  }
  public static void Install(string test) {
    string from = Assembly.GetExecutingAssembly().Location, exe = Exe(test);
    Directory.CreateDirectory(Folder(test));
    if (!string.Equals(from, exe, StringComparison.OrdinalIgnoreCase)) { Stop(exe); File.Copy(from, exe, true); }
    dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true)), link = shell.CreateShortcut(Link(test));
    link.TargetPath = exe; link.Arguments = "--serve"; link.WorkingDirectory = Folder(test); link.Description = "Caliber HR Scanner"; link.Save();
    if (test != null) return;
    using (var app = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(AppKey)) {
      app.SetValue("DisplayName", "Caliber HR Scanner"); app.SetValue("DisplayVersion", Program.Version); app.SetValue("Publisher", "Caliber Mining and Logistics Limited");
      app.SetValue("UninstallString", "\"" + exe + "\" --remove"); app.SetValue("NoModify", 1); app.SetValue("NoRepair", 1);
    }
    using (var started = Process.Start(new ProcessStartInfo(exe, "--serve") { UseShellExecute = false, WorkingDirectory = Folder(test) })) if (started.WaitForExit(1500)) throw new Exception("another program on this computer uses its connection (port " + Program.Port + "). Restart Windows and try again.");
  }
  public static void Remove(string test) {
    string exe = Exe(test), me = Assembly.GetExecutingAssembly().Location; int own = Process.GetCurrentProcess().Id;
    foreach (var one in Process.GetProcessesByName("CaliberHRScanner")) using (one) try { if (one.Id != own && string.Equals(one.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) { one.Kill(); one.WaitForExit(5000); } } catch (Exception) { }
    File.Delete(Link(test));
    if (test == null) Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree(AppKey, false);
    // A running program cannot delete itself: Windows does it a moment later.
    if (string.Equals(me, exe, StringComparison.OrdinalIgnoreCase)) Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + exe + "\" & rmdir \"" + Folder(test) + "\"") { CreateNoWindow = true, UseShellExecute = false });
    else if (File.Exists(exe)) File.Delete(exe);
  }
}
