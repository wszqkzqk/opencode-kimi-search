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

import { readFileSync } from "fs"
import { join } from "path"
import { homedir } from "os"

/** Strip JSONC comments so we can JSON.parse safely. */
function stripJsonComments(raw: string): string {
  return raw
    .replace(/\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
}

function readJsonSafe<T = unknown>(path: string): T | undefined {
  try {
    const raw = readFileSync(path, "utf-8")
    const cleaned = stripJsonComments(raw)
    return JSON.parse(cleaned) as T
  } catch {
    return undefined
  }
}

interface AuthEntry {
  type?: string
  key?: string
}

interface ProviderOptions {
  baseURL?: string
  baseUrl?: string
  apiKey?: string
}

interface ProviderConfig {
  name?: string
  npm?: string
  options?: ProviderOptions
}

interface OpenCodeConfig {
  provider?: Record<string, ProviderConfig>
}

const KIMI_PROVIDER_IDS = ["kimi-for-coding", "kimicoding", "kimi"]

function findKimiProvider(
  config: OpenCodeConfig | undefined
): { id: string; config: ProviderConfig } | undefined {
  if (!config?.provider) return undefined
  for (const id of KIMI_PROVIDER_IDS) {
    const pc = config.provider[id]
    if (pc) return { id, config: pc }
  }
  return undefined
}

export interface ResolvedKimiConfig {
  apiKey: string
  baseUrl: string | undefined
}

function resolveApiKey(
  providerId: string,
  providerOptions?: ProviderOptions
): string {
  // 1. Environment variable (highest priority)
  const envKey = process.env.KIMI_PLUGIN_API_KEY?.trim()
  if (envKey) return envKey

  // 2. Provider options from opencode config
  if (providerOptions?.apiKey) return providerOptions.apiKey.trim()

  // 3. opencode auth.json
  const auth = readJsonSafe<Record<string, AuthEntry>>(
    join(homedir(), ".local", "share", "opencode", "auth.json")
  )
  const authEntry = auth?.[providerId]
  if (authEntry?.key) return authEntry.key.trim()

  // 4. Legacy kimi-claw config file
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
    if (typeof apiKey === "string" && apiKey.trim()) return apiKey.trim()
  } catch {
    // ignore
  }

  return ""
}

function resolveBaseUrl(providerOptions?: ProviderOptions): string | undefined {
  // 1. Environment variable (highest priority)
  const envUrl = process.env.KIMI_SEARCH_BASE_URL?.trim()
  if (envUrl) return envUrl

  // 2. Provider options from opencode config
  const optUrl = providerOptions?.baseURL?.trim() || providerOptions?.baseUrl?.trim()
  if (optUrl) return optUrl

  return undefined
}

export function resolveKimiConfig(): ResolvedKimiConfig {
  // Try loading opencode configs from known locations
  const configPaths = [
    join(homedir(), ".config", "opencode", "opencode.json"),
    join(homedir(), ".config", "opencode", "opencode.jsonc"),
    join(homedir(), ".opencode", "opencode.json"),
    join(homedir(), ".opencode", "opencode.jsonc"),
    join(process.cwd(), "opencode.json"),
    join(process.cwd(), "opencode.jsonc"),
  ]

  let foundProvider: { id: string; config: ProviderConfig } | undefined

  for (const path of configPaths) {
    const cfg = readJsonSafe<OpenCodeConfig>(path)
    foundProvider = findKimiProvider(cfg)
    if (foundProvider) break
  }

  const providerId = foundProvider?.id ?? "kimi-for-coding"
  const providerOptions = foundProvider?.config?.options

  const apiKey = resolveApiKey(providerId, providerOptions)
  const baseUrl = resolveBaseUrl(providerOptions)

  return { apiKey, baseUrl }
}
