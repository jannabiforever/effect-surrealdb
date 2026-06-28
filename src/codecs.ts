import { ParseResult, Schema } from "effect"
import { Decimal, Duration, RecordId, Uuid } from "surrealdb"

/**
 * Bidirectional `Schema` codecs bridging SurrealDB scalar types and plain TS values.
 *
 * Each scalar comes in two forms:
 * - `*FromSelf` — validates an existing SDK instance (use inside model schemas that already
 *   hold SDK values, e.g. decoded query results).
 * - `*FromString` — transforms to/from a string, for boundaries that speak plain text (config,
 *   JSON, URL params).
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
