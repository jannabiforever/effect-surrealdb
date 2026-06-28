import { Either, Schema } from "effect"
import { Decimal, Duration, RecordId, Uuid } from "surrealdb"
import { describe, expect, it } from "vitest"
import {
  DecimalFromString,
  DurationFromString,
  RecordIdFromString,
  UuidFromString
} from "../src/codecs.js"

const decode = <A, I>(schema: Schema.Schema<A, I>) => Schema.decodeSync(schema)
const encode = <A, I>(schema: Schema.Schema<A, I>) => Schema.encodeSync(schema)
const decodeEither = <A, I>(schema: Schema.Schema<A, I>) => Schema.decodeEither(schema)

describe("RecordIdFromString", () => {
  it("decodes table:id into a RecordId", () => {
    const r = decode(RecordIdFromString)("user:123")
    expect(r).toBeInstanceOf(RecordId)
    expect(r.table.name).toBe("user")
    expect(r.id).toBe("123")
  })

  it("round-trips a simple string id", () => {
    expect(encode(RecordIdFromString)(new RecordId("user", "123"))).toBe("user:123")
    expect(decode(RecordIdFromString)("user:123")).toStrictEqual(new RecordId("user", "123"))
  })

  it("keeps colons in the id part", () => {
    const r = decode(RecordIdFromString)("event:2024:01")
    expect(r.table.name).toBe("event")
    expect(r.id).toBe("2024:01")
  })

  it("rejects input without a table:id shape", () => {
    expect(Either.isLeft(decodeEither(RecordIdFromString)("nocolon"))).toBe(true)
    expect(Either.isLeft(decodeEither(RecordIdFromString)(":missing-table"))).toBe(true)
    expect(Either.isLeft(decodeEither(RecordIdFromString)("missing-id:"))).toBe(true)
  })
})

describe("DurationFromString", () => {
  it("round-trips a human-readable duration", () => {
    const d = decode(DurationFromString)("1h30m")
    expect(d).toBeInstanceOf(Duration)
    expect(encode(DurationFromString)(d)).toBe("1h30m")
  })

  it("normalizes equivalent durations", () => {
    expect(encode(DurationFromString)(decode(DurationFromString)("90m"))).toBe("1h30m")
  })

  it("rejects an invalid duration", () => {
    expect(Either.isLeft(decodeEither(DurationFromString)("not-a-duration"))).toBe(true)
  })
})

describe("DecimalFromString", () => {
  it("decodes a decimal string", () => {
    expect(decode(DecimalFromString)("3.14")).toBeInstanceOf(Decimal)
  })

  it("encodes to canonical form (trailing zeros trimmed)", () => {
    expect(encode(DecimalFromString)(decode(DecimalFromString)("3.140"))).toBe("3.14")
  })

  it("supports scientific notation", () => {
    expect(encode(DecimalFromString)(decode(DecimalFromString)("1e3"))).toBe("1000")
  })

  it("rejects non-numeric input instead of silently yielding 0", () => {
    expect(Either.isLeft(decodeEither(DecimalFromString)("xyz"))).toBe(true)
  })
})

describe("UuidFromString", () => {
  const sample = "0190d2fd-0000-7000-8000-000000000000"

  it("round-trips a uuid", () => {
    const u = decode(UuidFromString)(sample)
    expect(u).toBeInstanceOf(Uuid)
    expect(encode(UuidFromString)(u)).toBe(sample)
  })

  it("rejects an invalid uuid", () => {
    expect(Either.isLeft(decodeEither(UuidFromString)("nope"))).toBe(true)
  })
})
