using System.Text.Json;
using OpenXmlHelper;

if (!TryWorkspace(args, out var workspace, out var argumentError))
{
    // 启动失败时通过 stderr 和退出码通知父进程。
    Console.Error.WriteLine(argumentError);
    return 2;
}

var runner = new JobRunner(workspace);
var output = Console.Out;
Write(new ReadyMessage(Protocol.Version, "ready", Protocol.Version, Runtime(), Version()));

string? line;
while ((line = Console.In.ReadLine()) != null)
{
    if (string.IsNullOrWhiteSpace(line)) continue;
    RunCommand? command;
    try
    {
        command = JsonSerializer.Deserialize<RunCommand>(line);
    }
    catch (JsonException error)
    {
        Console.Error.WriteLine($"协议行不是合法 JSON：{error.Message}");
        return 3;
    }
    if (command is not { } run || run.Type != "run" || string.IsNullOrWhiteSpace(run.Job))
    {
        Console.Error.WriteLine("只接受 {\"v\":1,\"type\":\"run\",\"job\":\"<id>\"}");
        return 3;
    }
    if (run.V != Protocol.Version)
    {
        Console.Error.WriteLine($"协议版本不支持：{run.V}");
        return 3;
    }

    var result = runner.Run(run.Job);
    Write(new DoneMessage(Protocol.Version, "done", run.Job, result.Ok, result.Error?.Kind));
}

return 0;

void Write<T>(T message) =>
    output.WriteLine(JsonSerializer.Serialize(message));

static bool TryWorkspace(string[] args, out string workspace, out string error)
{
    workspace = string.Empty;
    error = string.Empty;
    var index = Array.IndexOf(args, "--workspace");
    if (index < 0 || index + 1 >= args.Length)
    {
        error = "缺少 --workspace <项目目录>";
        return false;
    }
    var candidate = args[index + 1];
    if (!Directory.Exists(candidate))
    {
        error = $"工作区不存在：{candidate}";
        return false;
    }
    workspace = Path.GetFullPath(candidate);
    return true;
}

static string Runtime() => System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription;

static string Version() =>
    typeof(Protocol).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
