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

    public static int RequiredInt(JsonElement payload, string property)
    {
        if (!payload.TryGetProperty(property, out var node)
            || node.ValueKind != JsonValueKind.Number
            || !node.TryGetInt32(out var value))
            throw new JobFailure(JobError.JobFailedCode, $"请求缺少整数 {property}。");
        return value;
    }
}

/// <summary>
/// 按块序号抽出段落和表格，写成新的 DOCX。块口径与 list-blocks 相同。
/// 保留原件分节属性，不改原文件。
/// </summary>
public static class ExtractRangeAction
{
    public static object Run(string workspace, JsonElement payload)
    {
        var source = ProjectPath.Resolve(workspace, payload, "path");
        var output = ProjectPath.Resolve(workspace, payload, "output");
        var start = ProjectPath.RequiredInt(payload, "start");
        var end = ProjectPath.RequiredInt(payload, "end");
        if (start < 0 || end <= start)
            throw new JobFailure(JobError.JobFailedCode, "块区间无效：start 须小于 end，且不能为负。");
        if (!File.Exists(source))
            throw new JobFailure(JobError.JobFailedCode, $"找不到文件：{Path.GetFileName(source)}");
        Directory.CreateDirectory(Path.GetDirectoryName(output)!);
        File.Copy(source, output, overwrite: true);
        try
        {
            using var document = DocumentFormat.OpenXml.Packaging.WordprocessingDocument.Open(output, true);
            var body = document.MainDocumentPart?.Document.Body
                ?? throw new JobFailure(JobError.JobFailedCode, "文档没有正文。");
            var kept = new List<DocumentFormat.OpenXml.OpenXmlElement>();
            var sect = body.Elements<DocumentFormat.OpenXml.Wordprocessing.SectionProperties>().LastOrDefault();
            var index = 0;
            foreach (var element in body.ChildElements.ToList())
            {
                if (element is not (DocumentFormat.OpenXml.Wordprocessing.Paragraph
                    or DocumentFormat.OpenXml.Wordprocessing.Table))
                    continue;
                if (index >= start && index < end)
                    kept.Add(element.CloneNode(true));
                index++;
            }
            if (start >= index)
                throw new JobFailure(JobError.JobFailedCode, "块区间超出文档块数。");
            body.RemoveAllChildren();
            foreach (var element in kept)
                body.AppendChild(element);
            if (sect is not null)
                body.AppendChild(sect.CloneNode(true));
            document.MainDocumentPart!.Document.Save();
        }
        catch (JobFailure)
        {
            TryDelete(output);
            throw;
        }
        catch (Exception error) when (error is not JobFailure)
        {
            TryDelete(output);
            throw new JobFailure(JobError.JobFailedCode, $"无法抽章：{error.Message}。");
        }
        return new
        {
            path = ProjectPath.Relative(workspace, source),
            output = ProjectPath.Relative(workspace, output),
            start,
            end,
        };
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); } catch { /* 失败现场由任务目录保留 */ }
    }
}

/// <summary>
/// 把指定块写成纯文本，保留段落属性。表格块拒绝写入。
/// </summary>
public static class WriteTextAction
{
    public static object Run(string workspace, JsonElement payload)
    {
        var source = ProjectPath.Resolve(workspace, payload, "path");
        var output = payload.TryGetProperty("output", out var outputNode)
            && outputNode.ValueKind == JsonValueKind.String
            && !string.IsNullOrWhiteSpace(outputNode.GetString())
            ? ProjectPath.Resolve(workspace, payload, "output")
            : source;
        var index = ProjectPath.RequiredInt(payload, "index");
        if (index < 0)
            throw new JobFailure(JobError.JobFailedCode, "块序号不能为负。");
        if (!payload.TryGetProperty("text", out var textNode)
            || textNode.ValueKind != JsonValueKind.String)
            throw new JobFailure(JobError.JobFailedCode, "请求缺少 text。");
        var text = textNode.GetString() ?? string.Empty;
        if (!File.Exists(source))
            throw new JobFailure(JobError.JobFailedCode, $"找不到文件：{Path.GetFileName(source)}");
        if (!string.Equals(source, output, StringComparison.Ordinal))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(output)!);
            File.Copy(source, output, overwrite: true);
        }
        try
        {
            using var document = DocumentFormat.OpenXml.Packaging.WordprocessingDocument.Open(output, true);
            var body = document.MainDocumentPart?.Document.Body
                ?? throw new JobFailure(JobError.JobFailedCode, "文档没有正文。");
            var cursor = 0;
            foreach (var element in body.ChildElements)
            {
                switch (element)
                {
                    case DocumentFormat.OpenXml.Wordprocessing.Paragraph paragraph:
                        if (cursor == index)
                        {
                            var properties = paragraph.ParagraphProperties?.CloneNode(true);
                            paragraph.RemoveAllChildren();
                            if (properties is not null)
                                paragraph.AppendChild(properties);
                            var run = new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text(text)
                                {
                                    Space = DocumentFormat.OpenXml.SpaceProcessingModeValues.Preserve,
                                });
                            paragraph.AppendChild(run);
                            document.MainDocumentPart!.Document.Save();
                            return new
                            {
                                path = ProjectPath.Relative(workspace, output),
                                index,
                                characters = text.Length,
                            };
                        }
                        cursor++;
                        break;
                    case DocumentFormat.OpenXml.Wordprocessing.Table:
                        if (cursor == index)
                            throw new JobFailure(JobError.JobFailedCode, "该块是表格，不能当段落写入。");
                        cursor++;
                        break;
                }
            }
            throw new JobFailure(JobError.JobFailedCode, "块序号超出文档块数。");
        }
        catch (JobFailure)
        {
            throw;
        }
        catch (Exception error) when (error is not JobFailure)
        {
            throw new JobFailure(JobError.JobFailedCode, $"无法写字段：{error.Message}。");
        }
    }
}
