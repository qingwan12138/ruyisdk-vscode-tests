using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
class Launcher {
    static int Main(string[] args) {
        var script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ruyi");
        var info = new ProcessStartInfo("node.exe", "\"" + script + "\" " +
            string.Join(" ", args.Select(a => "\"" + a.Replace("\"", "\\\"") + "\"")));
        info.UseShellExecute = false;
        using (var child = Process.Start(info)) {
            child.WaitForExit();
            return child.ExitCode;
        }
    }
}
