import type { Schema } from "effect"
import type { Decimal, Duration, RecordId, Uuid } from "surrealdb"

/**
 * Bidirectional `Schema` codecs bridging SurrealDB scalar types and plain TS values.
 * These back the repository's encode/decode and are reusable in any model `Schema`.
 */

// TODO(v1): implement each transform with `Schema.transformOrFail` over the SDK scalar classes.
export declare const RecordIdFromString: Schema.Schema<RecordId, string>
export declare const DurationFromString: Schema.Schema<Duration, string>
export declare const DecimalFromString: Schema.Schema<Decimal, string>
export declare const UuidFromString: Schema.Schema<Uuid, string>
