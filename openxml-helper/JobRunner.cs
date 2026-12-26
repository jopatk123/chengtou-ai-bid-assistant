using System.Text.Json;
using System.Text.RegularExpressions;

namespace OpenXmlHelper;

public sealed record JobOutcome(bool Ok, JobError? Error);

/// <summary>
/// 跑一个任务：读 request.json、执行动作、写 result.json。
///
/// 任务目录由主进程创建并写入 request.json；这里只负责读入、执行和写出结果。
/// 结果先写临时文件再改名，父进程读到的一定是完整 JSON。
/// </summary>
public sealed class JobRunner
{
    private static readonly Regex JobId = new(@"\A(?!\.{1,2}\z)[A-Za-z0-9._-]{1,64}\z", RegexOptions.Compiled);
    private readonly string _workspace;

    public JobRunner(string workspace) => _workspace = workspace;

    public JobOutcome Run(string job)
    {
        if (!JobId.IsMatch(job))
            return Fail(job, JobError.Business, JobError.JobFailedCode, "任务编号不合法。");

        var directory = Path.Combine(_workspace, "openxml-jobs", job);
        var requestPath = Path.Combine(directory, "request.json");
        if (!File.Exists(requestPath))
            return Fail(job, JobError.Business, JobError.JobFailedCode, "任务目录或请求文件不存在。");

        try
        {
            var request = JsonSerializer.Deserialize<JobRequest>(File.ReadAllText(requestPath));
            if (request is null || string.IsNullOrWhiteSpace(request.Action))
                return Fail(job, JobError.Business, JobError.JobFailedCode, "请求缺少 action。");

            var payload = request.Payload.ValueKind == JsonValueKind.Undefined
                ? JsonDocument.Parse("{}").RootElement
                : request.Payload;
            var data = request.Action switch
            {
                "ping" => PingAction.Run(_workspace),
                "list-blocks" => ListBlocksAction.Run(_workspace, payload),
                "extract-range" => ExtractRangeAction.Run(_workspace, payload),
                "write-text" => WriteTextAction.Run(_workspace, payload),
                _ => throw new JobFailure(JobError.JobFailedCode, $"未知动作：{request.Action}"),
            };
            WriteResult(directory, job, request.Action, data, null);
            return new JobOutcome(true, null);
        }
        catch (JobFailure failure)
        {
            var error = new JobError(JobError.Business, failure.Code, failure.Message);
            WriteResult(directory, job, string.Empty, null, error);
            return new JobOutcome(false, error);
        }
        catch (Exception error)
        {
            // 未预期的异常按环境问题上报：父进程据此提示检查文件与运行环境。
            var jobError = new JobError(
                JobError.Environment,
                JobError.EnvironmentCode,
                $"{error.GetType().Name}: {error.Message}");
            WriteResult(directory, job, string.Empty, null, jobError);
            return new JobOutcome(false, jobError);
        }
    }

    private JobOutcome Fail(string job, string kind, string code, string message)
    {
        var error = new JobError(kind, code, message);
        var directory = Path.Combine(_workspace, "openxml-jobs", job);
        if (JobId.IsMatch(job) && Directory.Exists(directory))
            WriteResult(directory, job, string.Empty, null, error);
        return new JobOutcome(false, error);
    }

    private static void WriteResult(
        string directory,
        string job,
        string action,
        object? data,
        JobError? error)
    {
        var payload = new
        {
            v = Protocol.Version,
            job,
            ok = error is null,
            action,
            data,
            error,
        };
        var temporary = Path.Combine(directory, "result.json.tmp");
        File.WriteAllText(temporary, JsonSerializer.Serialize(payload));
        File.Move(temporary, Path.Combine(directory, "result.json"), true);
    }
}

/// <summary>动作内部抛出的、可以直接给用户看的失败。</summary>
public sealed class JobFailure(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
