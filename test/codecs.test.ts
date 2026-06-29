import { Either, Schema } from "effect"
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
import { describe, expect, it } from "vitest"
import {
  DatetimeFromDate,
  DatetimeFromSelf,
  DatetimeFromString,
  DecimalFromString,
  DurationFromString,
  GeometryFromGeoJSON,
  GeometryFromSelf,
  RecordIdFromParts,
  RecordIdFromString,
  RecordIdRangeFromSelf,
  TableFromSelf,
  TableFromString,
  UuidFromString
} from "../src/codecs.js"

const decode = <A, I>(schema: Schema.Schema<A, I>) => Schema.decodeSync(schema)
const encode = <A, I>(schema: Schema.Schema<A, I>) => Schema.encodeSync(schema)
const decodeEither = <A, I>(schema: Schema.Schema<A, I>) => Schema.decodeEither(schema)
const decodeUnknownEither = <A, I>(schema: Schema.Schema<A, I>) =>
  Schema.decodeUnknownEither(schema)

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

describe("DatetimeFromString", () => {
  const iso = "2026-01-02T03:04:05.000Z"

  it("round-trips an ISO datetime", () => {
    const d = decode(DatetimeFromString)(iso)
    expect(d).toBeInstanceOf(DateTime)
    expect(encode(DatetimeFromString)(d)).toBe(iso)
  })

  it("rejects an invalid datetime", () => {
    expect(Either.isLeft(decodeEither(DatetimeFromString)("not-a-date"))).toBe(true)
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
      Either.isLeft(decodeEither(GeometryFromGeoJSON)({ type: "Nope", coordinates: [] }))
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
    expect(Either.isLeft(decodeUnknownEither(GeometryFromSelf)({ not: "a geometry" }))).toBe(true)
  })
})
