import { describe, it, expect } from "vitest";

describe("DeepSeek API Key", () => {
  it("should connect to DeepSeek API successfully", async () => {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    expect(apiKey, "DEEPSEEK_API_KEY should be set").toBeTruthy();

    const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        messages: [{ role: "user", content: "Say 'ok' in one word." }],
        max_tokens: 10,
      }),
    });

    expect(response.status, `API returned ${response.status}`).toBe(200);
    const data = (await response.json()) as any;
    expect(data.choices?.[0]?.message?.content).toBeTruthy();
  }, 30000);
});
