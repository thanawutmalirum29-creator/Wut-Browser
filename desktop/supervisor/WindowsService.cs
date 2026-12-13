// Managed installations only. A non-interactive Windows Service wraps the same
// Node supervisor. The child never receives commands from a public client.
using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Threading;

sealed class WutSupervisor : ServiceBase
{
    readonly string executable;
    readonly string directory;
    Process child;
    Timer retry;
    bool stopping;
    int delay = 10;
    readonly object sync = new object();

    WutSupervisor(string app, string data)
    {
        ServiceName = "WutSupervisor";
        executable = app;
        directory = data;
        CanShutdown = true;
    }

    static void Main(string[] args)
    {
        if (args.Length == 2) Run(new WutSupervisor(args[0], args[1]));
    }

    protected override void OnStart(string[] args) { Launch(null); }
    void Launch(object unused)
    {
        lock (sync)
        {
            if (stopping) return;
            var script = Path.Combine(Path.GetDirectoryName(executable),
                @"resources\app\supervisor\daemon.cjs");
            var info = new ProcessStartInfo(executable, "\"" + script + "\" \"" + directory + "\" --service");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardInput = true;
            info.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
            child = new Process { StartInfo = info, EnableRaisingEvents = true };
            child.Exited += delegate {
                lock (sync)
                {
                    if (stopping) return;
                    if (child.ExitTime - child.StartTime > TimeSpan.FromMinutes(5)) delay = 10;
                    child.Dispose();
                    child = null;
                    retry = new Timer(Launch, null, delay * 1000, Timeout.Infinite);
                    delay = Math.Min(120, delay * 2);
                }
            };
            child.Start();
        }
    }

    protected override void OnStop()
    {
        Process process;
        lock (sync)
        {
            stopping = true;
            if (retry != null) retry.Dispose();
            process = child;
        }
        if (process == null) return;
        process.StandardInput.Close();
        if (!process.WaitForExit(8000)) process.Kill();
        process.Dispose();
    }

    protected override void OnShutdown() { OnStop(); }
}
