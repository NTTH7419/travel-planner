# Places API contract version 1

PA#3 draft revised 10 December 2026: original catalog IDs throughout.
This contract adds authenticated catalog search,
filter metadata and place details under `/v1`, before their implementation.
It follows the published [data README](../../data/README.md) and the selected
[database design](../database-design.md).

**Reason for this revision:** the user requires the published place/menu
IDs directly in HTTP, tools, files and PostgreSQL, with no numeric catalog
surrogates or source-to-numeric adapter. This explicitly supersedes the
unimplemented draft's numeric-ID decision. Price ranges and opening-time
overlap search remain.
The user retains a separate filters endpoint, requires complete catalog
data at import, and retains overlap rather than continuous-open search.
This is additive: it does not change [Save Plan](save-plan.md), its error
ordering, request/response types or its existing offline fixtures.

## 1. Conventions

- All three endpoints require `Authorization: Bearer <token>`. Any signed-in
  application user can read the same catalog; group membership is irrelevant.
  Production verifies real tokens; offline fixtures use seeded tokens.
- Responses are UTF-8 JSON with `Content-Type: application/json`. All errors
  use `sendProblem` and `application/problem+json` as specified below.
- Response fields use camelCase. Clients ignore unknown response fields and
  servers ignore unknown query parameters. GET requests have no defined body
  and do not require `Content-Type` or `Idempotency-Key` headers.
- Place IDs are the exact published `places[].id` strings (for example
  `p002`); menu IDs are exact `menu_items[].item_id` strings (`p002-m1`).
  No numeric alias or redundant `sourceId` response field exists. Treat IDs
  as opaque, case-sensitive nonempty strings: no trimming, case folding,
  parsing digits or accepting numbers in their place. Look up exact catalog
  membership; do not invent a fixed range/regex that rejects a later release.
  Dataset-version IDs remain positive integers in `1..2147483647`.
- Price fields are integer VND in `0..2147483647`. Zero means free, not missing.
  Catalog prices are estimates. Reading/filtering them does not calculate
  trip spending; only `compute_cost` computes that spending.
- Catalog releases are immutable after successful import. All three
  endpoints accept optional `datasetVersionId`; omission selects the active
  ready release once for the response. Catalog identity is `(version, id)`,
  so the same string may occur in multiple releases. Details from an older
  release require its explicit version; never guess a release by ID or mix
  places/menu metadata across releases. Responses identify the chosen release.
- Only complete places in ready releases are readable. Every place has a
  ticket price, all seven weekday entries and at least one menu item. An
  empty weekday array means closed that day. Incomplete imports cannot be
  published. There are no `isCandidate` or `candidateOnly` API fields.
- Optional source values (`nameEn`, `openingHoursNote`) remain nullable.
  Photos are separately sourced assets; their absence is not invalid data.

## 2. Errors and check order

Every problem body contains `type`, `title`, `status` and `detail`. Its type
is `https://travel-planner.example/problems/` followed by one of these slugs:

| Slug              | Status | Title           | Meaning for these endpoints                                                                               |
| ----------------- | ------ | --------------- | --------------------------------------------------------------------------------------------------------- |
| `validation`      | 400    | Invalid request | One or more recognized query parameters violate this contract.                                            |
| `unauthenticated` | 401    | Not signed in   | Missing, malformed, expired or otherwise unrecognized Bearer token; also send `WWW-Authenticate: Bearer`. |
| `not-found`       | 404    | Not found       | Invalid/missing place ID, or a requested dataset version that is absent or not ready.                     |
| `internal`        | 500    | Internal error  | Unexpected failure, including no configured active ready release when the caller omitted a version.       |

Only `validation` has `errors`, with one `{ pointer, detail }` entry per
parameter problem. For these GET endpoints, the diagnostic document is
`{ "query": { ...decoded query parameters... } }`, so a pointer such as
`/query/priceLevel` identifies a query field, not a request-body field.
This convention is local to this contract; Save's pointers remain into its
JSON body. A missing parameter can still be named by its expected pointer.
Clients use `type` and pointers, not the wording of `detail`.

For search and filters, check in this order:

1. Authenticate, or return `401 unauthenticated`.
2. Validate all recognized query parameters and applicable relationships;
   return `400 validation` with all errors if any fail.
3. Resolve the requested/active ready release; a valid but unavailable
   explicit version returns `404 not-found` with detail `No such dataset version`.
4. Read the catalog and return `200`, or `500 internal` on unexpected failure.

For details: authenticate first, validate the recognized datasetVersionId
query (400 for malformed/repeated values), resolve the requested/active ready
release (404 for an unavailable explicit version), then look up the exact
decoded path string in that release. Missing/unknown/case-changed/noncatalog
IDs, including decimal strings such as `1`, return 404 with detail
`No such place`. Never disclose existence in a different release. Missing
active configuration is 500, as for search. Unknown query fields are ignored.

An internal error always uses detail `Something went wrong on our side`.
Do not expose database errors, paths, stack traces or credentials. A search
with no matches is `200`, not `404`.

## 3. Resources

### DatasetVersion

| Field              | Type and meaning                                            |
| ------------------ | ----------------------------------------------------------- |
| `id`               | Positive numeric release ID.                                |
| `label`            | Nonempty application label for the imported release.        |
| `publisherVersion` | Publisher's version string, or `null` if none was supplied. |
| `checkedAt`        | Publisher's check date as `YYYY-MM-DD`.                     |

The current files give a check date of `2026-11-24`, not a separate official
version. The offline fixture label below is an application label.

### PlaceSummary

All fields in this table are required, including fields whose value may be null.

| Field                    | Type and meaning                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `id`                     | Exact original place ID string, for example `p001`; scoped to the response dataset version. |
| `name`, `nameEn`         | Vietnamese name string and English name string or `null`.                                   |
| `category`, `categoryVi` | Category code and publisher's Vietnamese label.                                             |
| `district`, `address`    | Publisher's district name and complete address.                                             |
| `lat`, `lon`             | Finite WGS84 coordinate numbers in valid latitude/longitude ranges.                         |
| `coordPrecision`         | `poi` or `street`, preserving source accuracy.                                              |
| `indoorOutdoor`          | `indoor` or `outdoor`.                                                                      |
| `ticketPriceVnd`         | Nonnegative integer admission price, including zero.                                        |
| `priceLevel`             | Integer 1-4 describing the publisher's usual spending band.                                 |
| `typicalDurationMin`     | Positive integer usual visit duration in minutes.                                           |
| `menuItemCount`          | Positive integer count of all menu items at the place.                                      |
| `thumbnail`              | First photo in display order as a Photo, or `null`.                                         |

Category codes are `art_culture`, `cafe`, `entertainment`, `landmark`,
`market`, `museum`, `nightlife`, `park_nature`, `religious_site`, `restaurant`,
`shopping_mall` and `street_food`. Labels and district names come from the
selected catalog release, retaining the publisher's old district names.

### PlaceDetail

PlaceDetail contains every PlaceSummary field and the following required fields:

| Field              | Type and meaning                                                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `datasetVersion`   | DatasetVersion containing this place.                                                                                                                                                                |
| `description`      | Published description string.                                                                                                                                                                        |
| `openingHours`     | Object with exactly `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, `sun`; each value is an array of `[start, end]` time-string pairs, preserving every period and extended closing hours such as `26:00`. |
| `openingHoursNote` | Published note string or `null`; not executable opening-hour logic.                                                                                                                                  |
| `interests`        | Array of published interest codes, without duplicates.                                                                                                                                               |
| `sources`          | Nonempty array of `{ url: string, covers: string[] }` source records.                                                                                                                                |
| `photos`           | Photo array in display order; `[]` is allowed.                                                                                                                                                       |
| `menu`             | Nonempty MenuItem array ordered by exact string itemId in ascending ordinal order (PostgreSQL C collation), not numeric suffix order.                                                                |

Photo is `{ url: string, attribution: string, license: string }`; all three
strings are nonempty. URLs are absolute HTTP(S) URLs. The first `photos`
entry equals `thumbnail`; an empty array implies `thumbnail: null`.

PA#5 B2 publishes openly licensed Commons photos because the PA#3 release
contained only placeholders. A separate catalog operation imports these assets
for a ready dataset version that matches the publisher's place-file checksum.
It preserves an existing place gallery and preserves the publisher's order
among eligible photos. Eligibility requires a Wikimedia Commons file page,
an author, and an explicit supported Creative Commons license or public-domain
label in the published metadata. The displayed credit links to the file page
and, when available, the license. When no asset is available or an image fails
to load, the browser shows its existing category illustration. The Photo
response shape and the photo-free offline fixture are preserved.

MenuItem is `{ itemId: string, name: string, kind: string, priceVnd: number }`.
Its itemId is the exact published item_id; no second sourceId field exists, and
`kind` is `ticket`, `food`, `drink` or `service`. A menu entry always belongs
to this place. Prices are nonnegative integer VND. One-item menus are valid;
do not require three items at attractions.

Admission is already represented by menu items, sometimes as a `service`
rather than `ticket`. Never add `ticketPriceVnd` to selected-item spending.
Neither details nor search supplies a computed trip total or per-person cost.

## 4. Endpoints

### 4.1 GET /v1/places

Search one ready catalog release. Query parameters are optional except that
the opening-time triple is all-or-none.

| Parameter                                | Rule/default                                                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `datasetVersionId`                       | Positive ID; omitted means the active ready release.                                                                                                                   |
| `q`                                      | Trim and normalize to Unicode NFC; at most 200 Unicode code points after normalization. Empty/whitespace-only means no name filter.                                    |
| `category`                               | One category code listed above; exact lowercase spelling.                                                                                                              |
| `district`                               | Trim and normalize to NFC; nonempty, at most 100 Unicode code points. Exact match against the normalized district name. A well-formed unknown name returns no matches. |
| `priceLevel`                             | One integer 1-4, exact match.                                                                                                                                          |
| `minTicketPriceVnd`, `maxTicketPriceVnd` | Optional inclusive admission-price bounds, each a nonnegative integer VND.                                                                                             |
| `minMenuPriceVnd`, `maxMenuPriceVnd`     | Optional inclusive selected-menu-price bounds, each a nonnegative integer VND; see below.                                                                              |
| `openWeekday`                            | `mon`, `tue`, `wed`, `thu`, `fri`, `sat` or `sun`; required with both time fields.                                                                                     |
| `openFrom`                               | Zero-padded `HH:MM` from `00:00` to `23:59`; required with weekday/end.                                                                                                |
| `openTo`                                 | Zero-padded `HH:MM` from `00:00` to `23:59`, or exactly `24:00`; required with weekday/start.                                                                          |
| `page`                                   | Positive integer, default 1, maximum 2147483647.                                                                                                                       |
| `pageSize`                               | Integer 1-50, default 20.                                                                                                                                              |

Numeric query values use canonical unsigned decimal digits: no sign,
whitespace, leading zeros (except `0`), exponent or fractional part. Dataset
version IDs and pagination values must be positive; price bounds may be zero. Out-of-range values are errors,
not silently clamped. A recognized parameter may occur only once; repeated
ones are validation errors even when their values are equal. Unknown query
parameters are ignored. Empty recognized values are invalid except `q`.

When both bounds of a price pair are present, minimum must not exceed
maximum. One bound alone leaves the other side unrestricted. Inverted pairs
report the error at their maximum field. The two price pairs are independent
and are combined with every other supplied filter using AND.

For `q`, compare a substring of either name after NFC normalization, Unicode
lowercasing, NFD decomposition and removal of combining marks, mapping
`đ` to `d`. Apply this folding to the query and both names. Null English
names are skipped. No address/description matching or word reordering is
implied; punctuation and internal spaces remain significant.

**Menu-price semantics:** a place matches if at least one actual menu item
has a price within all supplied menu-price bounds. Both bounds must match
the same item. A place with only 10,000 and 100,000 VND items does not match
50,000-60,000 VND merely because its overall minimum/maximum span that range.
The matching item may be any menu kind. This does not promise that every
item or a complete visit fits the range. The returned menu/count remain the
complete menu, not just the matching items.

**Opening-time semantics:** use positive-duration overlap with any actual
opening period in the selected weekly schedule. All times are local to
`Asia/Ho_Chi_Minh`; this endpoint does not infer exceptional holiday hours
from free-text notes.

- If `openTo` is later than `openFrom`, use that interval on `openWeekday`.
- If `openTo` is earlier, end on the next weekday. Equal times are invalid;
  a full day is expressed only as `00:00` to `24:00`.
- `00:00`-`24:00` still filters the chosen weekday. A place with no opening
  at any time on that day is excluded; it does not disable the time filter.
- Include previous-day spillover and next-day periods when applicable,
  including Sunday/Monday wraparound. An empty weekday entry does not erase
  spillover from the previous day's extended closing time.
- Treat intervals as half-open. For query `[qStart, qEnd)` and opening
  `[pStart, pEnd)`, match exactly when
  `max(qStart, pStart) < min(qEnd, pEnd)`. Touching at one instant is not enough.
- Inspect every period. A midday break is allowed inside the query range
  provided some other part has positive opening overlap.
- Do not expand the query using `typicalDurationMin`. This is a discovery
  filter. The plan validator separately requires the complete scheduled
  stop to fit actual opening hours.

For a precise weekly interpretation, map Monday to day 0 through Sunday to
day 6, and times to minutes. Extend an overnight query end by 1440 minutes.
Compare each source opening interval at its weekday origin and copies
shifted by -10080, 0 and +10080 minutes. Return the place once if any copy
overlaps. A place matching several periods never appears more than once.

Apply filters before counting/pagination. Order by exact place `id` string
in ascending ordinal order (PostgreSQL C collation), without numeric coercion. `total` counts all matching places before pagination; an empty
result or a page beyond the last page has `items: []` and status `200`.
Independent changes to separately sourced photos cannot change place order.

Response:

| Field              | Rule                                                    |
| ------------------ | ------------------------------------------------------- |
| `items`            | Array of PlaceSummary, at most `pageSize` entries.      |
| `page`, `pageSize` | Effective numeric values including defaults.            |
| `total`            | Nonnegative integer number of distinct matching places. |
| `datasetVersion`   | DatasetVersion resolved for this entire response.       |

### 4.2 GET /v1/places/filters

This static path is a metadata endpoint, not a `{placeId}` value. Its only
recognized query parameter is optional `datasetVersionId`, with the same
syntax and release-selection rules as search. Return `200` with:

| Field               | Rule                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `datasetVersion`    | DatasetVersion for these choices.                                                                                           |
| `categories`        | Distinct `{ value, label }` records from the selected release, using category code/`categoryVi`; sort by `value` ascending. |
| `districts`         | Distinct normalized district-name strings, sorted by Unicode code-point order.                                              |
| `priceLevels`       | Distinct available integer levels, sorted ascending.                                                                        |
| `ticketPriceBounds` | `{ minVnd, maxVnd }` over all admission prices in the release.                                                              |
| `menuPriceBounds`   | `{ minVnd, maxVnd }` over all menu-item prices in the release.                                                              |
| `weekdays`          | Exactly `["mon", "tue", "wed", "thu", "fri", "sat", "sun"]`.                                                                |
| `timeZone`          | Exactly `Asia/Ho_Chi_Minh`.                                                                                                 |
| `timeRange`         | `{ fromMin: "00:00", fromMax: "23:59", toMin: "00:00", toMax: "24:00", stepMinutes: 1, match: "overlap" }`.                 |

Metadata describes the entire ready release, not a search page or currently
filtered subset. Unknown query parameters, including search filters, do not
change these choices. Metadata price bounds describe extrema; they do not
imply an item exists at every price between them.

### 4.3 GET /v1/places/{placeId}

The path uses the exact original place ID, for example `/v1/places/p001`.
Optional `datasetVersionId` has the same syntax/validation/release selection
as search and filters; no other query fields are recognized. For a pinned
historical release use `/v1/places/p001?datasetVersionId=1`, even when another
release is active. The same ID in different releases never implies identical
hours/prices. Return 200 PlaceDetail with that release's complete menu and
opening periods. No separate menu endpoint is introduced here.

## 5. Examples and acceptance cases

### Query examples

```http
GET /v1/places?category=cafe&minMenuPriceVnd=30000&maxMenuPriceVnd=70000&page=1&pageSize=20
Authorization: Bearer <token>
```

```http
GET /v1/places?category=museum&openWeekday=tue&openFrom=11:00&openTo=14:00
Authorization: Bearer <token>
```

```http
GET /v1/places?openWeekday=mon&openFrom=00:00&openTo=24:00
Authorization: Bearer <token>
```

For a source schedule `08:00-11:30` and `13:00-17:00` on Tuesday:

| Query               | Match?                                     |
| ------------------- | ------------------------------------------ |
| Tuesday 11:00-14:00 | Yes: overlap before and after the break.   |
| Tuesday 11:30-13:00 | No: no positive overlap.                   |
| Tuesday 16:00-18:00 | Yes: overlap until 17:00.                  |
| Tuesday 17:00-18:00 | No: touching closing time is insufficient. |
| Tuesday 00:00-24:00 | Yes.                                       |

For source `p002`, Monday 00:00-24:00 does not match: Monday is closed and
Sunday ends at 17:00, so there is no spillover. Source `p053` opens until
25:00, so Monday 00:00-00:30 matches Sunday's extended period. If that
previous day's period did not exist, an otherwise fully closed Monday would
not match. Overnight ranges also inspect openings on the next weekday.

### Response examples

Identity/menu excerpt from a detail response for `/v1/places/p001` (the other
required PlaceDetail fields are omitted here only for readability):

```json
{
  "id": "p001",
  "menu": [
    {
      "itemId": "p001-m1",
      "name": "Vé thông thường (người lớn)",
      "kind": "ticket",
      "priceVnd": 60000
    }
  ]
}
```

The actual response includes the complete menu and required detail fields.
Neither level has a numeric catalog ID or a separate sourceId alias.

A search for `q=__no_place_matches_this__` against the offline fixture has
no matches. With omitted pagination/version, its successful response is:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "items": [],
  "page": 1,
  "pageSize": 20,
  "total": 0,
  "datasetVersion": {
    "id": 1,
    "label": "places-checked-2026-11-24",
    "publisherVersion": null,
    "checkedAt": "2026-11-24"
  }
}
```

With a valid token, `?priceLevel=5&pageSize=0` instead returns:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://travel-planner.example/problems/validation",
  "title": "Invalid request",
  "status": 400,
  "detail": "The query has 2 problems",
  "errors": [
    { "pointer": "/query/priceLevel", "detail": "must be an integer from 1 to 4" },
    { "pointer": "/query/pageSize", "detail": "must be an integer from 1 to 50" }
  ]
}
```

When one of the time triple is supplied, report a pointer for every missing
member. Only perform bounds/order comparisons after the individual values
are valid, to avoid duplicate errors derived from an invalid value.

## 6. Offline fixtures and contract-test requirements

When these endpoints are implemented, default `createApp()` must expose a
fresh in-memory ready catalog loaded from the unchanged published files,
without a database, network access or real model call. The current catalog
fixture has DatasetVersion `id: 1`, `label: "places-checked-2026-11-24"`,
`publisherVersion: null`, `checkedAt: "2026-11-24"`, and no photos. The
published `images` entries name files that the publisher does not distribute,
so this fixture keeps `photos` empty until photo assets are specified.

It contains 150 places, 602 menu items, 12 categories and 20 districts.
Admission extrema are 0 and 1,600,000 VND; menu extrema are 0 and 1,800,000
VND. IDs exactly equal the published strings, including leading zeroes.
Use `p999` as an absent place in this fixture, not numeric 2147483647. Numeric
body catalog IDs are invalid wherever a string is required. Dataset version
2147483647 remains absent. Verify that responses contain no sourceId alias.

The original PA#2 users/tokens, groups, plans, place IDs 1/2, menu IDs
11/12/21 and prices remain exactly as specified in Save's test-data section.
Keep those synthetic Save fixtures separate from the published ready
catalog in the legacy Save v1 fixture store only. They are not published
catalog identifiers and must not be converted to p001/p002 or exposed in PA#3. They do not appear in places
search or inflate metadata counts. This preserves existing contract tests
without representing their invented prices as published data.

New contract tests must be written from this document and published data,
call only `createApp()` and `app.inject`, and check problem `type` and
`Content-Type` as well as status. Cover at least:

- Authentication precedes malformed query/path checks on all three routes.
- Default pagination, stable ID order, empty matches and out-of-range pages.
- Each filter, their AND composition, case/accent-folded name search and
  normalized exact district matching.
- Inclusive/one-sided price bounds, zero-priced entries, inverted ranges,
  and menu bounds applying to the same actual item rather than extrema.
- Missing/malformed/repeated recognized query values, unknown parameters,
  and all applicable query error pointers in one response.
- Midday-break overlap, endpoint-touch exclusion, full-day closed/open
  weekdays, overnight input, previous-day spillover and Sunday/Monday wrap.
- Static `/filters` routing, full-release metadata and exact current bounds.
- Exact original string IDs with no numeric aliases, full menus, one-item menus, nullable optional
  source fields, empty photos and preserved extended opening hours.
- Absent/case-changed/decimal path IDs and unavailable dataset versions use
  the contracted errors; explicit historical details use that release. Add
  two ready releases sharing p001 with differing values to catch cross-release
  lookups, and verify exact ordinal place/menu ordering before pagination.
- Independent app instances and all existing Save contract tests unchanged.

Unit/import checks additionally reject missing required catalog data before
a release becomes ready. Retain defensive `isCandidate` checks for file
adapters and tools; completeness is not a model-controlled switch. Those
checks are not additional HTTP query parameters.

## 7. Compatibility

The 10 December [eval contract](eval.md) and this revised HTTP draft now
use the same original string place/menu IDs; adapters translate field names,
timestamps and member aliases, not catalog identity. No sourceId alias or
numeric catalog key is part of PA#3. Tools translate type to category and
setting to indoorOutdoor in shared services; they must not assume ignored
HTTP query fields were applied. Search overlap remains different from full
visit containment in the shared validator.

Member aliases are a separate namespace defined by
[eval.md](eval.md#application-ids-and-member-aliases). They do not replace
numeric application user/group/trip/plan IDs, and original catalog IDs such
as p001 are not member aliases. Catalog responses contain no participant
mapping; catalog identity requires no conversion to m1 or a user ID.

This file defines new read endpoints only. GET requests mutate no catalog,
plan or membership state. Only frozen Save v1 keeps its synthetic numeric
place/menu fixtures; user/group/trip/plan/version IDs remain numeric; no
changes are made to its validation or idempotency semantics. Future changes
follow Save's version policy: additive changes may stay in `/v1`; breaking
changes require a new API version. Implementation and its tests follow this
contract in subsequent work.
