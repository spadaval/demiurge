import { Database } from "bun:sqlite";
import { isRecord } from "../src/llm/parse";
import type { BackendProfile, Fetch, JsonObject } from "../src/llm/types";

export interface Prices {
  prompt: number;
  completion: number;
}
const maxTokens = 8192;

function charge(prices: Prices, input: number, output: number) {
  return (prices.prompt * input + prices.completion * output) / 1_000_000;
}

/** Reserve before every POST, even a follow-up in the middle of a turn.
 * A crash, timeout or missing usage leaves the reservation charged. The
 * database contains dollar amounts only and is shared across worktrees. */
export class Budget {
  private db: Database;
  constructor(
    path: string,
    readonly cap: number,
  ) {
    if (!Number.isFinite(cap) || cap <= 0 || cap > 5)
      throw new Error("Use a mission cap above zero and at most $5.");
    this.db = new Database(path);
    this.db.exec("CREATE TABLE IF NOT EXISTS charges (usd REAL NOT NULL)");
  }
  total() {
    const row = this.db
      .query<{ total: number }, []>(
        "SELECT coalesce(sum(usd),0) AS total FROM charges",
      )
      .get();
    if (!row) throw new Error("Cannot read mission spend");
    return row.total;
  }
  reserve(amount: number) {
    const id = this.db
      .transaction(() => {
        if (
          !Number.isFinite(amount) ||
          amount <= 0 ||
          this.total() + amount > this.cap
        )
          throw new Error("Mission spend cap reached");
        return this.db.run("INSERT INTO charges VALUES (?)", [amount])
          .lastInsertRowid;
      })
      .immediate();
    return (actual: number) => {
      this.db.run("UPDATE charges SET usd=? WHERE rowid=?", [actual, id]);
      if (this.total() > this.cap || actual > amount)
        throw new Error("Provider charge exceeded estimate");
    };
  }
  close() {
    this.db.close();
  }
}

function billed(response: unknown, prices: Prices, held: number) {
  const usage = isRecord(response) ? response.usage : null;
  if (!isRecord(usage)) return held;
  const { cost, prompt_tokens: input, completion_tokens: output } = usage;
  if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0)
    return cost;
  if (
    typeof input === "number" &&
    typeof output === "number" &&
    input > 0 &&
    output >= 0 &&
    Number.isSafeInteger(input) &&
    Number.isSafeInteger(output)
  )
    return charge(prices, input, output);
  return held;
}

/** The runner builds and parses the chat as usual. At the transport boundary
 * constrain paid output and read the provider's usage before it's discarded. */
export class Meter {
  temperature = true;
  problem?: string;
  spent = 0;
  requests = 0;
  constructor(
    private profile: BackendProfile,
    private prices: Prices,
    private budget: Budget,
    private post: Fetch = fetch,
  ) {}
  fetch: Fetch = async (url, init) => {
    const body: JsonObject = JSON.parse(String(init.body));
    const paid = this.profile.kind !== "llamacpp";
    if (paid) body.max_tokens = maxTokens;
    if (this.profile.kind === "openrouter")
      body.provider = { max_price: { ...this.prices } };
    for (;;) {
      if (!this.temperature) delete body.temperature;
      const text = JSON.stringify(body);
      // A token per UTF-8 byte plus room for provider chat framing.
      const held = paid
        ? charge(this.prices, Buffer.byteLength(text) + 1024, maxTokens)
        : 0;
      let settle: ((amount: number) => void) | undefined;
      try {
        settle = paid ? this.budget.reserve(held) : undefined;
      } catch (error) {
        this.problem = String(error);
        throw error;
      }
      this.spent += held;
      this.requests++;
      const timeout = AbortSignal.timeout(180_000);
      const response = await this.post(url, {
        ...init,
        body: text,
        redirect: "error",
        signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      });
      if (
        [400, 422].includes(response.status) &&
        this.temperature &&
        /\btemperature\b/i.test(await response.clone().text())
      ) {
        settle?.(0);
        this.spent -= held;
        this.temperature = false;
        continue;
      }
      if (response.ok && settle) {
        const cost = billed(await response.clone().json(), this.prices, held);
        this.spent += cost - held;
        try {
          settle(cost);
        } catch (error) {
          this.problem = String(error);
          throw error;
        }
      }
      return response;
    }
  };
}
