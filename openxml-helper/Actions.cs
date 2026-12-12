using System.Runtime.InteropServices;
using System.Text.Json;

namespace OpenXmlHelper;

/// <summary>健康检查：报出版本、运行时和工作区，供「设置 → 助手」与集成测试核对。</summary>
public static class PingAction
{
    public static object Run(string workspace) => new
    {
        version = typeof(Protocol).Assembly.GetName().Version?.ToString(3) ?? "0.0.0",
        protocol = Protocol.Version,
        runtime = RuntimeInformation.FrameworkDescription,
        os = RuntimeInformation.OSDescription,
        architecture = RuntimeInformation.ProcessArchitecture.ToString(),
        workspace,
    };
}

/// <summary>
/// 读取 DOCX 的块结构：按文档顺序列出段落和表格，供 M2 定位模版章节的块区间。
///
/// 只读原件，不修改；块序号是 0 基，和 M1 的 `SourceBlock.ordinal` 用同一口径，
/// 但这里的块按 WordprocessingML 的直接子元素计，不展开嵌套结构。
/// </summary>
public static class ListBlocksAction
{
    public static object Run(string workspace, JsonElement payload)
    {
        var path = ProjectPath.Resolve(workspace, payload, "path");
        if (!File.Exists(path))
            throw new JobFailure(JobError.JobFailedCode, $"找不到文件：{Path.GetFileName(path)}");

        var blocks = new List<object>();
        try
        {
            using var document = DocumentFormat.OpenXml.Packaging.WordprocessingDocument.Open(path, false);
            var body = document.MainDocumentPart?.Document.Body
                ?? throw new JobFailure(JobError.JobFailedCode, "文档没有正文。");
            foreach (var element in body.ChildElements)
            {
                switch (element)
                {
                    case DocumentFormat.OpenXml.Wordprocessing.Paragraph paragraph:
                        blocks.Add(ParagraphBlock(blocks.Count, paragraph));
                        break;
                    case DocumentFormat.OpenXml.Wordprocessing.Table table:
                        blocks.Add(TableBlock(blocks.Count, table));
                        break;
                }
            }
        }
        catch (JobFailure)
        {
            throw;
        }
        catch (Exception error) when (error is not JobFailure)
        {
            throw new JobFailure(
                JobError.JobFailedCode,
                $"无法读取 DOCX：{error.Message}。请确认文件未加密且可用 Word 或 WPS 打开。");
        }

        return new
        {
            path = ProjectPath.Relative(workspace, path),
            count = blocks.Count,
            blocks,
        };
    }

    private static object ParagraphBlock(int index, DocumentFormat.OpenXml.Wordprocessing.Paragraph paragraph)
    {
        var properties = paragraph.ParagraphProperties;
        var style = properties?.ParagraphStyleId?.Val?.Value;
        var outline = properties?.OutlineLevel?.Val?.Value;
        var text = paragraph.InnerText ?? string.Empty;
        return new
        {
            index,
            kind = "paragraph",
            style,
            level = HeadingLevel(style, outline),
            text = Shorten(text, 200),
            characters = text.Length,
        };
    }

    private static object TableBlock(int index, DocumentFormat.OpenXml.Wordprocessing.Table table)
    {
        var rows = table.Elements<DocumentFormat.OpenXml.Wordprocessing.TableRow>().ToList();
        var cells = rows.FirstOrDefault()?.Elements<DocumentFormat.OpenXml.Wordprocessing.TableCell>().Count() ?? 0;
        return new
        {
            index,
            kind = "table",
            rows = rows.Count,
            cells,
            text = Shorten(rows.FirstOrDefault()?.InnerText ?? string.Empty, 200),
        };
    }

    /// <summary>标题级别：优先看大纲级别，其次看样式名里的数字（Heading1 / 标题 1）。</summary>
    private static int? HeadingLevel(string? style, int? outline)
    {
        if (outline is not null) return outline.Value + 1;
        if (string.IsNullOrWhiteSpace(style)) return null;
        var match = System.Text.RegularExpressions.Regex.Match(style, "(\\d+)$");
        if (!match.Success) return null;
        var heading = style.StartsWith("Heading", StringComparison.OrdinalIgnoreCase)
            || style.StartsWith("标题", StringComparison.Ordinal);
        return heading && int.TryParse(match.Groups[1].Value, out var level) ? level : null;
    }

    private static string Shorten(string text, int limit)
    {
        var value = text.Replace("\r", string.Empty).Replace("\n", " ").Trim();
        return value.Length <= limit ? value : value[..limit];
    }
}

/// <summary>请求里的路径一律是项目相对路径；越出工作区的路径直接拒绝。</summary>
public static class ProjectPath
{
    public static string Resolve(string workspace, JsonElement payload, string property)
    {
        if (!payload.TryGetProperty(property, out var node)
            || node.ValueKind != JsonValueKind.String
            || string.IsNullOrWhiteSpace(node.GetString()))
            throw new JobFailure(JobError.JobFailedCode, $"请求缺少 {property}。");
        var relative = node.GetString()!;
        if (Path.IsPathRooted(relative))
            throw new JobFailure(JobError.JobFailedCode, "只接受项目内相对路径。");
        var full = Path.GetFullPath(Path.Combine(workspace, relative));
        var root = Path.GetFullPath(workspace) + Path.DirectorySeparatorChar;
        if (!full.StartsWith(root, StringComparison.Ordinal))
            throw new JobFailure(JobError.JobFailedCode, "路径越出项目目录。");
        return full;
    }

    public static string Relative(string workspace, string full) =>
        Path.GetRelativePath(workspace, full).Replace(Path.DirectorySeparatorChar, '/');
}
