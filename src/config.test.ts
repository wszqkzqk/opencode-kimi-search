import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { resolveKimiConfig } from "../src/config.js"

describe("resolveKimiConfig", () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.KIMI_PLUGIN_API_KEY
    delete process.env.KIMI_SEARCH_BASE_URL
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it("should prefer environment variable for apiKey over config files", () => {
    process.env.KIMI_PLUGIN_API_KEY = "env-api-key"
    const config = resolveKimiConfig()
    expect(config.apiKey).toBe("env-api-key")
  })

  it("should prefer environment variable for baseUrl over config files", () => {
    process.env.KIMI_SEARCH_BASE_URL = "https://custom.example.com/search"
    const config = resolveKimiConfig()
    // baseUrl is overridden by env, but apiKey might come from system config
    expect(config.baseUrl).toBe("https://custom.example.com/search")
  })
})
