# Good practices and common denominators – live folder review, 2026-11-26

Empirical findings from reviewing every chart in six real UNCTAD Datawrapper folders
(`464125` ASEAN, `464017` COMESA, `464305` Comoros, `462921` Lao PDR, `460832`, `455356`
plastics-trade) via `GET /v3/charts?folderId=<id>` and `GET /v3/charts/{id}` – not
inferred from documentation, read directly off real, currently-published charts. These
are conventions, not settings `lint` enforces – useful for judging whether a new chart
"looks like the others", which none of the 11 settings or text rules capture on their
own.

## Conventions seen on nearly every real bar/column chart

- **The ordinary-series default sequence is UN blue, UN yellow, UN dark
  blue, UN dark yellow, purple, green – light blue last, warm grey never**
  (superseding the 2026-11-26 theme-matching order entirely) – confirmed
  2026-11-30 across three separate real corrections in one review session,
  each initially left as "maybe just this case" until the pattern was
  clear enough to state as the general rule directly: a single-series
  chart (`f2hY9`, rendered dark blue instead of UN blue), a 2-series chart
  (`SSJED`, "two blues" instead of blue/yellow), then a 3-series chart
  (`8XD3d`, light blue read poorly against the chart's own light-blue
  background). `SERIES_PALETTE` in `src/datawrapper-constants.js` now
  carries this order directly – `assignPalette()` no longer needs
  per-series-count special cases, since the general sequence already
  starts UN_BLUE → UN_YELLOW. Light blue is demoted to a last-resort 7th
  slot, not removed outright ("usually avoid", not "never use") – it
  still covers the rare 7-series chart.
- **`visualize['value-label-visibility']: 'always'`** – data values are shown directly
  on the bars, not left to hover-only tooltips. Seen on every bar-family chart sampled
  except the one abandoned draft (see below). **Conditional on the labels actually
  fitting, not an unconditional rule** – confirmed directly by the user 2026-11-30 on a
  5-category chart (`DfGlT`): enabling "always" made sense there specifically because
  five short column labels don't overflow the chart, not because "always" is simply the
  right default for every chart regardless of category count or label length. Check
  that labels won't crowd or overlap before turning this on, rather than applying it
  reflexively. **Second confirmed case, the inverse direction**: `SSJED` (10 grouped
  bars, 2 series, 3-digit values) – the user explicitly set this one to "on hover" only,
  because always-on 3-digit value labels across 10 bars read as too busy. Few short
  labels → "always" is fine; many bars and/or long (3+ digit) numbers → prefer hover.
- **A y-axis/vertical-axis custom max needs headroom above the actual data max, and
  the right value to use isn't a fixed formula** – confirmed 2026-11-30 on `SSJED`:
  the tallest bar reached 1 199, Datawrapper's automatic scale topped out at 1 200 with
  no room for one more tick line above the data, and simply rounding up to the next
  "nice" number (1 200) wasn't enough either – it had to be set all the way to 1 500 to
  get a new, readable tick line above the tallest bar. Datawrapper's own tick-step
  algorithm picks round numbers based on the whole range, not a fixed rounding rule, so
  the right headroom value varies chart to chart (sometimes +1, sometimes +300) –
  check the rendered chart after setting a custom max, don't assume a single rounding
  rule generalizes.
- **Vertical (column) charts read better than horizontal bars when there are few,
  short-labelled categories** – confirmed 2026-11-30: the user switched `DfGlT` (5
  economy groups, average biodiversity-export share) from `d3-bars` (horizontal) to
  Columns (vertical) for exactly this reason. Horizontal bars remain the better choice
  for more categories or longer labels (the category text needs the horizontal room).
  A judgment call on category count/label length, not a fixed threshold.
- **`visualize['sort-by']: 'first'`** – bars sorted by the first/largest series by
  default, unless there's a specific reason for a different order (e.g. one chart used
  `sort-by: 'Developing economies'` to sort by a particular series instead of the
  first).
- **`thick: true`** on charts with few bars/groups (confirmed: a 2-category COMESA
  licensing chart, a 2-series portal-coverage chart), `thick: false` on charts with
  more series or categories – matches the existing "thick bars for few-to-moderate
  rows" guidance in `SKILL.md`'s "Preparing a chart directly" checklist. That
  guidance's own threshold was broadened 2026-11-27 after a real 10-row single-series
  bar chart also read better thick – not just the 2–3-row case these folder examples
  showed.
- **Value labels placed inside the bar/column, not floating above it** – confirmed
  2026-11-27: a label sitting above a column makes the column look taller than its
  real value, since the label's own height visually extends it. Set the chart type's
  value-label placement field to `'inside'` by default for column-type charts.
- **Separating lines between bars/groups** – worth considering on a multi-series bar
  chart with many categories to help the eye track which bars group together; not a
  default, and often unnecessary on a single-series chart or one with few categories.
- **Manually switching chart type in the editor (e.g. `d3-bars` → Columns) does not
  carry every one of the 11 standard settings over** – confirmed 2026-11-30 on `DfGlT`:
  `buildBaseMetadata()` already sets `visualize['y-grid-labels']: 'inside'`, but
  switching the measure axis from `d3-bars`' horizontal x-axis to Columns' vertical
  y-axis moved the "inside/outside" label-position control to a different field the
  base metadata patch never touched, so it silently reset to the type's own default
  (outside) and had to be re-set by hand. **Re-check all 11 settings in the editor
  after any manual chart-type switch, not just the axis orientation** (see the
  `grouped-column-chart` transpose finding in `TODO.md` for a related, earlier case of
  a type switch silently changing something that isn't obvious from the metadata alone).
- **Percentage data needs its Number format explicitly set to show `%`, on both the
  axis and the value labels – it is never automatic just because the underlying values
  are percentages.** Confirmed on `DfGlT`'s fix: Number format defaulted to a bare `0`
  (digits with no `%` sign) until set to `0%` by hand on both the vertical-axis field
  and the value-labels field (the latter can also be set to "Same as vertical axis").
  Re-check this specifically whenever a chart's data is a percentage and whenever the
  chart type is switched (per the point above), since a type switch can reset this too.

## The benchmark-line annotation pattern

Seen on a real Lao PDR productive-capacities chart (`yM0wn`): a group/peer benchmark
value is shown as a dashed vertical reference line plus a matching text label, not as
an extra bar or a note-only mention:

```json
"range-annotations": [{
  "id": "ldcsAsiaLine", "type": "x", "display": "line", "strokeType": "dashed",
  "strokeWidth": 2, "color": "#4C4847",
  "position": { "x0": "37.8", "x1": "37.8", "y0": "0", "y1": "1" }
}],
"text-annotations": [{
  "text": "LDCs: Asia 37.8", "bold": true, "size": 16, "align": "tc",
  "color": "#4C4847", "position": { "x": "37.8014", "y": "100%", "rowOffset": -33 }
}]
```

A vertical line is `x0 === x1`; a horizontal one would be `y0 === y1` with `type: 'y'`.
Worth reaching for whenever a chart's point is "how does X compare to the group
average/peer benchmark" rather than building a second series just to show one number.

## Marking a forecast/nowcast period – a shaded range reads better than a line

A single dashed vertical line at the actual/forecast boundary (the benchmark-line
pattern above, adapted) works, but a **shaded range highlight** spanning the whole
forecast period, with a short text label (e.g. `"Nowcast"`), reads more clearly and is
more robust – confirmed 2026-11-30 on a real chart (`f2hY9`, world merchandise exports
with a 2026 UNCTAD nowcast point): the user replaced a dashed-line-plus-"2026 = nowcast"
label with a `type: 'Range'` highlight (not `type: 'Line'`) covering the forecast dates
and a plain `"Nowcast"` text annotation next to it, and dropped a now-redundant
`"(2026 nowcast)"` parenthetical from the subtitle since the shaded band + label + a
notes-field sentence already say it. **This is a technique to reach for, not a template
to copy verbatim** – the exact date range a "forecast" period covers and how the label
is worded are real per-chart judgment calls, not fixed values. One correctness lesson
from the same edit: don't describe an *annotation's own rendering choice* (e.g. "dotted
segment") in the chart's public-facing notes text as if it were a property of the
underlying data – say what the data actually is ("2026 is nowcast data"), not how the
chart happens to draw attention to it.

## Notes and source conventions actually in use

- Multi-fact notes fields use `<br />` between facts rather than one run-on sentence or
  a bulleted list Datawrapper doesn't render – confirmed on a real COMESA chart's notes
  field (four separate facts, each its own `<br />`-separated line).
- `describe['source-url']` is left blank on most charts and only filled when a genuine
  public landing page exists (confirmed: UNCTADstat's Productive Capacities Index
  dataviewer, filled on three related Lao PDR charts; blank on every chart whose source
  is UNCTAD's own unpublished internal calculation).
- Source lines seen in production are close to, but not always an exact match for, the
  four documented templates – e.g. `"UN Trade and Development (UNCTAD) research 2026,
  based on desk review of legal texts and platforms."` adds context the plain templates
  don't have a slot for. `lint`'s source-line check will flag these as non-matching;
  that's a real content judgement call for the reviewer, not a bug in the checker.

## Cautions from real counter-examples found in the same review

- **Not every chart in a folder is a good one to copy from.** Folder `460832` contains
  exactly one chart (`vX09U`): `language: 'en-US'` (wrong locale), title still reading
  Datawrapper's own placeholder `"[ Insert title here ]"`, `sharing.enabled: false`,
  `y-grid-labels: 'auto'` – an abandoned draft, not a template. `lint vX09U` correctly
  reports all of this as non-compliant (see `src/datawrapper-lint.js`'s test run in the
  commit history for the exact output) – a live, concrete demonstration that `lint`
  catches what it's supposed to, and a reminder to check a chart's own compliance
  before treating it as a reference example.
- **Stale metadata survives harmlessly.** The published Comoros remittances chart
  (`zpDzx`) carries a leftover `"Comores": "#A05FB4"` key in its `color-category.map`
  alongside the correct `"Comoros (the)": "#FBAF17"` – a real, current instance of the
  "PATCH merges deeply, nothing ever tidies a map" gotcha in `references/api-gotchas.md`.
  It does no harm (nothing in the live data uses the old key) and isn't worth a one-off
  fix – published charts aren't retrofitted – but it's a useful concrete example of why
  `lint`'s palette check only flags genuinely unknown colours, not "does this map have
  extra keys".
