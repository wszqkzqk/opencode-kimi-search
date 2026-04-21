/**
 * opencode-kimi-search - OpenCode plugin for Kimi Search + Fetch tools
 * Copyright (C) 2026  Zhou Qiankang <wszqkzqk@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * Core search and fetch logic for the opencode-kimi-search plugin.
 * Adapted from the original OpenClaw kimi-search plugin.
 */

export interface SearchResult {
  site_name: string;
  title: string;
  url: string;
  snippet: string;
  content: string;
  date: string;
  icon: string;
  mime: string;
}

export interface SearchContext {
  toolCallId: string;
  userAgent: string;
  config: {
    baseUrl: string;
    apiKey: string;
    timeoutSeconds: number;
    customHeaders?: Record<string, string>;
  };
}

export interface FetchContext {
  toolCallId: string;
  userAgent: string;
  service?: {
    baseUrl: string;
    apiKey: string;
    customHeaders?: Record<string, string>;
  };
}

function normalizeLimit(limit: unknown): number {
  if (typeof limit !== "number" || Number.isNaN(limit)) {
    return 5;
  }
  const int = Math.floor(limit);
  return Math.max(1, Math.min(20, int));
}

function parseSearchResponse(data: unknown): SearchResult[] {
  if (!data || typeof data !== "object") {
    throw new Error("Response is not an object");
  }
  const root = data as Record<string, unknown>;
  if (!Array.isArray(root.search_results)) {
    throw new Error("search_results is missing");
  }
  return root.search_results.map((item: unknown, index: number) => {
    if (!item || typeof item !== "object") {
      throw new Error(`search_results[${index}] is invalid`);
    }
    const row = item as Record<string, unknown>;
    const required = ["site_name", "title", "url", "snippet"];
    for (const key of required) {
      if (typeof row[key] !== "string") {
        throw new Error(`${key} is missing in search_results[${index}]`);
      }
    }
    return {
      site_name: row.site_name as string,
      title: row.title as string,
      url: row.url as string,
      snippet: row.snippet as string,
      content: typeof row.content === "string" ? row.content : "",
      date: typeof row.date === "string" ? row.date : "",
      icon: typeof row.icon === "string" ? row.icon : "",
      mime: typeof row.mime === "string" ? row.mime : "",
    };
  });
}

export async function executeSearch(
  params: { query: string; limit?: number; include_content?: boolean },
  ctx: SearchContext,
  fetchLike: typeof fetch = fetch
): Promise<string> {
  const baseUrl = (ctx.config.baseUrl ?? "").trim();
  const apiKey = (ctx.config.apiKey ?? "").trim();
  if (!baseUrl || !apiKey) {
    throw new Error(
      "Search service is not configured. Set KIMI_PLUGIN_API_KEY environment variable."
    );
  }

  const timeoutSeconds = ctx.config.timeoutSeconds ?? 30;
  const timeoutMs = Math.max(1, timeoutSeconds) * 1000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchLike(baseUrl, {
      method: "POST",
      headers: {
        "User-Agent": ctx.userAgent,
        Authorization: `Bearer ${apiKey}`,
        "X-Msh-Tool-Call-Id": ctx.toolCallId,
        ...(ctx.config.customHeaders ?? {}),
      },
      body: JSON.stringify({
        text_query: params.query,
        limit: normalizeLimit(params.limit),
        enable_page_crawling: Boolean(params.include_content),
        timeout_seconds: 30,
      }),
      signal: controller.signal,
    });

    if (response.status !== 200) {
      throw new Error(
        `Failed to search. Status: ${response.status}. This may indicate that the search service is currently unavailable.`
      );
    }

    const results = parseSearchResponse(await response.json());
    const chunks: string[] = [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      if (i > 0) {
        chunks.push("---\n\n");
      }
      chunks.push(
        `Title: ${result.title}\nDate: ${result.date ?? ""}\nURL: ${result.url}\nSummary: ${result.snippet}\n\n`
      );
      if (result.content) {
        chunks.push(`${result.content}\n\n`);
      }
    }
    return chunks.join("");
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchWithService(
  params: { url: string },
  ctx: FetchContext,
  fetchLike: typeof fetch
): Promise<string | null> {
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
        ...(service.customHeaders ?? {}),
      },
      body: JSON.stringify({ url: params.url }),
    });

    if (response.status !== 200) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replaceAll(
      /&#x([\da-fA-F]+);/g,
      (_, code) => String.fromCodePoint(Number.parseInt(code, 16))
    );
}

function extractMeaningfulText(html: string): string {
  const stripped = html
    .replaceAll(
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gis,
      " "
    )
    .replaceAll(
      /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gis,
      " "
    )
    .replaceAll(
      /<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gis,
      " "
    )
    .replaceAll(/<!--([\s\S]*?)-->/g, " ")
    .replaceAll(
      /<\/?(h[1-6]|p|div|article|section|li|tr|td|th|ul|ol|br)\b[^>]*>/gi,
      "\n"
    )
    .replaceAll(/<[^>]+>/g, " ");

  const decoded = decodeHtmlEntities(stripped)
    .replaceAll(/\r\n?/g, "\n")
    .replaceAll(/\t/g, " ")
    .replaceAll(/[ \u00A0]+/g, " ")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();

  return decoded;
}

async function fetchWithHttpGet(
  params: { url: string },
  fetchLike: typeof fetch
): Promise<string> {
  let response: Response;
  let respText: string;

  try {
    response = await fetchLike(params.url, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
          "(KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
      },
    });

    if (response.status >= 400) {
      throw new Error(
        `Failed to fetch URL. Status: ${response.status}. This may indicate the page is not accessible or the server is down.`
      );
    }

    respText = await response.text();
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (
      contentType.startsWith("text/plain") ||
      contentType.startsWith("text/markdown")
    ) {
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

export async function executeFetch(
  params: { url: string },
  ctx: FetchContext,
  fetchLike: typeof fetch = fetch
): Promise<string> {
  if (ctx.service) {
    const serviceRet = await fetchWithService(params, ctx, fetchLike);
    if (serviceRet !== null) {
      return serviceRet;
    }
  }
  return fetchWithHttpGet(params, fetchLike);
}
