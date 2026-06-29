import { ParseResult, Schema } from "effect"
import {
  DateTime,
  Decimal,
  Duration,
  Geometry,
  RecordId,
  RecordIdRange,
  Table,
  Uuid
} from "surrealdb"
import type { RecordIdValue } from "surrealdb"

/**
 * Bidirectional `Schema` codecs bridging SurrealDB scalar types and plain TS values.
 *
 * Each scalar comes in a `*FromSelf` form that validates an existing SDK instance (use inside model
 * schemas that already hold SDK values, e.g. decoded query results), plus one or more transforms to
 * a plain representation (`*FromString`, `DatetimeFromDate`, `GeometryFromGeoJSON`) for boundaries
 * that speak plain text or JSON.
 */

// -------------------------------------------------------------------------------------------------
// FromSelf — instance guards
// -------------------------------------------------------------------------------------------------

/** A `RecordId` instance, unchanged. */
export const RecordIdFromSelf: Schema.Schema<RecordId> = Schema.instanceOf(RecordId)

/** A `Duration` instance, unchanged. */
export const DurationFromSelf: Schema.Schema<Duration> = Schema.instanceOf(Duration)

/** A `Decimal` instance, unchanged. */
export const DecimalFromSelf: Schema.Schema<Decimal> = Schema.instanceOf(Decimal)

/** A `Uuid` instance, unchanged. */
export const UuidFromSelf: Schema.Schema<Uuid> = Schema.instanceOf(Uuid)

/** A `DateTime` instance, unchanged. */
export const DatetimeFromSelf: Schema.Schema<DateTime> = Schema.instanceOf(DateTime)

/** A `Geometry` instance (any geometry kind), unchanged. */
export const GeometryFromSelf: Schema.Schema<Geometry> = Schema.instanceOf(Geometry)

/** A `Table` instance, unchanged. */
export const TableFromSelf: Schema.Schema<Table> = Schema.instanceOf(Table)

/** A `RecordIdRange` instance (e.g. `reading:1..=5`), unchanged. */
export const RecordIdRangeFromSelf: Schema.Schema<RecordIdRange> = Schema.instanceOf(RecordIdRange)

// -------------------------------------------------------------------------------------------------
// FromString — string transforms
// -------------------------------------------------------------------------------------------------

/**
 * `RecordId` ↔ `"table:id"`.
 *
 * Basic mapping: the id part is treated as a plain string (or number) and joined unescaped, so it
 * round-trips for simple ids. Complex ids (arrays, objects, ranges) are out of scope here — use
 * `RecordIdFromSelf` with the SDK value for those.
 */
export const RecordIdFromString: Schema.Schema<RecordId, string> = Schema.transformOrFail(
  Schema.String,
  RecordIdFromSelf,
  {
    strict: true,
    decode: (s, _, ast) => {
      const i = s.indexOf(":")
      if (i <= 0 || i >= s.length - 1) {
        return ParseResult.fail(
          new ParseResult.Type(
            ast,
            s,
            `Expected a "table:id" record id, received ${JSON.stringify(s)}`
          )
        )
      }
      return ParseResult.succeed(new RecordId(s.slice(0, i), s.slice(i + 1)))
    },
    encode: (r, _, ast) => {
      const id = r.id
      if (typeof id !== "string" && typeof id !== "number" && typeof id !== "bigint") {
        return ParseResult.fail(
          new ParseResult.Type(ast, r, "RecordIdFromString supports string/number ids only")
        )
      }
      return ParseResult.succeed(`${r.table.name}:${id}`)
    }
  }
)

/** A record id split into its table and id parts. */
export interface RecordIdParts {
  readonly table: string
  readonly id: unknown
}

/**
 * `RecordId` ↔ `{ table, id }`. Unlike {@link RecordIdFromString}, this round-trips ids of any
 * shape (string, number, array, object) without string escaping.
 */
export const RecordIdFromParts: Schema.Schema<RecordId, RecordIdParts> = Schema.transformOrFail(
  Schema.Struct({ table: Schema.String, id: Schema.Unknown }),
  RecordIdFromSelf,
  {
    strict: true,
    decode: (parts) => ParseResult.succeed(new RecordId(parts.table, parts.id as RecordIdValue)),
    encode: (r) => ParseResult.succeed({ table: r.table.name, id: r.id })
  }
)

/** `Duration` ↔ human-readable string, e.g. `"1h30m"`. */
export const DurationFromString: Schema.Schema<Duration, string> = Schema.transformOrFail(
  Schema.String,
  DurationFromSelf,
  {
    strict: true,
    decode: (s, _, ast) => {
      try {
        return ParseResult.succeed(new Duration(s))
      } catch {
        return ParseResult.fail(
          new ParseResult.Type(
            ast,
            s,
            `Expected a duration string, e.g. "1h30m", received ${JSON.stringify(s)}`
          )
        )
      }
    },
    encode: (d) => ParseResult.succeed(d.toString())
  }
)

// Decimal's constructor silently yields 0 for unparseable input, so validate the shape first.
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** `Decimal` ↔ string. Encodes to the canonical form (trailing fractional zeros trimmed). */
export const DecimalFromString: Schema.Schema<Decimal, string> = Schema.transformOrFail(
  Schema.String,
  DecimalFromSelf,
  {
    strict: true,
    decode: (s, _, ast) => {
      const trimmed = s.trim()
      if (!DECIMAL_PATTERN.test(trimmed)) {
        return ParseResult.fail(
          new ParseResult.Type(ast, s, `Expected a decimal string, received ${JSON.stringify(s)}`)
        )
      }
      return ParseResult.succeed(new Decimal(trimmed))
    },
    encode: (d) => ParseResult.succeed(d.toString())
  }
)

/** `Uuid` ↔ string. */
export const UuidFromString: Schema.Schema<Uuid, string> = Schema.transformOrFail(
  Schema.String,
  UuidFromSelf,
  {
    strict: true,
    decode: (s, _, ast) => {
      try {
        return ParseResult.succeed(new Uuid(s))
      } catch {
        return ParseResult.fail(
          new ParseResult.Type(ast, s, `Expected a UUID string, received ${JSON.stringify(s)}`)
        )
      }
    },
    encode: (u) => ParseResult.succeed(u.toString())
  }
)

/** `Table` ↔ its name string. */
export const TableFromString: Schema.Schema<Table, string> = Schema.transformOrFail(
  Schema.String,
  TableFromSelf,
  {
    strict: true,
    decode: (s) => ParseResult.succeed(new Table(s)),
    encode: (t) => ParseResult.succeed(t.name)
  }
)

/** `DateTime` ↔ ISO 8601 string. */
export const DatetimeFromString: Schema.Schema<DateTime, string> = Schema.transformOrFail(
  Schema.String,
  DatetimeFromSelf,
  {
    strict: true,
    decode: (s, _, ast) => {
      try {
        return ParseResult.succeed(new DateTime(s))
      } catch {
        return ParseResult.fail(
          new ParseResult.Type(
            ast,
            s,
            `Expected an ISO datetime string, received ${JSON.stringify(s)}`
          )
        )
      }
    },
    encode: (d) => ParseResult.succeed(d.toISOString())
  }
)

/** `DateTime` ↔ native JS `Date` (nanosecond precision is lost on the `Date` side). */
export const DatetimeFromDate: Schema.Schema<DateTime, Date> = Schema.transformOrFail(
  Schema.instanceOf(Date),
  DatetimeFromSelf,
  {
    strict: true,
    decode: (date, _, ast) => {
      try {
        return ParseResult.succeed(new DateTime(date))
      } catch {
        return ParseResult.fail(new ParseResult.Type(ast, date, "Expected a valid Date"))
      }
    },
    encode: (d) => ParseResult.succeed(d.toDate())
  }
)

/** A GeoJSON geometry object — the plain encoded form of a {@link GeometryFromGeoJSON}. */
export interface GeoJsonGeometry {
  readonly type: string
  readonly coordinates?: unknown
  readonly geometries?: ReadonlyArray<GeoJsonGeometry>
}

const GEOJSON_TYPES = new Set([
  "Point",
  "LineString",
  "Polygon",
  "MultiPoint",
  "MultiLineString",
  "MultiPolygon",
  "GeometryCollection"
])

const GeoJsonGeometrySchema: Schema.Schema<GeoJsonGeometry> = Schema.declare(
  (input: unknown): input is GeoJsonGeometry =>
    typeof input === "object" &&
    input !== null &&
    "type" in input &&
    typeof (input as { type: unknown }).type === "string" &&
    GEOJSON_TYPES.has((input as { type: string }).type)
)

/** `Geometry` (any kind) ↔ a GeoJSON geometry object, via the SDK's `fromJSON` / `toJSON`. */
export const GeometryFromGeoJSON: Schema.Schema<Geometry, GeoJsonGeometry> = Schema.transformOrFail(
  GeoJsonGeometrySchema,
  GeometryFromSelf,
  {
    strict: true,
    decode: (json, _, ast) => {
      try {
        return ParseResult.succeed(
          Geometry.fromJSON(json as Parameters<typeof Geometry.fromJSON>[0])
        )
      } catch {
        return ParseResult.fail(
          new ParseResult.Type(ast, json, "Expected a valid GeoJSON geometry")
        )
      }
    },
    encode: (geometry) => ParseResult.succeed(geometry.toJSON() as GeoJsonGeometry)
  }
)
