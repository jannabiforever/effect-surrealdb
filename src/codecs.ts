import { Effect, Schema, SchemaIssue, SchemaTransformation } from "effect"
import type { SchemaAST } from "effect"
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
//
// The `expected` annotation names the class in error messages; without it a failed `instanceOf`
// reports `Expected <Declaration>`.
// -------------------------------------------------------------------------------------------------

/** A `RecordId` instance, unchanged. */
export const RecordIdFromSelf: Schema.Codec<RecordId> = Schema.instanceOf(RecordId, {
  expected: "RecordId"
})

/** A `Duration` instance, unchanged. */
export const DurationFromSelf: Schema.Codec<Duration> = Schema.instanceOf(Duration, {
  expected: "Duration"
})

/** A `Decimal` instance, unchanged. */
export const DecimalFromSelf: Schema.Codec<Decimal> = Schema.instanceOf(Decimal, {
  expected: "Decimal"
})

/** A `Uuid` instance, unchanged. */
export const UuidFromSelf: Schema.Codec<Uuid> = Schema.instanceOf(Uuid, { expected: "Uuid" })

/** A `DateTime` instance, unchanged. */
export const DatetimeFromSelf: Schema.Codec<DateTime> = Schema.instanceOf(DateTime, {
  expected: "DateTime"
})

/** A `Geometry` instance (any geometry kind), unchanged. */
export const GeometryFromSelf: Schema.Codec<Geometry> = Schema.instanceOf(Geometry, {
  expected: "Geometry"
})

/** A `Table` instance, unchanged. */
export const TableFromSelf: Schema.Codec<Table> = Schema.instanceOf(Table, { expected: "Table" })

/** A `RecordIdRange` instance (e.g. `reading:1..=5`), unchanged. */
export const RecordIdRangeFromSelf: Schema.Codec<RecordIdRange> = Schema.instanceOf(RecordIdRange, {
  expected: "RecordIdRange"
})

// -------------------------------------------------------------------------------------------------
// FromString — string transforms
// -------------------------------------------------------------------------------------------------

const fail = (message: string, input: unknown, options: SchemaAST.ParseOptions) =>
  Effect.fail(new SchemaIssue.InvalidValue({ message }, input, options))

/**
 * `RecordId` ↔ `"table:id"`.
 *
 * Basic mapping: the id part is treated as a plain string (or number) and joined unescaped, so it
 * round-trips for simple ids. Complex ids (arrays, objects, ranges) are out of scope here — use
 * `RecordIdFromSelf` with the SDK value for those.
 */
export const RecordIdFromString: Schema.Codec<RecordId, string> = Schema.String.pipe(
  Schema.decodeTo(
    RecordIdFromSelf,
    SchemaTransformation.transformEffect<RecordId, string>({
      decode: (s, options) => {
        const i = s.indexOf(":")
        if (i <= 0 || i >= s.length - 1) {
          return fail(`Expected a "table:id" record id, received ${JSON.stringify(s)}`, s, options)
        }
        return Effect.succeed(new RecordId(s.slice(0, i), s.slice(i + 1)))
      },
      encode: (r, options) => {
        const id = r.id
        if (typeof id !== "string" && typeof id !== "number" && typeof id !== "bigint") {
          return fail("RecordIdFromString supports string/number ids only", r, options)
        }
        return Effect.succeed(`${r.table.name}:${id}`)
      }
    })
  )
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
export const RecordIdFromParts: Schema.Codec<RecordId, RecordIdParts> = Schema.Struct({
  table: Schema.String,
  id: Schema.Unknown
}).pipe(
  Schema.decodeTo(
    RecordIdFromSelf,
    SchemaTransformation.transformEffect({
      decode: (parts, options) => {
        try {
          return Effect.succeed(new RecordId(parts.table, parts.id as RecordIdValue))
        } catch {
          return fail("Expected a valid record id value", parts, options)
        }
      },
      encode: (r) => Effect.succeed({ table: r.table.name, id: r.id })
    })
  )
)

/** `Duration` ↔ human-readable string, e.g. `"1h30m"`. */
export const DurationFromString: Schema.Codec<Duration, string> = Schema.String.pipe(
  Schema.decodeTo(
    DurationFromSelf,
    SchemaTransformation.transformEffect({
      decode: (s, options) => {
        try {
          return Effect.succeed(new Duration(s))
        } catch {
          return fail(
            `Expected a duration string, e.g. "1h30m", received ${JSON.stringify(s)}`,
            s,
            options
          )
        }
      },
      encode: (d) => Effect.succeed(d.toString())
    })
  )
)

// Decimal's constructor silently yields 0 for unparseable input, so validate the shape first.
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** `Decimal` ↔ string. Encodes to the canonical form (trailing fractional zeros trimmed). */
export const DecimalFromString: Schema.Codec<Decimal, string> = Schema.String.pipe(
  Schema.decodeTo(
    DecimalFromSelf,
    SchemaTransformation.transformEffect({
      decode: (s, options) => {
        const trimmed = s.trim()
        if (!DECIMAL_PATTERN.test(trimmed)) {
          return fail(`Expected a decimal string, received ${JSON.stringify(s)}`, s, options)
        }
        try {
          return Effect.succeed(new Decimal(trimmed))
        } catch {
          return fail(`Expected a representable decimal, received ${JSON.stringify(s)}`, s, options)
        }
      },
      encode: (d) => Effect.succeed(d.toString())
    })
  )
)

/** `Uuid` ↔ string. */
export const UuidFromString: Schema.Codec<Uuid, string> = Schema.String.pipe(
  Schema.decodeTo(
    UuidFromSelf,
    SchemaTransformation.transformEffect({
      decode: (s, options) => {
        try {
          return Effect.succeed(new Uuid(s))
        } catch {
          return fail(`Expected a UUID string, received ${JSON.stringify(s)}`, s, options)
        }
      },
      encode: (u) => Effect.succeed(u.toString())
    })
  )
)

/** `Table` ↔ its name string. */
export const TableFromString: Schema.Codec<Table, string> = Schema.String.pipe(
  Schema.decodeTo(
    TableFromSelf,
    SchemaTransformation.transform({
      decode: (s) => new Table(s),
      encode: (t) => t.name
    })
  )
)

/** `DateTime` ↔ ISO 8601 string. */
export const DatetimeFromString: Schema.Codec<DateTime, string> = Schema.String.pipe(
  Schema.decodeTo(
    DatetimeFromSelf,
    SchemaTransformation.transformEffect({
      decode: (s, options) => {
        try {
          return Effect.succeed(new DateTime(s))
        } catch {
          return fail(`Expected an ISO datetime string, received ${JSON.stringify(s)}`, s, options)
        }
      },
      encode: (d) => Effect.succeed(d.toISOString())
    })
  )
)

/** `DateTime` ↔ native JS `Date` (nanosecond precision is lost on the `Date` side). */
export const DatetimeFromDate: Schema.Codec<DateTime, Date> = Schema.instanceOf(Date, {
  expected: "Date"
}).pipe(
  Schema.decodeTo(
    DatetimeFromSelf,
    SchemaTransformation.transformEffect({
      decode: (date, options) => {
        try {
          return Effect.succeed(new DateTime(date))
        } catch {
          return fail("Expected a valid Date", date, options)
        }
      },
      encode: (d) => Effect.succeed(d.toDate())
    })
  )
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

const GeoJsonGeometrySchema: Schema.Codec<GeoJsonGeometry> = Schema.declare(
  (input: unknown): input is GeoJsonGeometry =>
    typeof input === "object" &&
    input !== null &&
    "type" in input &&
    typeof (input as { type: unknown }).type === "string" &&
    GEOJSON_TYPES.has((input as { type: string }).type),
  { expected: "GeoJSON geometry" }
)

/** `Geometry` (any kind) ↔ a GeoJSON geometry object, via the SDK's `fromJSON` / `toJSON`. */
export const GeometryFromGeoJSON: Schema.Codec<Geometry, GeoJsonGeometry> =
  GeoJsonGeometrySchema.pipe(
    Schema.decodeTo(
      GeometryFromSelf,
      SchemaTransformation.transformEffect({
        decode: (json, options) => {
          try {
            return Effect.succeed(
              Geometry.fromJSON(json as Parameters<typeof Geometry.fromJSON>[0])
            )
          } catch {
            return fail("Expected a valid GeoJSON geometry", json, options)
          }
        },
        encode: (geometry) => Effect.succeed(geometry.toJSON() as GeoJsonGeometry)
      })
    )
  )
