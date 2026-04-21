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
 */

import { type Plugin, tool } from "@opencode-ai/plugin"
import { readFileSync } from "fs"
import { join } from "path"
import { homedir } from "os"
import { executeSearch, executeFetch } from "./logic.js"
import { resolveKimiConfig } from "./config.js"

const DEFAULT_SEARCH_URL = "https://api.kimi.com/coding/v1/search"
const DEFAULT_FETCH_URL = "https://api.kimi.com/coding/v1/fetch"

function getApiKeyFromConfigFile(): string | undefined {
  try {
    const configPath = join(
      homedir(),
      ".kimi",
      "kimi-claw",
      "kimi-claw-config.json"
    )
    const content = readFileSync(configPath, "utf-8")
    const config = JSON.parse(content) as {
      bridge?: { kimiPluginAPIKey?: string }
    }
    const apiKey = config.bridge?.kimiPluginAPIKey
    return typeof apiKey === "string" ? apiKey : undefined
  } catch {
    return undefined
  }
}

function defaultMshHeaders(): Record<string, string> {
  return {
    "X-Msh-Platform": process.env.KIMI_MSH_PLATFORM?.trim() || "kimi_cli",
    "X-Msh-Version": process.env.KIMI_MSH_VERSION?.trim() || "test",
    "X-Msh-Device-Name":
      process.env.KIMI_MSH_DEVICE_NAME?.trim() ||
      "opencode-kimi-search-plugin",
    "X-Msh-Device-Model":
      process.env.KIMI_MSH_DEVICE_MODEL?.trim() ||
      "opencode-kimi-search-plugin",
    "X-Msh-Os-Version":
      process.env.KIMI_MSH_OS_VERSION?.trim() || process.platform,
    "X-Msh-Device-Id":
      process.env.KIMI_MSH_DEVICE_ID?.trim() ||
      "opencode-kimi-search-plugin",
  }
}

function getConfig() {
  const kimiConfig = resolveKimiConfig()

  const apiKey =
    process.env.KIMI_PLUGIN_API_KEY?.trim() ||
    kimiConfig.apiKey ||
    getApiKeyFromConfigFile()?.trim() ||
    ""

  const userAgent =
    process.env.KIMI_AGENT_USER_AGENT?.trim() ||
    "KimiCLI/OpenCodeKimiSearchPlugin"

  const commonHeaders = defaultMshHeaders()

  const baseUrl = kimiConfig.baseUrl

  const searchBaseUrl =
    process.env.KIMI_SEARCH_BASE_URL?.trim() ||
    (baseUrl ? `${baseUrl}/search` : DEFAULT_SEARCH_URL)

  const searchTimeoutSeconds = parseInt(
    process.env.KIMI_SEARCH_TIMEOUT_SECONDS || "30",
    10
  )

  const fetchBaseUrl =
    process.env.KIMI_FETCH_BASE_URL?.trim() ||
    (baseUrl ? `${baseUrl}/fetch` : DEFAULT_FETCH_URL)

  const fetchEnabled = process.env.KIMI_FETCH_ENABLED !== "false"

  return {
    apiKey,
    userAgent,
    commonHeaders,
    search: {
      baseUrl: searchBaseUrl,
      timeoutSeconds: Number.isFinite(searchTimeoutSeconds)
        ? Math.max(1, Math.floor(searchTimeoutSeconds))
        : 30,
    },
    fetch: {
      baseUrl: fetchBaseUrl,
      enableService: fetchEnabled,
    },
  }
}

export const KimiSearchPlugin: Plugin = async (ctx) => {
  const config = getConfig()

  return {
    tool: {
      kimi_search: tool({
        description:
          "Search the internet for latest information (news, docs, releases, blogs, papers).",
        args: {
          query: tool.schema
            .string()
            .describe("The query text to search for."),
          limit: tool.schema
            .number()
            .optional()
            .describe(
              "The number of results to return. Typically you do not need to set this value."
            ),
          include_content: tool.schema
            .boolean()
            .optional()
            .describe(
              "Whether to include page content in results. This can consume many tokens."
            ),
        },
        async execute(args, context) {
          const searchCtx = {
            toolCallId: context.messageID || context.sessionID || "unknown",
            userAgent: config.userAgent,
            config: {
              baseUrl: config.search.baseUrl,
              apiKey: config.apiKey,
              timeoutSeconds: config.search.timeoutSeconds,
              customHeaders: config.commonHeaders,
            },
          }

          return executeSearch(
            {
              query: args.query,
              limit: args.limit,
              include_content: args.include_content,
            },
            searchCtx
          )
        },
      }),

      kimi_fetch: tool({
        description:
          "Fetch a URL and extract main text content from the page.",
        args: {
          url: tool.schema.string().describe("The URL to fetch content from."),
        },
        async execute(args, context) {
          const fetchCtx = {
            toolCallId: context.messageID || context.sessionID || "unknown",
            userAgent: config.userAgent,
            service: config.fetch.enableService
              ? {
                  baseUrl: config.fetch.baseUrl,
                  apiKey: config.apiKey,
                  customHeaders: config.commonHeaders,
                }
              : undefined,
          }

          return executeFetch({ url: args.url }, fetchCtx)
        },
      }),
    },
  }
}

export default KimiSearchPlugin
