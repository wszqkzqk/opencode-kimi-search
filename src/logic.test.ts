import { describe, it, expect } from "vitest"
import { executeSearch, executeFetch } from "../src/logic.js"

describe("executeSearch", () => {
  it("should throw when API key is missing", async () => {
    await expect(
      executeSearch(
        { query: "test" },
        {
          toolCallId: "tc1",
          userAgent: "test",
          config: { baseUrl: "", apiKey: "", timeoutSeconds: 5 },
        }
      )
    ).rejects.toThrow("Search service is not configured")
  })

  it("should throw when baseUrl is missing", async () => {
    await expect(
      executeSearch(
        { query: "test" },
        {
          toolCallId: "tc1",
          userAgent: "test",
          config: { baseUrl: "", apiKey: "secret", timeoutSeconds: 5 },
        }
      )
    ).rejects.toThrow("Search service is not configured")
  })
})

describe("executeFetch", () => {
  it("should fallback to HTTP GET when service is not configured", async () => {
    const mockFetch = async () =>
      new Response("<html><body><p>Hello</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })

    const result = await executeFetch(
      { url: "http://example.com" },
      {
        toolCallId: "tc1",
        userAgent: "test",
        service: undefined,
      },
      mockFetch as typeof fetch
    )

    expect(result).toContain("Hello")
  })

  it("should use service when configured and available", async () => {
    const mockFetch = async (url: string) => {
      if (url === "https://service.com/fetch") {
        return new Response("Service content", { status: 200 })
      }
      return new Response("fallback", { status: 200 })
    }

    const result = await executeFetch(
      { url: "http://example.com" },
      {
        toolCallId: "tc1",
        userAgent: "test",
        service: {
          baseUrl: "https://service.com/fetch",
          apiKey: "secret",
        },
      },
      mockFetch as typeof fetch
    )

    expect(result).toBe("Service content")
  })
})
