using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

class DatumCadLauncher {
    [STAThread]
    static void Main() {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string pyw = Path.Combine(root, "backend", ".venv", "Scripts", "pythonw.exe");
        string py  = Path.Combine(root, "backend", ".venv", "Scripts", "python.exe");
        string app = Path.Combine(root, "backend", "desktop_app.py");

        string exe = File.Exists(pyw) ? pyw : py;
        if (!File.Exists(exe) || !File.Exists(app)) {
            MessageBox.Show(
                "Datum CAD backend environment not found.\nExpected:\n" + exe + "\n" + app,
                "Datum CAD Launcher",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return;
        }

        var psi = new ProcessStartInfo {
            FileName = exe,
            Arguments = "\"" + app + "\"",
            WorkingDirectory = Path.Combine(root, "backend"),
            UseShellExecute = false,
            CreateNoWindow = true
        };
        Process.Start(psi);
    }
}
