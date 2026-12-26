import { Effect, Result, Schema } from "effect"
import {
  BoundIncluded,
  DateTime,
  Decimal,
  Duration,
  Geometry,
  GeometryPoint,
  RecordId,
  RecordIdRange,
  Table,
  Uuid
} from "surrealdb"
import { describe, expect, expectTypeOf, it } from "vitest"
import {
  DatetimeFromDate,
  DatetimeFromSelf,
  DatetimeFromString,
  DecimalFromSelf,
  DecimalFromString,
  DurationFromSelf,
  DurationFromString,
  GeometryFromGeoJSON,
  GeometryFromSelf,
  RecordIdFromParts,
  RecordIdFromSelf,
  RecordIdFromString,
  RecordIdRangeFromSelf,
  TableFromSelf,
  TableFromString,
  UuidFromSelf,
  UuidFromString
} from "../src/codecs.js"

const decode = <A, I>(schema: Schema.Codec<A, I>) => Schema.decodeSync(schema)
const encode = <A, I>(schema: Schema.Codec<A, I>) => Schema.encodeSync(schema)
const decodeResult = <A, I>(schema: Schema.Codec<A, I>) => Schema.decodeResult(schema)
const decodeUnknownResult = <A, I>(schema: Schema.Codec<A, I>) => Schema.decodeUnknownResult(schema)

/** The `SchemaError` message of a failed result; fails the test if the result succeeded. */
const failureMessage = <A>(result: Result.Result<A, Schema.SchemaError>): string => {
  if (Result.isSuccess(result)) throw new Error("expected a failure")
  expect(Schema.isSchemaError(result.failure)).toBe(true)
  return result.failure.message
}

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
    expect(Result.isFailure(decodeResult(RecordIdFromString)("nocolon"))).toBe(true)
    expect(Result.isFailure(decodeResult(RecordIdFromString)(":missing-table"))).toBe(true)
    expect(Result.isFailure(decodeResult(RecordIdFromString)("missing-id:"))).toBe(true)
  })
})

describe("RecordIdFromParts", () => {
  it("round-trips a string id", () => {
    const r = decode(RecordIdFromParts)({ table: "user", id: "alice" })
    expect(r).toBeInstanceOf(RecordId)
    expect(encode(RecordIdFromParts)(r)).toEqual({ table: "user", id: "alice" })
  })

  it("round-trips a complex (array) id", () => {
    const parts = { table: "reading", id: ["temp", 42] }
    const r = decode(RecordIdFromParts)(parts)
    expect(r.table.name).toBe("reading")
    expect(encode(RecordIdFromParts)(r)).toEqual(parts)
  })

  it("round-trips an object id", () => {
    const parts = { table: "cell", id: { x: 1, y: 2 } }
    expect(encode(RecordIdFromParts)(decode(RecordIdFromParts)(parts))).toEqual(parts)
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
    expect(Result.isFailure(decodeResult(DurationFromString)("not-a-duration"))).toBe(true)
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
    expect(Result.isFailure(decodeResult(DecimalFromString)("xyz"))).toBe(true)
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
    expect(Result.isFailure(decodeResult(UuidFromString)("nope"))).toBe(true)
  })
})

describe("DatetimeFromString", () => {
  const iso = "2026-01-02T03:04:05.000Z"

  it("round-trips an ISO datetime", () => {
    const d = decode(DatetimeFromString)(iso)
    expect(d).toBeInstanceOf(DateTime)
    expect(encode(DatetimeFromString)(d)).toBe(iso)
  })

  it("rejects an invalid datetime", () => {
    expect(Result.isFailure(decodeResult(DatetimeFromString)("not-a-date"))).toBe(true)
  })
})

describe("DatetimeFromDate", () => {
  it("round-trips a native Date", () => {
    const date = new Date("2026-01-02T03:04:05.000Z")
    const d = decode(DatetimeFromDate)(date)
    expect(d).toBeInstanceOf(DateTime)
    expect(encode(DatetimeFromDate)(d).toISOString()).toBe(date.toISOString())
  })
})

describe("GeometryFromGeoJSON", () => {
  const point = { type: "Point", coordinates: [1, 2] } as const

  it("decodes a GeoJSON point into a Geometry", () => {
    const geo = decode(GeometryFromGeoJSON)(point)
    expect(geo).toBeInstanceOf(Geometry)
    expect(geo).toBeInstanceOf(GeometryPoint)
  })

  it("round-trips through GeoJSON", () => {
    expect(encode(GeometryFromGeoJSON)(decode(GeometryFromGeoJSON)(point))).toEqual(point)
  })

  it("decodes a polygon", () => {
    const polygon = {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0]
        ]
      ]
    }
    expect(encode(GeometryFromGeoJSON)(decode(GeometryFromGeoJSON)(polygon))).toEqual(polygon)
  })

  it("rejects an unknown geometry type", () => {
    expect(
      Result.isFailure(decodeResult(GeometryFromGeoJSON)({ type: "Nope", coordinates: [] }))
    ).toBe(true)
  })
})

describe("Table & RecordIdRange codecs", () => {
  it("TableFromString round-trips a table name", () => {
    const t = decode(TableFromString)("user")
    expect(t).toBeInstanceOf(Table)
    expect(encode(TableFromString)(t)).toBe("user")
  })

  it("FromSelf guards accept Table and RecordIdRange instances", () => {
    expect(decode(TableFromSelf)(new Table("user"))).toBeInstanceOf(Table)
    const range = new RecordIdRange("reading", new BoundIncluded(1), new BoundIncluded(5))
    expect(decode(RecordIdRangeFromSelf)(range)).toBeInstanceOf(RecordIdRange)
  })
})

describe("FromSelf guards", () => {
  it("DatetimeFromSelf accepts a DateTime instance", () => {
    const d = new DateTime("2026-01-02T03:04:05.000Z")
    expect(decode(DatetimeFromSelf)(d)).toBe(d)
  })

  it("GeometryFromSelf accepts any geometry subtype and rejects non-geometry", () => {
    const p = new GeometryPoint([1, 2])
    expect(decode(GeometryFromSelf)(p)).toBe(p)
    expect(Result.isFailure(decodeUnknownResult(GeometryFromSelf)({ not: "a geometry" }))).toBe(
      true
    )
  })
})

describe("failure messages", () => {
  it.each<[string, Schema.Codec<unknown, unknown>, unknown, string]>([
    [
      "RecordIdFromString",
      RecordIdFromString,
      "nocolon",
      'Expected a "table:id" record id, received "nocolon"'
    ],
    [
      "DurationFromString",
      DurationFromString,
      "nope",
      'Expected a duration string, e.g. "1h30m", received "nope"'
    ],
    [
      "DecimalFromString",
      DecimalFromString,
      " xyz ",
      'Expected a decimal string, received " xyz "'
    ],
    [
      "DecimalFromString (huge exponent)",
      DecimalFromString,
      "1e1000000000",
      'Expected a representable decimal, received "1e1000000000"'
    ],
    ["UuidFromString", UuidFromString, "nope", 'Expected a UUID string, received "nope"'],
    [
      "DatetimeFromString",
      DatetimeFromString,
      "nope",
      'Expected an ISO datetime string, received "nope"'
    ],
    ["DatetimeFromDate", DatetimeFromDate, new Date(NaN), "Expected a valid Date"],
    [
      "GeometryFromGeoJSON",
      GeometryFromGeoJSON,
      { type: "Point" },
      "Expected a valid GeoJSON geometry"
    ]
  ])("%s reports its custom decode message", (_, schema, input, message) => {
    expect(failureMessage(decodeUnknownResult(schema)(input))).toBe(message)
  })

  it.each([null, undefined, true])("RecordIdFromParts rejects the id %s", (id) => {
    expect(failureMessage(decodeUnknownResult(RecordIdFromParts)({ table: "a", id }))).toBe(
      "Expected a valid record id value"
    )
  })

  it("RecordIdFromString rejects encoding a complex id", () => {
    const result = Schema.encodeResult(RecordIdFromString)(new RecordId("reading", ["temp", 42]))
    expect(failureMessage(result)).toBe("RecordIdFromString supports string/number ids only")
  })

  it.each<[string, Schema.Codec<unknown, unknown>]>([
    ["RecordId", RecordIdFromSelf],
    ["Duration", DurationFromSelf],
    ["Decimal", DecimalFromSelf],
    ["Uuid", UuidFromSelf],
    ["DateTime", DatetimeFromSelf],
    ["Geometry", GeometryFromSelf],
    ["Table", TableFromSelf],
    ["RecordIdRange", RecordIdRangeFromSelf]
  ])("the %s guard names the expected class", (name, schema) => {
    expect(failureMessage(decodeUnknownResult(schema)({}))).toBe(`Expected ${name}`)
  })

  it("checks the encoded type before running the transform", () => {
    expect(failureMessage(decodeUnknownResult(DecimalFromString)(1))).toBe("Expected string")
  })

  it("an SDK constructor that throws is a typed failure, not a defect", () => {
    const error = Effect.runSync(
      Effect.flip(Schema.decodeUnknownEffect(DurationFromString)("nope"))
    )
    expect(error._tag).toBe("SchemaError")
  })
})

describe("composition", () => {
  const Model = Schema.Struct({
    id: RecordIdFromString,
    tags: Schema.Array(UuidFromString),
    ttl: Schema.optional(DurationFromString)
  })

  it("infers the decoded and encoded types", () => {
    expectTypeOf<typeof Model.Type>().toEqualTypeOf<{
      readonly id: RecordId
      readonly tags: ReadonlyArray<Uuid>
      readonly ttl?: Duration | undefined
    }>()
    expectTypeOf<typeof Model.Encoded>().toEqualTypeOf<{
      readonly id: string
      readonly tags: ReadonlyArray<string>
      readonly ttl?: string | undefined
    }>()
    expectTypeOf<typeof Model.DecodingServices>().toEqualTypeOf<never>()
    expectTypeOf<typeof Model.EncodingServices>().toEqualTypeOf<never>()
  })

  it("round-trips inside Struct, Array and optional", () => {
    const full = { id: "user:1", tags: ["0190d2fd-0000-7000-8000-000000000000"], ttl: "1h30m" }
    const decoded = decode(Model)(full)
    expect(decoded.id).toBeInstanceOf(RecordId)
    expect(decoded.tags[0]).toBeInstanceOf(Uuid)
    expect(decoded.ttl).toBeInstanceOf(Duration)
    expect(encode(Model)(decoded)).toEqual(full)

    const withoutTtl = { id: "user:1", tags: [] }
    expect(encode(Model)(decode(Model)(withoutTtl))).toEqual(withoutTtl)
  })

  it("reports the custom message with the path of the failing field", () => {
    const message = failureMessage(decodeResult(Model)({ id: "user:1", tags: ["nope"] }))
    expect(message).toContain('Expected a UUID string, received "nope"')
    expect(message).toContain('at ["tags"][0]')
  })
})
