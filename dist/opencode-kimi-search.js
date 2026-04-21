// src/index.ts
import { tool } from "@opencode-ai/plugin";
import { readFileSync as readFileSync2 } from "fs";
import { join as join2 } from "path";
import { homedir as homedir2 } from "os";

// src/logic.ts
function normalizeLimit(limit) {
  if (typeof limit !== "number" || Number.isNaN(limit)) {
    return 5;
  }
  const int = Math.floor(limit);
  return Math.max(1, Math.min(20, int));
}
function parseSearchResponse(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Response is not an object");
  }
  const root = data;
  if (!Array.isArray(root.search_results)) {
    throw new Error("search_results is missing");
  }
  return root.search_results.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new Error(`search_results[${index}] is invalid`);
    }
    const row = item;
    const required = ["site_name", "title", "url", "snippet"];
    for (const key of required) {
      if (typeof row[key] !== "string") {
        throw new Error(`${key} is missing in search_results[${index}]`);
      }
    }
    return {
      site_name: row.site_name,
      title: row.title,
      url: row.url,
      snippet: row.snippet,
      content: typeof row.content === "string" ? row.content : "",
      date: typeof row.date === "string" ? row.date : "",
      icon: typeof row.icon === "string" ? row.icon : "",
      mime: typeof row.mime === "string" ? row.mime : ""
    };
  });
}
async function executeSearch(params, ctx, fetchLike = fetch) {
  const baseUrl = (ctx.config.baseUrl ?? "").trim();
  const apiKey = (ctx.config.apiKey ?? "").trim();
  if (!baseUrl || !apiKey) {
    throw new Error(
      "Search service is not configured. Set KIMI_PLUGIN_API_KEY environment variable."
    );
  }
  const timeoutSeconds = ctx.config.timeoutSeconds ?? 30;
  const timeoutMs = Math.max(1, timeoutSeconds) * 1e3;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchLike(baseUrl, {
      method: "POST",
      headers: {
        "User-Agent": ctx.userAgent,
        Authorization: `Bearer ${apiKey}`,
        "X-Msh-Tool-Call-Id": ctx.toolCallId,
        ...ctx.config.customHeaders ?? {}
      },
      body: JSON.stringify({
        text_query: params.query,
        limit: normalizeLimit(params.limit),
        enable_page_crawling: Boolean(params.include_content),
        timeout_seconds: 30
      }),
      signal: controller.signal
    });
    if (response.status !== 200) {
      throw new Error(
        `Failed to search. Status: ${response.status}. This may indicate that the search service is currently unavailable.`
      );
    }
    const results = parseSearchResponse(await response.json());
    const chunks = [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      if (i > 0) {
        chunks.push("---\n\n");
      }
      chunks.push(
        `Title: ${result.title}
Date: ${result.date ?? ""}
URL: ${result.url}
Summary: ${result.snippet}

`
      );
      if (result.content) {
        chunks.push(`${result.content}

`);
      }
    }
    return chunks.join("");
  } finally {
    clearTimeout(timeout);
  }
}
async function fetchWithService(params, ctx, fetchLike) {
  const service = ctx.service;
  if (!service) {
    return null;
  }
  const baseUrl = (service.baseUrl ?? "").trim();
  const apiKey = (service.apiKey ?? "").trim();
  if (!baseUrl || !apiKey) {
    return null;
  }
  try {
    const response = await fetchLike(baseUrl, {
      method: "POST",
      headers: {
        "User-Agent": ctx.userAgent,
        Authorization: `Bearer ${apiKey}`,
        Accept: "text/markdown",
        "X-Msh-Tool-Call-Id": ctx.toolCallId,
        ...service.customHeaders ?? {}
      },
      body: JSON.stringify({ url: params.url })
    });
    if (response.status !== 200) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}
function decodeHtmlEntities(input) {
  return input.replaceAll("&nbsp;", " ").replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replaceAll(
    /&#x([\da-fA-F]+);/g,
    (_, code) => String.fromCodePoint(Number.parseInt(code, 16))
  );
}
function extractMeaningfulText(html) {
  const stripped = html.replaceAll(
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gis,
    " "
  ).replaceAll(
    /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gis,
    " "
  ).replaceAll(
    /<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gis,
    " "
  ).replaceAll(/<!--([\s\S]*?)-->/g, " ").replaceAll(
    /<\/?(h[1-6]|p|div|article|section|li|tr|td|th|ul|ol|br)\b[^>]*>/gi,
    "\n"
  ).replaceAll(/<[^>]+>/g, " ");
  const decoded = decodeHtmlEntities(stripped).replaceAll(/\r\n?/g, "\n").replaceAll(/\t/g, " ").replaceAll(/[ \u00A0]+/g, " ").replaceAll(/\n{3,}/g, "\n\n").trim();
  return decoded;
}
async function fetchWithHttpGet(params, fetchLike) {
  let response;
  let respText;
  try {
    response = await fetchLike(params.url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
      }
    });
    if (response.status >= 400) {
      throw new Error(
        `Failed to fetch URL. Status: ${response.status}. This may indicate the page is not accessible or the server is down.`
      );
    }
    respText = await response.text();
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.startsWith("text/plain") || contentType.startsWith("text/markdown")) {
      return respText;
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Failed to fetch URL due to network error: ${message}. This may indicate the URL is invalid or the server is unreachable.`
    );
  }
  if (!respText) {
    return "";
  }
  const extractedText = extractMeaningfulText(respText);
  if (!extractedText) {
    throw new Error(
      "Failed to extract meaningful content from the page. This may indicate the page content is not suitable for text extraction, or the page requires JavaScript to render its content."
    );
  }
  return extractedText;
}
async function executeFetch(params, ctx, fetchLike = fetch) {
  if (ctx.service) {
    const serviceRet = await fetchWithService(params, ctx, fetchLike);
    if (serviceRet !== null) {
      return serviceRet;
    }
  }
  return fetchWithHttpGet(params, fetchLike);
}

// src/config.ts
import { readFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";
function stripJsonComments(raw) {
  return raw.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}
function readJsonSafe(path) {
  try {
    const raw = readFileSync(path, "utf-8");
    const cleaned = stripJsonComments(raw);
    return JSON.parse(cleaned);
  } catch {
    return void 0;
  }
}
var KIMI_PROVIDER_IDS = ["kimi-for-coding", "kimicoding", "kimi"];
function findKimiProvider(config) {
  if (!config?.provider) return void 0;
  for (const id of KIMI_PROVIDER_IDS) {
    const pc = config.provider[id];
    if (pc) return { id, config: pc };
  }
  return void 0;
}
function resolveApiKey(providerId, providerOptions) {
  const envKey = process.env.KIMI_PLUGIN_API_KEY?.trim();
  if (envKey) return envKey;
  if (providerOptions?.apiKey) return providerOptions.apiKey.trim();
  const auth = readJsonSafe(
    join(homedir(), ".local", "share", "opencode", "auth.json")
  );
  const authEntry = auth?.[providerId];
  if (authEntry?.key) return authEntry.key.trim();
  try {
    const configPath = join(
      homedir(),
      ".kimi",
      "kimi-claw",
      "kimi-claw-config.json"
    );
    const content = readFileSync(configPath, "utf-8");
    const config = JSON.parse(content);
    const apiKey = config.bridge?.kimiPluginAPIKey;
    if (typeof apiKey === "string" && apiKey.trim()) return apiKey.trim();
  } catch {
  }
  return "";
}
function resolveBaseUrl(providerOptions) {
  const envUrl = process.env.KIMI_SEARCH_BASE_URL?.trim();
  if (envUrl) return envUrl;
  const optUrl = providerOptions?.baseURL?.trim() || providerOptions?.baseUrl?.trim();
  if (optUrl) return optUrl;
  return void 0;
}
function resolveKimiConfig() {
  const configPaths = [
    join(homedir(), ".config", "opencode", "opencode.json"),
    join(homedir(), ".config", "opencode", "opencode.jsonc"),
    join(homedir(), ".opencode", "opencode.json"),
    join(homedir(), ".opencode", "opencode.jsonc"),
    join(process.cwd(), "opencode.json"),
    join(process.cwd(), "opencode.jsonc")
  ];
  let foundProvider;
  for (const path of configPaths) {
    const cfg = readJsonSafe(path);
    foundProvider = findKimiProvider(cfg);
    if (foundProvider) break;
  }
  const providerId = foundProvider?.id ?? "kimi-for-coding";
  const providerOptions = foundProvider?.config?.options;
  const apiKey = resolveApiKey(providerId, providerOptions);
  const baseUrl = resolveBaseUrl(providerOptions);
  return { apiKey, baseUrl };
}

// src/index.ts
var DEFAULT_SEARCH_URL = "https://api.kimi.com/coding/v1/search";
var DEFAULT_FETCH_URL = "https://api.kimi.com/coding/v1/fetch";
function getApiKeyFromConfigFile() {
  try {
    const configPath = join2(
      homedir2(),
      ".kimi",
      "kimi-claw",
      "kimi-claw-config.json"
    );
    const content = readFileSync2(configPath, "utf-8");
    const config = JSON.parse(content);
    const apiKey = config.bridge?.kimiPluginAPIKey;
    return typeof apiKey === "string" ? apiKey : void 0;
  } catch {
    return void 0;
  }
}
function defaultMshHeaders() {
  return {
    "X-Msh-Platform": process.env.KIMI_MSH_PLATFORM?.trim() || "kimi_cli",
    "X-Msh-Version": process.env.KIMI_MSH_VERSION?.trim() || "test",
    "X-Msh-Device-Name": process.env.KIMI_MSH_DEVICE_NAME?.trim() || "opencode-kimi-search-plugin",
    "X-Msh-Device-Model": process.env.KIMI_MSH_DEVICE_MODEL?.trim() || "opencode-kimi-search-plugin",
    "X-Msh-Os-Version": process.env.KIMI_MSH_OS_VERSION?.trim() || process.platform,
    "X-Msh-Device-Id": process.env.KIMI_MSH_DEVICE_ID?.trim() || "opencode-kimi-search-plugin"
  };
}
function getConfig() {
  const kimiConfig = resolveKimiConfig();
  const apiKey = process.env.KIMI_PLUGIN_API_KEY?.trim() || kimiConfig.apiKey || getApiKeyFromConfigFile()?.trim() || "";
  const userAgent = process.env.KIMI_AGENT_USER_AGENT?.trim() || "KimiCLI/OpenCodeKimiSearchPlugin";
  const commonHeaders = defaultMshHeaders();
  const baseUrl = kimiConfig.baseUrl;
  const searchBaseUrl = process.env.KIMI_SEARCH_BASE_URL?.trim() || (baseUrl ? `${baseUrl}/search` : DEFAULT_SEARCH_URL);
  const searchTimeoutSeconds = parseInt(
    process.env.KIMI_SEARCH_TIMEOUT_SECONDS || "30",
    10
  );
  const fetchBaseUrl = process.env.KIMI_FETCH_BASE_URL?.trim() || (baseUrl ? `${baseUrl}/fetch` : DEFAULT_FETCH_URL);
  const fetchEnabled = process.env.KIMI_FETCH_ENABLED !== "false";
  return {
    apiKey,
    userAgent,
    commonHeaders,
    search: {
      baseUrl: searchBaseUrl,
      timeoutSeconds: Number.isFinite(searchTimeoutSeconds) ? Math.max(1, Math.floor(searchTimeoutSeconds)) : 30
    },
    fetch: {
      baseUrl: fetchBaseUrl,
      enableService: fetchEnabled
    }
  };
}
var KimiSearchPlugin = async (ctx) => {
  const config = getConfig();
  return {
    tool: {
      kimi_search: tool({
        description: "Search the internet for latest information (news, docs, releases, blogs, papers).",
        args: {
          query: tool.schema.string().describe("The query text to search for."),
          limit: tool.schema.number().optional().describe(
            "The number of results to return. Typically you do not need to set this value."
          ),
          include_content: tool.schema.boolean().optional().describe(
            "Whether to include page content in results. This can consume many tokens."
          )
        },
        async execute(args, context) {
          const searchCtx = {
            toolCallId: context.messageID || context.sessionID || "unknown",
            userAgent: config.userAgent,
            config: {
              baseUrl: config.search.baseUrl,
              apiKey: config.apiKey,
              timeoutSeconds: config.search.timeoutSeconds,
              customHeaders: config.commonHeaders
            }
          };
          return executeSearch(
            {
              query: args.query,
              limit: args.limit,
              include_content: args.include_content
            },
            searchCtx
          );
        }
      }),
      kimi_fetch: tool({
        description: "Fetch a URL and extract main text content from the page.",
        args: {
          url: tool.schema.string().describe("The URL to fetch content from.")
        },
        async execute(args, context) {
          const fetchCtx = {
            toolCallId: context.messageID || context.sessionID || "unknown",
            userAgent: config.userAgent,
            service: config.fetch.enableService ? {
              baseUrl: config.fetch.baseUrl,
              apiKey: config.apiKey,
              customHeaders: config.commonHeaders
            } : void 0
          };
          return executeFetch({ url: args.url }, fetchCtx);
        }
      })
    }
  };
};
var index_default = KimiSearchPlugin;
export {
  KimiSearchPlugin,
  index_default as default
};
