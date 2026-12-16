using System.Text.Json.Serialization;

namespace OpenXmlHelper;

/// <summary>
/// 行协议。stdin/stdout 各一行 UTF-8 JSON；一条 run 对应一条 done，不并发。
/// 协议版本独立于应用版本，只有破坏兼容的改动才升 v。
/// </summary>
public static class Protocol
{
    public const int Version = 1;
}

public sealed record RunCommand(
    [property: JsonPropertyName("v")] int V,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("job")] string Job);

public sealed record DoneMessage(
    [property: JsonPropertyName("v")] int V,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("job")] string Job,
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("errorKind")] string? ErrorKind);

/// <summary>助手启动后先报一次就绪，客户端可据此确认进程活着。</summary>
public sealed record ReadyMessage(
    [property: JsonPropertyName("v")] int V,
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("protocol")] int ProtocolVersion,
    [property: JsonPropertyName("runtime")] string Runtime,
    [property: JsonPropertyName("version")] string Version);

/// <summary>写入 result.json 的失败详情，错误码前缀区分环境问题与业务问题。</summary>
public sealed record JobError(
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("code")] string Code,
    [property: JsonPropertyName("message")] string Message)
{
    public const string Environment = "environment";
    public const string Business = "business";

    public const string EnvironmentCode = "OPENXML_ENVIRONMENT";
    public const string JobFailedCode = "OPENXML_JOB_FAILED";
}

public sealed record JobRequest(
    [property: JsonPropertyName("action")] string Action,
    [property: JsonPropertyName("payload")] System.Text.Json.JsonElement Payload);
