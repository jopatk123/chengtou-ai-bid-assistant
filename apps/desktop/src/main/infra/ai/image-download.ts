import { lookup } from "node:dns";
import { get } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";

function reservedIPv4(host: string): boolean {
  const [a, b] = host.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

// 代理可能将公网域名映射到 198.18.0.0/15。只接受 DNS 返回的映射，仍拒绝直接指定该网段。
function proxyAddress(host: string): boolean {
  return /^198\.(18|19)\./.test(host);
}

function reservedIPv6(host: string): boolean {
  // 只接受全球单播地址，排除映射地址、组播、链路本地和私有地址。
  const group = Number.parseInt(host.split(":")[0], 16);
  return (
    (group & 0xe000) !== 0x2000 ||
    group === 0x2002 ||
    host.startsWith("2001:db8:")
  );
}

/** 指向本机或内网的地址：回环、私有、链路本地、组播和常见本机域名。 */
function localHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "");
  if (host.includes("%")) return true;
  if (
    ["localhost", ".localhost", ".local", ".internal", ".home.arpa"].some(
      (name) => host === name || (name.startsWith(".") && host.endsWith(name)),
    )
  )
    return true;
  const version = isIP(host);
  if (version === 4) return reservedIPv4(host);
  if (version === 6) return reservedIPv6(host);
  return false;
}

/**
 * 图片地址由上游给出：只接受公网 HTTPS，或与生图服务同源的地址（本机回环服务）。
 * 跨域下载在建立连接时还要核对 DNS 返回的地址。
 */
export function downloadAllowed(media: URL, service: URL): boolean {
  if (
    media.username ||
    media.password ||
    !["http:", "https:"].includes(media.protocol)
  )
    return false;
  if (media.origin === service.origin) return true;
  return (
    media.protocol === "https:" &&
    !localHost(media.hostname) &&
    !(isIP(media.hostname) === 4 && proxyAddress(media.hostname))
  );
}

export class BlockedImageAddress extends Error {}

/** 把校验通过的地址直接交给当前连接，避免先检查再由客户端二次解析。 */
export const publicImageLookup: LookupFunction = (
  hostname,
  options,
  callback,
) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (
      !addresses.length ||
      addresses.some(({ address }) => !isIP(address) || localHost(address))
    )
      return callback(new BlockedImageAddress(), "");
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

/** 跨域图片不复用连接，不附带网关凭据，也不自动跟随重定向。 */
export function downloadPublicImage(
  url: URL,
  signal: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      { agent: false, lookup: publicImageLookup, signal },
      (response) => {
        const status = response.statusCode ?? 502;
        if (status < 200 || status >= 300 || status === 204 || status === 205) {
          response.destroy();
          resolve(
            new Response(null, {
              status: status >= 200 && status <= 599 ? status : 502,
            }),
          );
          return;
        }
        resolve(
          new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, {
            status,
          }),
        );
      },
    );
    request.on("error", reject);
  });
}
