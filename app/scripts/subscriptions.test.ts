import { expect, test } from "bun:test";
import { createModels } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { buildRequest, send } from "../src/llm/client";
import type { BackendProfile, Fetch } from "../src/llm/types";
import { inference, origin } from "./subscriptions";

for (const provider of ["openai", "xai"]) {
  test(`${provider} loopback translates streamed tool calls and their results without credentials in the browser`, async () => {
    const faux = fauxProvider({ provider, models: [{ id: "writer" }] });
    const models = createModels();
    models.setProvider(faux.provider);
    faux.setResponses([
      (ctx) => {
        expect(ctx.messages[0]).toMatchObject({
          role: "system",
          toolsAdded: [{ name: "wiki" }],
        });
        return fauxAssistantMessage(
          fauxToolCall("wiki", { id: "mara" }, { id: "lookup" }),
          { stopReason: "toolUse" },
        );
      },
      (ctx) => {
        expect(ctx.messages.at(-1)).toMatchObject({
          role: "toolResult",
          toolCallId: "lookup",
          toolName: "wiki",
        });
        return fauxAssistantMessage("At the mill.");
      },
    ]);
    const profile: BackendProfile = {
      name: "agent",
      kind: "generic",
      baseUrl: `${origin}/pi/${provider}/v1`,
      model: "writer",
      sampler: {},
    };
    const fetch: Fetch = (url, init) => {
      const req = new Request(url, init);
      req.headers.set("origin", origin);
      return inference(req, models);
    };
    const user = { role: "user" as const, content: "Where?" };
    const answer = await send(
      profile,
      buildRequest(
        profile,
        {
          kind: "chat",
          messages: [{ role: "system", content: "Look it up." }, user],
          tools: [{ type: "function", function: { name: "wiki" } }],
        },
        { stream: true },
      ),
      { fetch },
    );
    const calls = answer._unsafeUnwrap().toolCalls;
    expect(calls[0]?.function).toEqual({
      name: "wiki",
      arguments: '{"id":"mara"}',
    });
    const final = await send(
      profile,
      buildRequest(
        profile,
        {
          kind: "chat",
          messages: [
            user,
            { role: "assistant", tool_calls: calls, content: null },
            { role: "tool", tool_call_id: "lookup", content: "mill" },
          ],
        },
        { stream: false },
      ),
      { fetch },
    );
    expect(final._unsafeUnwrap().text).toEqual("At the mill.");
    const req = new Request(`${profile.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        origin: "https://example.org",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect((await inference(req, models)).status).toBe(403);
    expect(faux.state.callCount).toBe(2);
  });
}
