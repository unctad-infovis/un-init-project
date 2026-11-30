# TODO

Repo-wide tracking of what's still unverified before a tool is trusted for
real, unsupervised use. This is a dated, append-only dev log — read it for
*why* something works the way it does, or what's still unverified, not as
a usage guide. For usage docs, see the [root README](README.md) and
[`docs/`](docs/).

## `un-init-project`

- [x] **Scaffolded projects kept filesystem-absolute symlinks back into
      this repo instead of real copies – and one of them silently
      corrupted a shared template file** – found and fixed 2026-09-11,
      reported by the user on a real project (`2026-global_trade_update`).
      `bin/init-project.js` deliberately passes `cpSync(src, dest, {
      recursive: true, dereference: true })` so that files symlinked
      *within* `templates/*` → `templates/shared/*` (a DRY pattern: edit
      `LICENSE.md`/`index.html`/`.npmrc`/`vite.config.js`/`biome.json`/
      `src/meta.json` once, every template that shares it picks it up)
      get copied into a new project as real, independent files, not
      symlinks. **Confirmed a genuine Node.js regression, not a bug in
      this script's own logic**: reproduced directly against Node
      20.19.2/22.22.2/24.15.0/26.1.0 via `nvm` – on Node 20, `dereference:
      true` correctly follows a symlink found anywhere while recursing
      `src`; on Node 22+ it only dereferences the top-level `src` path
      itself, leaving any symlink found *inside* the tree untouched. The
      user's own nvm default had moved from 20 to 24, which is exactly
      when this started silently regressing.
      **This was worse than just non-portability**: `index.html` is both
      one of the symlinked files *and* one of the three files
      `injectProjectName()` writes the new project's name into
      (`INJECT_FILES`) – `fs.writeFileSync` follows a symlink by default,
      so every real scaffold on Node 22+ was writing straight through to
      `templates/shared/index.html` in this repo, overwriting its
      `__PROJECT_NAME__` placeholder with that run's own project name.
      Confirmed this had already happened for real – `git status` showed
      `templates/shared/index.html` modified, containing
      `2026-global_trade_update` baked in in place of the placeholder;
      restored via `git checkout` before any other project could pick up
      the wrong name.
      **Fixed**: added `dereferenceSymlinks()` to `bin/init-project.js`,
      called right after the `cpSync` copy – walks the new project,
      replaces any symlink (file or directory) that made it through with
      a real copy of its target, recursively. Verified with a real
      scaffold run afterward: zero symlinks in the output, correct
      per-project title injected, and `templates/shared/` left untouched
      by `git status` this time. The one real pre-existing affected
      project (`2026-global_trade_update` – confirmed via `find -type l`
      across every `~/Work/unctad/2026/*` project that it was the only
      one) had its 6 symlinked files replaced with real copies by hand,
      and `index.html`'s `__PROJECT_NAME__` placeholders (never actually
      injected for that project, since the write had gone to the shared
      template instead) filled in with its real name after the fact.

## `un-upload-documents` / `/upload-documents`

Everything below has only been tested against synthetic or scratch-root
cases – nothing has run against the real OneDrive location or a real
Drupal production save yet.

### Needs verification against a real document

- [x] **Stale XMP metadata shadowing the edited /Info dict in Acrobat** –
      fixed 2026-09-15, found by the user inspecting real Acrobat Document
      Properties for `TD/B/73/L.3` (all 6 languages) and node 52790's
      English PDF: `applyPdfMetadata()` correctly wrote Title/Author/Subject
      to the classic `/Info` dictionary, but every real UN document PDF
      (Word export) already carries an XMP metadata packet with the
      translator's own Word "Author" and whatever Title they'd typed
      (often just the symbol, sometimes a literal `'Untitled'` placeholder)
      — and `compressPdf()`, which always runs first, re-serializes that
      same stale packet via Ghostscript's pdfwrite rather than dropping it.
      Acrobat prefers XMP over `/Info` when both are present, so it showed
      the stale pre-edit data (wrong Title, translator as Author) even
      though our edit had succeeded. Fixed by having `applyPdfMetadata()`
      delete the catalog's `/Metadata` key outright, making `/Info` the
      only metadata a viewer can read. Regenerated and replaced all 6
      `TD/B/73/L.3` files (OneDrive + Drupal node 52798) and node 52790's
      English file (OneDrive + Drupal) after the fix.
- [x] **`-dAutoRotatePages` left at its PDFSETTINGS preset default** –
      fixed 2026-09-15 on code review (not a visible failure this time):
      Ghostscript's own `-dPDFSETTINGS` presets set `/AutoRotatePages` to
      `/All` (`ebook`, this project's default) or `/PageByPage` (`screen`),
      confirmed by reading `gs_pdfwr.ps` directly — meaning a page could be
      silently rotated by Ghostscript's internal text-orientation
      heuristic with no warning. Same class of bug as the color-conversion
      one above. Fixed with `-dAutoRotatePages=/None` for every quality.
- [x] **Ghostscript's `pdfwrite` corrupts JPX (JPEG2000) image streams —
      broken on Apple PDFKit (iPhone Safari/Mail/Preview/Quick Look,
      and macOS Preview)** – fixed 2026-09-15/16, user-reported: node
      52790's published "Looking Beyond GDP" was missing its photos on
      iPhone. **Root cause, precisely identified after an initial
      wrong turn** (see below): `compressPdf()`'s output for a JPX image
      is byte-different from the source — not identical, as first
      assumed from matching `pdfimages -list` sizes. Diffing the raw
      stream bytes directly found it: Ghostscript's `pdfwrite` device
      appends a spurious 2-byte `0D 0A` (`\r\n`) immediately after the
      JPEG2000 codestream's own End-Of-Codestream marker (`FF D9`) —
      confirmed present in a **bare `gs -sDEVICE=pdfwrite` rewrite with
      *no* compression/quality flags at all**, so this has nothing to do
      with `-dPDFSETTINGS`, color conversion, rotation, duplicate
      detection, or font subsetting — it's `pdfwrite`'s generic
      stream-serialization code appending what it assumes is a harmless
      trailing newline before `endstream`, without knowing JPEG2000 is a
      strict binary format sensitive to exact termination. Apple's
      PDFKit rejects/blanks the image on this trailing garbage; Poppler,
      OpenJPEG, and (per Chrome's own JPX support) presumably PDFium all
      tolerate it and decode fine regardless — which is exactly why this
      passed every visual check done with non-Apple tools.
      **Confirmed with a controlled, surgical test**: stripping only
      those 2 trailing bytes from each JPX stream in an otherwise-
      untouched Ghostscript-rewritten copy, via `qlmanage -t` (macOS
      Quick Look, PDFKit-based — the first tool found that actually
      reproduces the bug locally, no device needed), flips the file from
      broken to rendering correctly. This is now the standing local
      regression test for this class of bug — see "Local PDFKit
      rendering test" below.
      **The earlier working theory (\"JPEG2000-in-PDF is broadly fragile
      across viewers\") was too broad and led to an incorrect secondary
      finding, now retracted**: `UNCTAD_ALDC/2026-2 (Poverty in
      Nigeria)/aldc2026d2_en.pdf` and `UNCTAD_DIAE/2026-1 (Sustainable
      finance monitor)/diae2026d1_en.pdf` were flagged as "likely" to
      have the same mobile bug purely because they also contain JPX
      images. **This was wrong** — checked directly, byte-for-byte: none
      of their JPX streams have the trailing `0D 0A` corruption (they
      were processed by a different tool, `Producer: pypdf`, never
      Ghostscript's `pdfwrite`), and both render correctly via `qlmanage`
      and were confirmed by the user to render correctly on a real
      iPhone. **They are not broken. Do not re-flag them without new
      evidence.** The actual, narrow rule: the bug is specific to files
      that went through Ghostscript's `pdfwrite` with a `/JPXDecode`
      image in them — not to JPEG2000 in PDF generally.
      **Fixed** with `-dPassThroughJPXImages=false` in `compressPdf()`,
      forcing Ghostscript to fully decode and re-encode JPX images as
      JPEG instead of (attempting to) pass them through — this sidesteps
      the corruption entirely rather than patching around it, at the
      cost of the source's original JPEG2000 compression (in practice
      the JPEG output came out *smaller* here anyway). Verified: (1)
      visually pixel-identical across 3 diverse pages before/after,
      (2) via `qlmanage` showing a correctly-rendered thumbnail,
      (3) on the live production URL directly, with cache disabled,
      confirming 0 `/JPXDecode` / 11 `/DCTDecode`.
      **Also caught in this verification**: a real, separate Cloudflare
      caching gap — the very first fetch of the live URL right after
      saving still returned the stale old file (`cf-cache-status: HIT`,
      `max-age=2592000`), resolving on its own within ~10-20 seconds. See
      the file-replacement section of the skill for the standing
      guidance this produced: always re-fetch the live public URL with
      caching disabled after replacing a file, don't trust the Drupal
      save confirmation alone.

  **Local PDFKit rendering test** (new capability, worth reusing for any
  future "renders wrong on Apple devices" report): `qlmanage -t -s 1024
  -o <dir> <file>.pdf` generates a thumbnail via macOS Quick Look, which
  uses the same PDFKit rendering stack as iOS Safari/Mail/Preview — no
  physical device needed. A thumbnail file size in the tens-of-KB range
  for a photo-heavy cover page is a strong signal of a blank/broken
  render; compare against a known-good file's thumbnail size as a
  baseline before concluding anything from a single number.
- [x] **A fourth distinct Ghostscript `pdfwrite` content-loss bug, found
      2026-11-26** – user-reported (`un-compress-pdf` on a real document,
      "Unlocking Potential: SME Integration in the Ugandan Iron and Steel
      Value Chain"): the cover's photo silently vanished after
      compression, replaced by a flat colour block, confirmed both via
      `qlmanage -t` (PDFKit) and a direct page render (poppler) – not a
      stale Finder thumbnail cache, ruled out by the user renaming and
      moving the file. **Root cause, isolated with a bare
      `gs -sDEVICE=pdfwrite -dCompatibilityLevel=1.7` rewrite (no other
      flags at all) that reproduced it**: the cover's photo sits inside a
      transparency `/Group` whose own blending colour space is declared
      `/CS /DeviceCMYK`, composited with a `/BM /Multiply` `ExtGState`,
      while the actual image is RGB – a legitimate, if unusual, InDesign
      export construct (every placed image in this document sits inside
      its own CMYK transparency group – 52 of them – but this is the
      *only* one in the whole 106-page document using a non-`Normal`
      blend mode, confirmed by `grep`). Ghostscript's native-transparency-
      preserving `pdfwrite` path can't correctly re-serialize this
      specific mismatch and silently drops the image instead of erroring
      – same failure *shape* as the earlier colour-conversion bug below
      (content loss, no warning, exit 0) but a different trigger
      (`-dColorConversionStrategy=/LeaveColorUnchanged`, already set,
      does not help here) and **not fixable by any flag found so far**:
      forcing `-dCompatibilityLevel=1.3` (pre-transparency PDF, forces
      Ghostscript to flatten/rasterize instead of preserving the group)
      does restore the photo, but changes its appearance in a different,
      equally-wrong way – the photo now visibly bleeds up into the title
      area, which neither PDFKit nor poppler show on the untouched
      original, so this isn't a clean fix either, just a different kind
      of wrong. Worked around manually for this one document first (split
      with `qpdf --pages` into page 1 alone + pages 2–106, compressed only
      the rest, reassembled with `qpdf --empty --pages`) – result 23.7 MB
      -> 7.1 MB. **User pushed back on treating this as a one-off**
      ("I think this happens to many documents as they like to do these
      blends") – confirmed right: a second real UNCTAD document found in
      this repo's own `tmp/` (`2617332_E_UNCTAD_DITC_TAB_2026_2_WEB.pdf`)
      independently showed the same precondition (image + non-`Normal`
      blend mode) on 11 pages, though in that document's case none of them
      actually broke – which also proved blend-mode presence alone isn't
      a reliable predictor of breakage (confirmed directly: page 12 of the
      Uganda document carries the identical signal – `/BM /Multiply`,
      CMYK group wrapping an RGB image – and compresses perfectly fine).
      **General code fix now shipped in `src/pdf-compress.js`**: every
      `compressPdf()` call scans for pages combining an image with a
      non-`Normal` blend mode (`findRiskyBlendPages`, cheap, pdf-lib-only,
      near-zero cost on the overwhelming majority of documents that don't
      use blend effects at all) as *candidates*, compresses the whole
      document in one normal pass, then verifies only those candidate
      pages against the real symptom – renders each one before/after via
      `qlmanage -t` (macOS Quick Look / PDFKit, the exact stack the bug
      manifests in; confirmed Ghostscript's own renderer and poppler's
      `pdftoppm` both *fail* to reproduce the bug and so can't be used for
      this check) and decodes the resulting PNGs with a small hand-rolled
      decoder (`zlib.inflateSync` + manual scanline unfiltering – no new
      npm dependency) to compute a mean-pixel-diff. Empirically calibrated
      against 3 real documents: ordinary JPEG/downsampling recompression
      noise measures 0.0–1.4 on this scale; the confirmed content-loss
      case measures 36+ – `BLEND_CORRUPTION_DIFF_THRESHOLD = 5` sits with
      wide margin on both sides. Only pages whose diff crosses that
      threshold get swapped back to their original, untouched bytes
      (`swapInOriginalPages`, pdf-lib, same-index swap against the
      full-document compression rather than a safe-subset split, so
      Ghostscript's cross-page duplicate-image optimization isn't lost
      either); everything else keeps full compression. Falls back to
      preserving every candidate page conservatively (the old, coarser
      behaviour) if `qlmanage` isn't available – e.g. off macOS, or if it
      errors on a specific page – fail-safe by design: never silently
      ships corrupted content, just sometimes over-preserves. Re-verified
      end to end against the real Uganda report after the fix: correctly
      narrows the 13 statically-flagged candidates down to just the one
      actually-broken page (page 1), 23.7 MB -> 9.1 MB (-62%), cover
      confirmed pixel-correct via `qlmanage -t`. `un-compress-pdf` now
      also prints which page(s) (if any) were preserved and why.
      **Diagnostic if a future document still shows this despite the
      fix**: the same `grep -c "/BM /Multiply\|/BM /Screen\|/BM
      /Darken\|/BM /Lighten\|/BM /Overlay"` against a `qpdf --qdf
      --object-streams=disable` dump as before – should no longer be
      needed in practice since detection is now automatic, but still
      useful for manually narrowing down which page to inspect if
      `qlmanage` itself is unavailable in a given environment.
- [ ] **PDF metadata editing** (`src/pdf-metadata.js`): confirm against a
      real document, opened in Acrobat, that Title/Author/Subject/Keywords/
      Language/print-presets/Initial View all look right to Angela – not
      just structurally correct per `pdf-lib`'s own read-back.
- [x] **Reading Options > Binding missing for Arabic** – fixed 2026-09-02,
      found by the user inspecting a real Arabic PDF's Document Properties
      in Acrobat: `applyPdfMetadata()` never set the `/Direction` viewer
      preference (Acrobat's "Binding" field), so every language silently
      defaulted to `L2R` ("Left Edge") – wrong for Arabic, which needs
      `R2L` ("Right Edge"). Added `RTL_LANGUAGES` + explicit
      `setReadingDirection()` call for every language (not just Arabic),
      so it's never left to pdf-lib's default again. Caught only because
      the user opened the actual file in Acrobat – structural/pdf-lib-only
      verification would not have surfaced this.
- [ ] **Publications path** (cover JPG + thematic taxonomy suggestions):
      completely untested – no real publication example has gone through
      the tool yet. Needs a real `UNCTAD/...`-symbol document.
- [ ] **Sessional Product Taxonomy suggestions**: new 2026-08-26, zero real
      documents tested against Angela's curated list
      (`data/Sessional_Document_Product_Taxonomy.txt`). Confirm the
      candidate-matching is actually useful (or at least not misleading)
      once a real sessional document goes through, and that reading the
      document + picking ≤5 terms in practice feels right to Angela.
- [x] **File-naming underscore convention** – resolved 2026-08-26. Angela:
      follow the written guideline exactly, single underscore only before
      the language suffix, nowhere else – not her own past OneDrive
      practice. Implemented in `src/doc-naming.js`; verified against all
      her worked examples plus every previously-tested real symbol shape.
      New sub-item: `TD/B/WP/...` (Working Party) needed its own case
      (drops "TD/B/" like the commissions do) – found via her example,
      wasn't previously handled at all.
- [x] **Add./Corr./Rev. compound symbol suffixes – confirmed for
      board-working-party** – fixed 2026-09-04, first real compound-suffix
      document (`TD/B/WP/343/Add.2`, request R2612878). Two real bugs found
      together:
      1. `parseSymbol()`'s `board-working-party` branch read
         `rest[rest.length - 1]` for the item number, which for a 3-segment
         symbol (`WP`/`343`/`Add.2`) grabbed the suffix segment instead and
         silently dropped the item number entirely – produced `wpdAdd2`
         instead of the real convention (`wpd343add2`, confirmed against
         sibling files already on OneDrive: `wpd325add1_en.pdf`,
         `wpd325add2_en.pdf`, `wpd343add1_en.pdf`). Fixed with a new shared
         `classifySuffixSegment()` helper (`add<n>`/`corr<n>`/`rev<n>`) and
         `rest[1]`/`rest[2]` read explicitly instead of `rest[length-1]`.
      2. `buildFolderPath()` had no `board-working-party` case at all (the
         human-labelled half of a WP item folder, e.g. "343 (Review of the
         technical cooperation activities)", isn't derivable from the
         symbol). Added `findExistingWorkingPartyFolder()`
         (`src/onedrive-filing.js`) instead: for an item already filed
         before, scan `TD_B_WP (Working Party)/` for a folder starting with
         the item number and use it if there's exactly one match – zero or
         multiple matches still fall through to `null` (ask), same
         convention as the rest of this module.
      Still unconfirmed for any other symbol shape (a hypothetical
      `TD/B/73/5/Add.1`) or for `Corr.`/`Rev.` themselves (only `Add.` has a
      real example so far) – ask for a real example before extending
      beyond `board-working-party`.
- [x] **Forwarder-note extraction silently failed on real Outlook (CRLF)
      emails** – fixed 2026-09-04, found while filing R2612878.
      `gdoc-email.js`'s quote-boundary regex was `/^From:.*\n/m` – JS `.`
      excludes `\r` as well as `\n`, so on a normal `\r\n`-terminated
      Outlook "From: ..." quote-block header the match failed outright
      (silently, no error). With that boundary gone, only the much-later
      `^Request:` field bounded the preamble, so the gDoc2.0 boilerplate
      ("Dear Colleague... Please be informed...") got merged into the
      preamble alongside the forwarder's real note, tripped
      `isBoilerplate`, and discarded the entire note – human instruction
      included. Confirmed as a real, consequential loss: the discarded note
      contained the only source for this document's Associated Meeting
      link (Kseniia Kelly's forward, meeting URL for the WP 91st session).
      Fixed with `/^From:.*\r?\n/m`. Since every real forward in this
      project so far has come via Outlook (CRLF), this bug would have hit
      *every* prior and future run with a forwarder's note attached –
      worth treating any previously-filed document's recorded `note` as
      possibly having been silently empty when it shouldn't have been.
- [x] **Real OneDrive write** – done 2026-09-02 for the first time, on a
      real document: `TD/B/C.I/MEM.2/67` ("Provisional agenda and
      annotations"), all 6 languages filed to
      `TD_B_CI_MEM (Trade and Development)/MEM-2 (Commodities and
      Development)/67 (Agenda)`. New standing rule from the user (see
      `[[upload-documents-safety-rules]]` memory): always show the
      resolved destination path and get explicit confirmation before the
      real (non-`--dry-run`) copy; never delete from OneDrive without
      asking; a mistaken file (see the Arabic binding fix above) may only
      be replaced with the user's explicit one-time exception, not by
      default.
- [x] **Commission filename prefix used the Roman numeral, not Arabic** –
      fixed 2026-09-02, found by the user. `doc-naming.js`'s commission
      branch (`TD/B/C.I/...`, `TD/B/C.II/...`) built the filename prefix
      from the Roman numeral itself (`ci`/`cii`) – wrong; real OneDrive
      filenames use an Arabic digit (`c1`/`c2`), confirmed independently
      by inspecting sibling files already on OneDrive (`c1mem2d66_en.pdf`,
      a loose `c1mem4_2026_prog_en.pdf`). The *folder* genuinely does use
      the Roman numeral (`TD_B_CI_MEM (Trade and Development)`) – only the
      filename was wrong. Fixed in `parseSymbol()`.
- [x] **`TD/B/C.I/MEM.<n>/<seq>` folder shape** – added 2026-09-02, first
      real MEM-series document. `buildFolderPath()` previously returned
      `null` unconditionally for every `board-commission` shape; now
      resolves the real 3-level folder
      (`TD_B_CI_MEM (Trade and Development)/MEM-<n> (<topic>)/<seq>
      (<category>)`) when both the MEM series number and the document's
      category are in the new lookup tables – confirmed for series 2
      ("Commodities and Development") and category "Agenda" only (both
      independently verified against real sibling OneDrive folders, e.g.
      `66 (Report)`, `64 (Agenda)`). Any other series number or title that
      doesn't read as an agenda document still falls back to `null` (ask,
      don't guess) rather than inventing a topic/category name.
- [ ] **Drupal "Document Type" has more options than the tool assumes**:
      found 2026-09-02 – the real `Create Official Document` form's
      Document Type field has *four* options (Agenda, Publication,
      Publication Chapter, Sessional Document), not the Publication /
      Sessional-Document binary `doc-classify.js` currently produces. A
      provisional-agenda-type document should be logged as **Agenda**, not
      the generic Sessional Document `doc-classify.js` defaults to for any
      non-publication symbol – confirmed by the user for this specific
      case, but `doc-classify.js` itself hasn't been taught this
      distinction yet (still only classifies Publication vs. Sessional
      Document). Needs more real examples (what makes something
      "Publication Chapter" vs "Sessional Document" vs "Agenda") before
      encoding a rule.
- [x] **Second MEM.2 document confirms the pattern** – `TD/B/C.I/MEM.2/68`
      ("Navigating commodity price volatility", a Note by the secretariat
      for agenda item 4), filed 2026-09-02 to UAT (`node/51490`, no
      accidental-save incident this time – confirmed via readback that
      "Add File" refs stayed fresh throughout). Confirms:
      - The MEM-series folder category label is genuinely bespoke per
        document topic, not just Agenda/Report – no `68` folder existed
        yet, and the closest real precedent (`57 (Price volatility)` for
        the same recurring agenda item in an earlier session) matched
        this document's own title well enough to propose "68 (Price
        volatility)" to the user rather than guess blindly; confirmed and
        filed. `guessMemDocCategory()` correctly still returns `null` for
        this case (only "Agenda" is hardcoded) – left as `null`
        deliberately, not extended, since one precedent isn't enough to
        generalize a "match the title to any prior sibling folder" rule.
      - Document Type "Sessional Document" is correct for a Note-by-the-
        secretariat-style document (as opposed to "Agenda"), and its
        Restricted Document checkbox **is** present on the form (unlike
        "Agenda", where it wasn't seen at all) – consistent with the
        88-93 item above.
      - `extractSessionalTitle()` (`src/title-extract.js`) successfully
        auto-extracted FR *and* ES titles for this document (unlike the
        pure-agenda `/67` document, where it found neither) – its
        "Item N of the provisional agenda" → "Note by the secretariat"
        anchor pattern works for this document shape as originally
        designed; AR/CH/RU still always manual, per design.

- [ ] **Browser automation: AJAX "Add File" clicks can hit a stale Save
      ref** – 2026-09-02, filing `TD/B/C.I/MEM.2/67`: after several
      "Add File" AJAX partial-page-updates on the Create Official Document
      form, a later click (meant for another "Add File" button) landed on
      the real Save button instead – the node got created as an accidental
      side effect, mid-way through filling the form. No real harm this
      time (it saved unpublished, per the "never publish" rule, and every
      field was already correct) but it happened without the intended
      explicit pre-Save confirmation. Re-fetch a fresh element ref (or use
      `find` again) after every AJAX update on this specific form rather
      than reusing one from before a re-render – matches the general
      stale-ref caution already known for other editor UIs, worth treating
      as a standing rule for this form specifically since it repeats a
      partial-page-update per language.
- [ ] **UAT Meeting content isn't kept in sync with production**: found
      2026-09-02 – the "Associated meetings" field expects a real node
      reference, looked up by title on the target site; a Meeting that
      exists on `unctad.org` (production) may simply not exist yet on
      `uat-unctad.org`. Confirmed by the user as expected/normal, not a
      tool bug. When this happens, ask the user how to proceed (e.g. leave
      the field blank on UAT) rather than guessing an ID or trying to
      pull it from production.
- [x] **Filed on production (`unctad.org`)** – 2026-09-02, node `52741`,
      same document (`TD/B/C.I/MEM.2/67`), same content as the UAT run
      (`node/51489`) plus `Associated meetings` filled in this time (the
      17th-session Meeting node exists on production: `51492`, looked up
      by title, canonical `<Label> (<nid>)` string typed manually per the
      skill). Saved **unpublished** – confirmed via the edit page's "Not
      published" sidebar and the admin Content list – never published, per
      the standing rule. One real hiccup worth recording: production
      returned intermittent `503 Service Unavailable` responses around the
      Save action (unrelated to this tool – a transient site-wide issue),
      so the first couple of Save clicks appeared to silently do nothing;
      confirmed via the Content list (filtered by title, sorted by
      Updated) that only **one** node was actually created, not a
      duplicate, before treating the run as complete. Lesson: when a form
      submit looks like a no-op, check the Content list for a real
      duplicate before clicking Save again – don't assume-and-repeat.

- [x] **Second MEM.2 document filed to production (`unctad.org`)** –
      2026-09-03, node `52749`, same document as the UAT run above
      (`TD/B/C.I/MEM.2/68`, `node/51490`). Saved **unpublished**, confirmed
      via `admin/content` (title-filtered): exactly one node, no duplicate.
      Three new real findings from this run:
      - **"Associated meetings" is absent on Create, but present on Edit.**
        The production `node/add/official_document` form had no Associated
        meetings field at all this time (confirmed via a full page-text
        dump, twice, on two independent fresh loads – not a render glitch).
        Per the user's call, filed without it. But after Save, opening
        `node/<id>/edit` *does* show an "Associated meetings" section – and
        it already listed "Multi-year Expert Meeting on Commodities and
        Development, 17th session" with no action taken to set it. The
        live node page confirms it too, labelled "Referenced:". Conclusion:
        this is a computed/reverse reference (resolved from the other
        side – likely by Symbol/committee pattern – not a field this form
        actually writes), so it's *never* fillable on Create for this
        content type and doesn't need to be; the Create-form gap isn't a
        bug to route around, it's just how this field works. Skill still
        needs updating to say so explicitly instead of treating a missing
        Associated-meetings field as something to ask the user about.
      - **One-off 403 on the first "Add File" AJAX submit.** The very first
        `Add File` click of the run returned `403 Forbidden` on the AJAX
        POST; a full page reload (losing the in-progress fields, which had
        to be re-entered) fixed it and every subsequent AJAX call that run
        returned `200`. Network log briefly showed a Cloudflare challenge
        resource around the same time, so likely a transient bot-check
        hiccup rather than anything wrong with the form or this tool.
        Treat a 403 on this specific AJAX endpoint as "reload and retry
        once" before treating it as a real blocker.
      - **A removed empty file entry still fails "required" validation
        until you click "Confirm removal".** Clicking a file entry's
        `Remove` button only marks it `Deleted Paragraph: File` – Drupal's
        Paragraphs widget still runs "Language field is required" / "file
        or link required" validation against it on Save, failing the whole
        form, until you separately click the `Confirm removal` button that
        appears next to the deleted-paragraph row. Happened here because
        an extra empty 7th file entry auto-appears after the 6th language
        is attached (normal – it's how you'd add a 7th, if needed) and had
        to be removed since only 6 languages exist. Worth remembering for
        any future document with fewer than the auto-added row count.

- [x] **First `board-working-party` document filed to production** –
      2026-09-04, node `52764`, `TD/B/WP/343/Add.2` ("... Annex II:
      Statistical tables", English only). Saved **unpublished**, confirmed
      via `admin/content` (title-filtered): exactly one node, no duplicate;
      opened the live node page and eyeballed correct rendering. Real
      OneDrive copy confirmed on disk (`wpd343add2_en.pdf`, status
      `copied`, not overwrite). Two pipeline bugs found and fixed before
      filing – see the compound-suffix and forwarder-note entries above.
      One new confirming data point: **"Associated meetings" was present
      on Create this time** (unlike both MEM.2 runs above, where it was
      missing on Create for that content/committee combo) – filled by
      searching `admin/content?title=...&type=meeting`, opening the
      matching Meeting's Edit link to read its real nid (`51491`), and
      typing the canonical `<Label> (<nid>)` string directly into the
      field (never clicking the autocomplete suggestion, per the
      documented procedure) – worked cleanly, and the live node page's
      "Referenced:" line confirms the link took. So the field's presence
      on Create looks content/committee-dependent, not something this tool
      controls or should treat as a bug either way when it's missing.

- [x] **`TD/B/WP(<n>)/<item>` session-parenthesized symbol shape, plus a
      non-gDoc2.0 direct-forward email shape** – both found and fixed
      2026-09-07, filing a real document: `TD/B/WP(91)/CRP.1`, "External
      evaluation of UNCTAD subprogramme 4: Technology and logistics",
      Restricted, from `tmp/TD_B_WP(91)_CRP.1 - post on web as
      restricted.eml`. Two distinct real bugs, both blocking this one
      filing:
      1. **Naming bug**: `TD/B/WP(91)/CRP.1` matched no existing
         `parseSymbol()` branch (`WP(91)` isn't `EX(nn)`'s shape, and fails
         the plain `WP/<item>` branch's exact `rest[0] === 'WP'` check) and
         fell all the way to the generic `board-regular` fallback, which
         spliced the raw uppercase `WP(91)` token straight into the
         filename – `tdbWP(91)crp1`, wrongly marked `confidence: 'high'`.
         Fixed with a new `board-working-party-session` branch in
         `doc-naming.js`, confirmed against real OneDrive siblings
         (`wp84crp1_en.pdf`, `wp88crp1_en.pdf`, `wp90crp2_en.pdf`): the real
         convention drops `TD/B/` and uses `wp<sessionNum><itemType>
         <itemNum>`, same rule as the plain `WP/<item>` branch – **not**
         `EX(nn)`'s `tdbex...` convention despite the visual resemblance
         (documented explicitly in the new branch's comment, since it's an
         easy shape to mis-generalize from). Only the bare-CRP item-type is
         evidenced; anything else under a `WP(<n>)` session is flagged
         `confidence: 'low'`, not guessed at `'high'`.
      2. **Symbol-gate bug**: this email is a free-text forward from
         Docsubmission/DMS staff (Kseniia Kelly), not a gDoc2.0-template
         "Issued" notification – `parseGdocEmail()` correctly returns
         `symbol: null` for it (neither the body nor the manually-written
         subject match its expected shapes), and `runUploadPipeline()` used
         to throw immediately ("No UN symbol found...") *before* even
         reading the attached PDF, whose own cover page states the symbol
         in plain text. This is a real, recurring input shape (any direct
         DMS forward, not just this one), not a one-off – fixed by
         reordering `runUploadPipeline()` to collect attachments and
         extract PDF text *before* the symbol check, then falling back to
         `extractSymbolFromPdfText()` (already existed, previously only
         used for mismatch-detection) when the email itself has none. Only
         throws if *neither* source has a symbol. The manifest now carries
         a `resolvedSymbol` field (what the pipeline actually used) plus a
         `symbol-from-pdf` note when the email's own `email.symbol` stayed
         null – `email.symbol` itself is left unmutated as a faithful
         record of the raw input.
      Verified end-to-end via a real dry run: `naming.base === 'wp91crp1'`,
      `confidence: 'high'`, `resolvedSymbol === 'TD/B/WP(91)/CRP.1'`,
      `classification.documentType === 'Sessional Document'`,
      `classification.restricted === true` (both `/CRP.` and the PDF's own
      `"Distr.: Restricted"` fire independently – this detection was
      already correct before either fix, unaffected by the naming bug).
      `findExistingWorkingPartyFolder()` (added 2026-09-04) was extended to
      also cover this new kind via `parsed.sessionNum` – works unchanged
      since session folders (`90 (January 2026)`) and item folders
      (`343 (...)`) are literal siblings under the same `TD_B_WP (Working
      Party)/` directory. No `91` folder existed yet, so `destinationFolder`
      correctly stayed `null` (ask, don't guess the `(Month Year)` label
      from one example) – confirmed `TD_B_WP (Working Party)/91 (October
      2026)/CRP-1` with the user (matching the `CRP-<n>` subfolder
      convention seen in the two most recent real siblings, sessions 88 and
      90, rather than session 84's older no-subfolder pattern) before
      creating it and filing `wp91crp1_en.pdf` there for real.
      English title also didn't auto-extract – this cover page (a CRP) has
      no "Note by the UNCTAD secretariat" anchor line, which
      `extractSessionalTitle()` needs and which only FR/ES ever fall back
      to anyway (English relies solely on `email.title`, always null for a
      non-gDoc2.0 email) – applied manually via `applyPdfMetadata()`, same
      pattern already used for AR/CH/RU, title "External evaluation of
      UNCTAD subprogramme 4: Technology and logistics" (footnote marker
      stripped). Not treated as a bug worth a generic heuristic: one
      example without the standard anchor isn't enough evidence to
      generalize a new title-extraction pattern.
      Two secondary findings from this run, flagged but deliberately **not**
      fixed (no second real example to confirm a fix shape against):
      - `findExistingWorkingPartyFolder()` reusing the same lookup for
        session numbers isn't collision-proof – nothing enforces that a
        session number and an item number can never coincide (currently
        safe only by observed range), and at least one real session folder
        (`78`) has no parenthetical label at all, the same bare-number shape
        an item folder has. Documented in the function's own comment as an
        accepted risk.
      - `detectLanguageFromPdfText()` (`upload-pipeline.js`) only matches a
        cover page's bare `"English"`/`"Français"`/etc., not the
        `"<Language> only"` phrasing this document's cover actually uses
        ("English only") – harmless here since detection silently falls
        through to the correct `'en'` default, but a real latent
        mis-detection risk for a genuinely non-English single-language
        "advance copy" cover (e.g. `"Français seulement"`). No real
        non-English example seen yet to confirm the right fix shape
        against.
- [ ] **`--symbol`/`--title` CLI override flags** – deferred, not built.
      The PDF-text symbol fallback above already resolves the one real case
      that motivated this; a generic manual-override escape hatch on
      `bin/upload-documents.js` (`--symbol`/`--title`, threaded through as
      `options.symbolOverride`/`options.titleOverride`, checked before the
      email/PDF-derived values) would be easy to add later if a case shows
      up where even the PDF fallback fails, but building it now would be
      speculative scope with no second evidenced need yet.
- [x] **Drupal Title needs a manual `[Supporting materials]` suffix for a
      CRP that accompanies a main sessional report of the same name** –
      found and fixed 2026-09-07, right after Saving `TD/B/WP(91)/CRP.1`.
      Its title ("External evaluation of UNCTAD subprogramme 4: Technology
      and logistics") is identical to the already-published main report's
      title (`TD/B/WP/342`, node `52702`) – a CRP that supplements a report
      naturally shares its descriptive title. Real, direct precedent found
      on production from the *same document series*' previous cycle:
      `TD/B/WP/287` (main report, no suffix) pairs with `TD/B/WP(75)/CRP.2`
      (node `7841`, title suffixed `" [Supporting materials]"`) from 2017.
      Applied the same suffix to this node's title after Save (edited
      node `52766`, re-saved, still unpublished) to match. **Not
      automated** – this depends on recognizing a same-titled sibling
      already exists, which needs an admin/content title search per
      filing, not a rule `doc-naming.js`/`doc-classify.js` can derive from
      the symbol alone. Worth checking for a same-titled Sessional
      Document sibling by hand on every future CRP filing, not just when
      something looks obviously duplicated.
- [x] **`extractSymbolFromPdfText()` missed a symbol whose slashes render
      with surrounding whitespace** – found and fixed 2026-09-14, a real
      Publication (`UNCTAD/SDDS/INF/2026/1`) whose only symbol occurrence
      is on its last (colophon) page, where `pdftotext` extracts it as a
      wide-letter-spaced `UNCTAD / SDDS / INF / 2026 / 1` rather than the
      tight form the original regex expected. Added a second fallback
      pattern requiring at least two `/segment` groups (three segments
      total) before it fires – deliberately not just "allow whitespace
      around any slash" – so it doesn't false-positive on an unrelated
      capitalized word sitting near an unrelated slash elsewhere on the
      page. The matched result has its whitespace stripped before
      returning, so callers always see the same tight form the tight-regex
      path already produced.
- [x] **`compressPdf()` had no timeout – a malformed/degenerate PDF could
      hang Ghostscript, and this function, indefinitely** – found on code
      review, 2026-09-15, alongside the `AutoRotatePages`/JPX fixes above.
      Switched from `execFileSync` to `spawnSync` (needed anyway so a
      successful run's stderr – e.g. a future compatibility warning, the
      same shape that first hinted at the colour-conversion bug – is
      visible instead of only reachable via a thrown error) with a
      `timeoutMs` option, default 120000 (2 min); a timeout now throws a
      clear `PdfCompressError` instead of leaving the caller's process
      hung with no feedback.

### Open product decisions (ask, don't guess)

- [ ] **Restricted → Final lifecycle**: when the full translated set
      arrives after an Advance-copy Restricted record already exists, is
      completing it always an edit to the *same* Drupal node (what was
      done for TD/B/73/5), or sometimes a fresh node + unpublish/delete the
      restricted original? Only one case has been tested.
- [x] **Sessional-document taxonomy** – resolved 2026-08-26. Angela: Product
      Taxonomy specifically applies to sessional documents (her own curated
      20-term list, pick ≤5 by reading the document); Thematic/Sitemap stay
      blank as originally documented. Implemented in `src/taxonomy.js` +
      `src/upload-pipeline.js` (`manifest.sessionalProductTaxonomy`).
- [ ] **Wrong file/language caught after Save**: no guideline covers this;
      no process defined yet.

### Scaling beyond a single user

- [ ] **OneDrive path is hardcoded and Mac-specific**
      (`src/onedrive-filing.js`'s `MASTER_DOCS_ROOT`:
      `~/Library/CloudStorage/OneDrive-UnitedNations/...`). Works for the
      current user's Mac mount point only – a Windows user's OneDrive sync
      folder lives at a different path entirely, and even on Mac another
      user's mount could differ. Needs to become configurable (env var,
      config file, or auto-detection across known OneDrive mount
      conventions) before this goes beyond the current single user.
      Rollout is expected to go 1 user → ~4 users → wider, so this needs
      solving before the second stage, not the third.

## `un-create-datawrapper-chart`

Built from `tmp/claude-code-brief-datawrapper-cli.md` (a build brief, not
followed strictly) and `tmp/datawrapper_api_reference.md`. `check`,
`create` (`d3-lines`/`column-chart`/`d3-bars`) and `to-web` (print→web
chart conversion) exist. Token is configured at
`~/.un-datawrapper/config.json`; `d3-lines` (chart `ZkeeG`), `d3-bars`
(chart `ZmNe2`) and `to-web` (source `T4lIe` → copy `lw8LX`) have all been
run for real and verified against `GET /v3/charts/{id}`.

- [x] **`grouped-column-chart`'s CSV orientation is the opposite of a
      plain `column-chart`'s** – confirmed 2026-09-21 building 2 real
      charts from scratch (`gr4Gz`/`HtXAA`, OPT/West Bank/Gaza GDP and
      GDP per capita, 2022 vs 2025) for a report on UNCTAD assistance to
      the Palestinian people. Not CLI-supported (`create`'s
      `SUPPORTED_CHART_TYPES` is `d3-lines`/`column-chart`/`d3-bars`
      only), so built manually via `createChart`/`uploadData` — first
      attempt used the same "first column = x-axis category, remaining
      columns = series" shape a plain `column-chart` expects
      (`Region,2022,2025`), which rendered completely backwards: years on
      the x-axis, regions as the colour-grouped series, with the
      intended year-pair blue/yellow (`resolveYearPairColors`) silently
      unused since its colour-category keys (`"2022"`/`"2025"`) didn't
      match any real series name in that orientation. Confirmed against
      a real, already-correct `grouped-column-chart` in the account
      (`Q9ULE`, `GET /v3/charts/Q9ULE/data`): the convention is inverted
      — **first column = the colour/series grouping, remaining columns =
      the x-axis categories**. Fixed by transposing the CSV
      (`Year,Occupied Palestinian Territory,West Bank,Gaza Strip`, year
      values as rows) — confirmed correct via `exportChart` PNG render
      only after the transpose; setting `visualize.transpose` had no
      effect either way, it's genuinely about the CSV's own column order.
      **Check any real precedent chart's actual `/data` export before
      assuming a new-to-this-tool chart type shares `column-chart`'s
      orientation** — it doesn't necessarily.
      **Simpler fix found 2026-11-30** (building 5 Handbook of Statistics
      2026 charts from raw UNCTADstat CSVs, folder `464892`): no need to
      manually re-transpose and re-upload the CSV – the chart-type
      picker's own "Chart type → *Hint: you can try
      [transposing the data]*" link (shown whenever `grouped-column-chart`
      renders with the wrong axis orientation) does the same row/column
      swap directly in the editor. Confirmed correct afterward the same
      way (visual check) on a real chart (`SSJED`, FDI inflows/outflows by
      economy group) built via `create --type column-chart` then switched
      to Grouped Columns in the UI. Faster than the CLI-side transpose-
      and-recreate workflow above when you're already in the browser doing
      the final visual check anyway.
- [ ] **`multiple-columns`' `color-category` map didn't visibly change
      anything** – found alongside the above, same session, building a
      third chart (`d0yVo`, Gaza/West Bank productive sectors as % of
      2022 output). Set `color-category.map` keyed by the two column
      headers (`"Gaza Strip (% of 2022)"` blue, `"West Bank (% of 2022)"`
      yellow) plus `color-by-column: true` (the already-documented gate
      from the country-group/year-pair rules) — both panels still
      rendered in the same default blue, confirmed via `exportChart`.
      Not investigated further this session (the two panels are already
      clearly labelled, so it didn't block shipping the chart) — a real,
      still-open gap: `multiple-columns` may need a different field
      entirely to recolour individual column-panels, distinct from the
      `color-by-column` behaviour already confirmed for `d3-lines`/bar
      types elsewhere in this doc.

- [x] **`to-web` real run, 2026-09-16** – source `yhDaG` (grouped-column,
      "services content of export value added") → copy `zVt0a`, folder
      `439369`. No written brief this time; used the source chart's own
      hidden print headline (`hide-title: true`, real text living in the
      styled `<strong>Figure N</strong>` title HTML, same convention noted
      above) for the web title, and used a sibling chart from the same
      report (`Q9ULE`, "final demand" companion to this "export value
      added" chart) as an explicit style reference per the user's own
      instruction. **One real, chart-type-specific deviation from
      `to-web`'s own default, found by diffing against that reference**:
      `categoryLabels.position` – the documented rule elsewhere in this
      file ("Stacked-chart series labels default to a colour-key legend,
      never direct") was derived from a *stacked*-column chart and doesn't
      hold here – `Q9ULE`, a human-confirmed correct **grouped**-column
      chart, actually uses `position: 'direct'` (with `show-color-key:
      true` alongside it, both coexisting), not `'color-key'`. Patched
      `zVt0a` to `'direct'` + `label-alignment: 'left'` to match `Q9ULE`
      exactly rather than trust the generic default for this chart family.
      Verified with side-by-side `exportChart` PNG renders of both charts
      and a readback confirming `yhDaG` (source) was left untouched. Not
      yet published or logged in Drupal – user hadn't asked for that step
      as of this entry.

- [x] **`to-web` command** – added 2026-08-27: turns an existing print/
      Publications chart into a new web-theme chart via `POST /charts/{id}
      /copy` + a settings patch, landing in the default folder (`437477`)
      like a brand-new chart would. Preserves the source's data/colours/
      axes untouched; only patches what differs between print and web
      (theme, publish blocks, sharing, y-grid-labels), plus this tool's
      own `d3-lines` line-width/legend rules on the copy's existing series
      names. The original chart is never modified – verified via readback
      that `T4lIe` (source) was unchanged after creating `lw8LX` (copy).
- [x] **Print-chart text cleanup on `to-web`** – added 2026-08-27 per user
      instruction, found via `T4lIe`'s real content: strips inline HTML
      styling (`<span style="font-size:...">`) from intro/source text
      (`stripHtml()`); normalises the source line to always include "UN
      Trade and Development (UNCTAD)", defaulting to a "based on" clause
      when the source has no calculations/estimates verb of its own
      (`normalizeSourceLine()`, both in `src/datawrapper-metadata.js`);
      always sets `hide-title: false` on the copy. Also handles the
      **hide-title + styled-intro convention** – confirmed common on older
      print charts: `hide-title: true` with the real visible headline
      living as styled HTML inside `describe.intro` and no true separate
      description. In that case (or when the title is simply empty), the
      unreliable/hidden title is replaced with an explicit "TITLE NEEDED"
      placeholder rather than silently carried over, and the cleaned intro
      text is demoted to its proper role as the subtitle instead of
      standing in as a fake title. Verified visually in the editor on
      `lw8LX`: title now reads "TITLE NEEDED" and is visible (not hidden),
      subtitle is the cleaned intro text, source line is grammatically
      correct and matches the UNCTAD template.
- [ ] **`to-web` for `column-chart`/`d3-bars` bar-specific styling**: like
      the still-open `d3-bars` question above, `to-web` doesn't yet touch
      any bar-specific styling (only `d3-lines` gets the line-width/legend
      overlay) – revisit once that's answered.
- [x] **Country-group colour + label-opening rules, notes HTML-stripping,
      wider en-dash fix, custom-tick clearing, y-axis-label placement** –
      added 2026-09-03, first real multi-chart run of `to-web` (four print
      charts from the GTU report → `Q9ULE`/`1N7t5`/`N4qHf`/`kqCGe`, all
      published and logged as Drupal media – see `.claude/skills/create-
      datawrapper-chart/SKILL.md`, which is now the authoritative,
      portable writeup of this whole workflow; this entry is the pointer,
      not the source of truth). Everything below lives in `src/datawrapper
      -constants.js`/`src/datawrapper-metadata.js`/`src/create-datawrapper
      -pipeline.js`:
      - `classifyCountryGroup`/`resolveCountryGroupColors`: **superseded
        2026-09-04, see the dated entry below** – this first version tried
        to avoid a colour clash conditionally (LDCs shared developing's
        yellow unless SIDS was absent); replaced with a fixed mapping once
        the real rule was confirmed.
      - `buildCountryGroupLabelOverrides`: "LDC(s)"/"SIDS" opened to their
        full names in whichever field actually drives that chart type's
        legend/axis (`visualize.lines.<key>.title` for `d3-lines`,
        `color-category.categoryLabels` for everything else that supports
        it).
      - `annotate.notes` now gets the same `stripHtml()` treatment as
        title/intro/source – previously untouched, so a converted chart's
        notes silently kept print-era inline HTML forever.
      - En-dash fix widened: previously only caught a hyphen between two
        years in the *description*; now also fixes a mid-sentence
        space-hyphen-space (e.g. "ITU - Aggregation" → "ITU – Aggregation")
        in the *source line*, and the year-range fix now also applies to
        the source line and description consistently.
      - `custom-ticks`/`-x`/`-y` always cleared on conversion.
      - `visualize.yAxisLabels.placement` forced to `inside` whenever the
        chart type has that field – a gap distinct from the existing
        `y-grid-labels: inside` rule, found via a real chart that had
        drifted to `outside`.
      - `to-web` now re-fetches the *new copy's own* `color-category.map`
        after `copyChart` before resolving colours against it, since
        Datawrapper's `/copy` can regenerate a richer map (more keys) than
        the source chart's own stored metadata shows – patching from the
        source's map alone would have silently dropped the extra keys.
      - `buildLineStyles` now also strips existing HTML from every
        `d3-lines` line's own title, not just the two country-group ones –
        previously it never set `title` at all, so non-country-group lines
        (e.g. "Developed"/"Developing") kept print-era HTML on every
        conversion.
      - **Not automated, deliberately**: for `multiple-columns` charts the
        x-axis bar label is read straight from the uploaded data's row
        values, not any metadata field – `categoryLabels` does nothing
        visible there. Confirmed by fixing one for real (`N4qHf`): required
        re-uploading the CSV with "SIDS"/"LDCs" spelled out in the actual
        category column, plus renaming the matching `color-category.map`/
        `excludeFromKey` keys to match. This is a data edit, not a
        presentation one – always ask before doing it for a given chart,
        per the skill.
      - **Real mistake made and fixed this run, worth remembering**:
        re-running `runConvertToWebPipeline` in dry-run against an
        already-corrected chart and blindly patching its `finalTitle`/
        `describe` back clobbers manual corrections, since those fields
        are always freshly recomputed from the *source* chart, not the
        already-fixed copy. Wiped out four correct titles and reverted two
        en-dash fixes back to hyphens before being caught and fixed. The
        skill now explicitly warns against this pattern.
      - **Publishing needs a browser session, not the API** – the shared
        team token returns `403 Insufficient scope` on `POST /charts/{id}
        /publish`; publishing only works via the authenticated Datawrapper
        editor UI. Also: any metadata patch made *after* a chart is
        already published leaves the live version stale until you click
        Republish again – caught once this run (a text fix landed on
        `Q9ULE` after its first publish, and the live chart kept serving
        the old text until re-published).
      - **Drupal "Datawrapper" media logging** – new, `unctad.org/media/
        add/datawrapper`: URL field takes the exact published `https://
        datawrapper.dwcdn.net/<id>/<version>/` link; Directory must be set
        to the "Datawrapper" taxonomy term (id `1696` seen this run, don't
        hardcode – read it off the dropdown); the admin/content/media
        `?type=datawrapper` URL filter shortcut doesn't work (silently
        empty), must use the page's own filter form instead.
- [x] **Country-group colour rule corrected to a fixed mapping** –
      2026-09-04, found by the user reviewing `N4qHf` and `1N7t5` (both
      show all four groups – developed/developing/LDCs/SIDS – as separate
      series). The 2026-09-03 version's conditional clash-avoidance was
      simply wrong: the real rule is a fixed two-family pairing with no
      conditions at all – developed→UN blue, developing→UN yellow, SIDS→UN
      dark blue, LDCs→UN dark yellow, always, regardless of which subset of
      the four groups a chart shows. `classifyCountryGroup` also now
      matches the already-opened-up label form (e.g. "Least developed
      countries (LDCs)"), not just the bare abbreviation, needed because
      `N4qHf`'s data values had already been renamed per the 2026-09-03
      label-opening fix and no longer carry the bare key. Applied to both
      live charts and republished. Same run: `N4qHf`'s "Mean fixed-
      broadband 5GB affordability (% GNI p.c.)" panel title fixed by hand
      (not automated – free-form column-header text, unlike the fixed
      country-group vocabulary) to "... (per cent of Gross National Income
      (GNI) per capita)" – a bare `%` inside prose should read "per cent"
      (the symbol itself is fine in an axis tick/data value, not in
      written text), and "GNI p.c." needed the same treat-every-
      abbreviation-as-LDC/SIDS scrutiny. `.claude/skills/create-datawrapper
      -chart/SKILL.md` updated to match.
- [x] **Year-pair colours, HTML entity decoding, bar-chart-family
      defaults, stacked-chart legend style** – 2026-09-04, two more real
      charts (`xxjf3`/`DEkvW`, GSFO folder). All in `src/datawrapper-
      constants.js`/`src/create-datawrapper-pipeline.js` unless noted; see
      `.claude/skills/create-datawrapper-chart/SKILL.md` for the full
      writeup, this is the pointer:
      - `resolveYearPairColors`: a second, narrower colour rule alongside
        the country-group one – when the colour-category map is *exactly*
        two bare 4-digit years, the later one is UN blue and the earlier
        is UN yellow. Deliberately not generalised to any other "most
        relevant vs comparison" pairing (e.g. "G20 economies" vs "Other
        economies", confirmed on `DEkvW` this same run) – which side is
        relevant there needed the user to say, not something inferable
        from series names.
      - `stripHtml` now decodes a small fixed set of HTML entities
        (`&nbsp;`, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`), not just
        `<tag>`s – found via a real title with a literal trailing
        `&nbsp;` that tag-stripping alone left untouched.
      - **`color-category.map` silently does nothing without
        `color-by-column: true`** – a real colour patch had zero visible
        effect until this was also set. `to-web` now sets it automatically
        alongside any real colour-category write, gated on the field
        existing on the source at all (`d3-lines` doesn't have it and
        doesn't need it).
      - Bar-chart-family defaults, each gated on the source having the
        field: `sort-bars: false` always; `value-label-alignment`/
        `label-alignment: 'right'` always.
      - Stacked-chart series labels default to a colour-key legend
        (`categoryLabels.position: 'color-key'` + `stack-color-legend`/
        `show-color-key: true`), never the "direct" connector-line style –
        gated on `stack-color-legend` existing on the source (chart-type-
        specific field, only present where this direct-vs-legend choice
        exists at all).
      - Confirmed limitation, not a bug: the colour rules can only
        auto-fire when the *source* chart's `color-category.map` already
        has real keys to correct (`HmAZs`'s source map was completely
        empty – colours came from an auto-shaded `base-color` instead – so
        a future identical chart still needs a human to notice and supply
        the map by hand, same as this run).

- [x] **Headerless-CSV data loss** – fixed 2026-08-27, found via the
      user's real `tmp/data-7U4iN.csv` (no header row at all – its first
      data row, "Total palm oil (CPO+CPKO), 3.14", was being silently read
      as column names and dropped entirely). Added
      `detectMissingHeaderRow()` in `src/csv-inspect.js` (a header cell
      that itself parses as a number is essentially never a real column
      name); `check` now surfaces it as a problem, and `create` blocks on
      it outright rather than just warning, since unlike the other data
      problems this one silently loses a data point rather than just
      reading it oddly.

- [x] **Handover-bundle reconciliation, live theme-palette re-check, two
      new gap-closing checks** – 2026-11-26. The user received a bundle of
      research from an earlier Claude Chat session
      (`/Users/teelmo/Downloads/handover/`) and asked for it to be folded
      into this tooling. Diffing the bundle against the repo confirmed most
      of it (`briefs/dwchart-cli-brief.md`, `reference/unctad-chart-
      constants.md`) was already absorbed months ago into
      `src/datawrapper-constants.js`/`datawrapper-metadata.js`/
      `create-datawrapper-pipeline.js` and this CLI, which is now
      considerably more mature than that original brief. What was genuinely
      new:
      - **Live theme palette re-check** – `GET /v3/themes/unctad?extend=true`
        → `data.colors.groups[0].colors[1]` returned
        `#004987, #009EDB, #C5DFEF, #FBAF17, #AEA29A, #A05FB4, #72BF44` – a
        different order (and two extra colours) from what
        `SERIES_PALETTE` documented. Per the user's explicit decision
        ("use the colours in Datawrapper, even if they don't match the
        UNCTAD documentation"), `SERIES_PALETTE` was reordered to match the
        live theme, and `MAX_COLOURED_SERIES` raised 6 → 7. This had to be
        done as a decoupling, not a blind reorder: `UN_BLUE`/`UN_YELLOW`/
        `UN_DARK_BLUE`/`UN_DARK_YELLOW` were previously derived *by array
        index* from `SERIES_PALETTE`, and `resolveCountryGroupColors`/
        `resolveYearPairColors` (proven, live-in-production rules) consume
        those named constants – naively reordering the array would have
        silently miscoloured every future country-group/year-pair chart.
        Gave each named constant its own literal hex instead. Caught a
        second near-miss the same way: `assignPalette()`'s `--highlight`
        mode used `SERIES_PALETTE[0].hex`, which would have silently
        changed from UN blue to UN dark blue after the reorder – fixed to
        reference `UN_BLUE` directly. Verified via `node -e` that
        `resolveCountryGroupColors`/`resolveYearPairColors` output is
        byte-identical to before the refactor.
      - **Two real correctness gaps closed**, from the bundle's
        `reference/datawrapper-api-notes.md`, confirmed absent from this
        repo by `grep` before adding them: a category value containing
        `<`/`>` silently breaks Datawrapper's colour matching with no error
        (new `detectAngleBracketCategories()` in `src/csv-inspect.js`,
        blocking in `create`, a non-blocking warning in `check`, and an
        error-severity finding in `to-web` if a source chart's
        `color-category.map` already carries one); and percent data must be
        fed as 0–100, not 0–1, since Datawrapper's `0%` format appends the
        sign without multiplying (new non-blocking check in
        `detectDataProblems`).
      - **`lint`/`apply-settings` built** – see the "Deferred, not built
        yet" entry above.
      - **Reference material reorganized** into
        `.claude/skills/create-datawrapper-chart/references/` (matching the
        sibling `upload-documents` skill's pattern): `api-gotchas.md`,
        `chart-type-playbook.md`, `good-practices-2026-11-review.md`
        (empirical findings from a live review of 6 real Datawrapper
        folders – `value-label-visibility: 'always'` and `sort-by: 'first'`
        as de facto bar-chart defaults, the benchmark-line annotation
        pattern, the `vX09U` abandoned-draft caution, the `zpDzx` stale-
        map-key example), `apply-unctad-settings.md`, and a portable,
        dependency-free `UNCTAD-datawrapper-ai-guide.md` for an AI session
        on a colleague's machine without this repo.
      - **Visual PDF handbook built** – `references/handbook/handbook.html`
        + `pdf.mjs` (Playwright/Chromium, already cached locally, no fresh
        browser download needed), `npm run build-handbook` regenerates
        `UNCTAD-datawrapper-chart-guidelines.pdf` (16 pages: how-to-use,
        pre-submission checklist, 9 content parts, palette appendix),
        using the 15 synthetic-data example figures ported from the
        handover bundle (`references/examples/handbook-figures/`,
        `make_figs.py`). First draft only – a graphic-designer pass and
        content review remain separate human steps, same as the original
        handover's own stated plan.
      - The seaweed-exports beeswarm worked example
        (`references/examples/seaweed/`) was ported as the reference
        implementation for the beeswarm-faking technique now documented in
        `chart-type-playbook.md`.

- [x] **Documentation restructured repo-wide** – 2026-11-26, user-requested
      review of "all documentation for all tools". Found real gaps while
      reading each tool's actual source against its docs: `un-compress-pdf`
      had no dedicated documentation at all (just a one-line mention);
      `un-init-project`'s README didn't mention that `basePath = $UN_PATH/
      <current year>` (projects land one directory deeper than documented);
      the CLI's auto-opening the new project in Sublime Text (`subl .`) was
      undocumented and will throw if `subl` isn't on `PATH`; `templates/
      shared/` has no `package.json` and would silently scaffold a broken
      project if ever passed as `template_name` (not blocked in code,
      just documented as "don't pass this"). Split the 390-line root
      `README.md` into `docs/` (`scaffolding.md`, `packages.md`,
      `assets.md`, `deploying.md`, `audit-project.md`,
      `upload-documents.md`, `compress-pdf.md`, `datawrapper-chart.md`),
      leaving `README.md` as a ~55-line index + quick start. Applied the
      same reference-file-extraction pattern already used for
      `create-datawrapper-chart` (see above) to `upload-documents/
      SKILL.md` (695 → 391 lines): the Drupal form walkthrough, taxonomy
      workflow, and troubleshooting/edge cases moved to
      `references/{drupal-form-guide,taxonomy-workflow,troubleshooting}.md`,
      keeping the "Never publish" safety rule inline rather than behind an
      optional read. Also promoted `create-datawrapper-chart/SKILL.md`'s
      remaining "Rules baked into the code" section (177 lines of `to-web`
      pipeline-internal bug history) to `references/
      to-web-conversion-rules.md`. Verified every relative link across all
      24 touched/created markdown files resolves to a real file (a small
      Python link-checker, not by eye).

- [x] **Country-name check partially automated** – 2026-11-26, user asked
      whether official-UNCTAD-name checking was part of the Datawrapper
      process; it wasn't – `src/datawrapper-country-names.js`
      (`loadOfficialCountryNames()`, `COMMON_INFORMAL_TO_OFFICIAL`) existed
      only as a manual-process helper for `SKILL.md`'s "Country names"
      section, never imported anywhere in `src/`/`bin/`. User chose to wire
      it in now rather than leave it manual. Added
      `detectInformalCountryNames()` to `src/csv-inspect.js` (checks the
      CSV category column, deduplicated per distinct value so panel data
      doesn't produce one warning per row, non-blocking in both `check` and
      `create`); a matching check in `runConvertToWebPipeline`'s
      `sourceColorMap` loop in `src/create-datawrapper-pipeline.js`
      (warning-severity, alongside the existing `<`/`>` error-severity
      check in the same loop); and `checkCountryNames()` in
      `src/datawrapper-lint.js`, wired into `lintChart`'s `textFindings`.
      All three check only against `COMMON_INFORMAL_TO_OFFICIAL`'s curated
      fast-path list (not the full 249-economy `data/UN_Country_Names.csv`)
      to keep false-positive risk low on a category column that might not
      be countries at all – deliberately narrower than the full manual
      process, which still applies for anything outside that list or in
      prose fields (title/description/notes). Verified: `check` on a
      synthetic CSV correctly flagged "Turkey"/"Vietnam" while leaving
      "Türkiye"/"France" alone, with "Turkey" appearing twice in the data
      deduplicated into one message; `lint` against a real chart (`zpDzx`)
      ran clean with no regression and no false positive.

- [x] **Datawrapper process made consistent regardless of session/prompt
      wording** – 2026-11-26, user asked for the chart-creation process to
      be reviewed so it doesn't depend on how a given session or prompt
      happens to phrase the request. Three standing requirements were
      already present somewhere in `SKILL.md` (destination-folder
      confirmation was in "Step 0", framed only around the `to-web`/brief
      workflow; the "human makes the final call" idea was implicit in the
      publish-gating language; browser-vs-`exportChart` preference was only
      stated as "when Chrome isn't available") but none applied visibly to
      every path (`check`/`create` as much as `to-web`) or were phrased as
      non-negotiable. Added a single "Every run needs these three things"
      section near the top of `SKILL.md`, applying to every command: (1)
      always confirm the destination folder with the user – never let
      `DEFAULT_FOLDER_ID`'s `437477` fallback (a legitimate, already-
      confirmed draft-mockups default, see the 2026-08-27 entry above) stand
      in for actually asking; (2) a human always makes the final call –
      every run ends with handing back the editor URL and saying a human
      still needs to look, even when every automated check passed; (3)
      prefer the user's own Chrome (this skill's `allowed-tools` already
      include `claude-in-chrome`) over `exportChart`'s PNG whenever a real
      look at how something renders or behaves is in question, not just as
      a fallback. Mirrored the same three points into
      `docs/datawrapper-chart.md` (for human readers) and into
      `references/UNCTAD-datawrapper-ai-guide.md` (as hard rules 8–9 plus a
      new workflow step 0), since that file is meant to work standalone on
      a machine without this repo or its browser tooling – phrased the
      Chrome-preference rule there generically ("if your environment has a
      way to view the live editor") rather than referencing `claude-in-
      chrome` by name. No code changes – this was a documentation/process
      consistency pass, not a new check; `DEFAULT_FOLDER_ID`'s code-level
      fallback is intentionally left in place as a safety net, not removed,
      since the process-level fix (always ask first) is what actually
      prevents a chart landing in the wrong place, and removing the
      fallback would contradict the already-confirmed 2026-08-27 decision
      that `437477` is a fine permanent default for when it's genuinely
      needed.

- [x] **New chart-design conventions from real Uganda SME report charts,
      2026-11-27** – end-to-end test of the `to-web` pipeline on a real
      brief: the brief (`Uganda publication_revisedst_clean.docx`) named
      which Figures needed web charts, and the two actual source chart
      ids were found embedded as `datawrapper.de/_/<id>` links inside the
      docx's own Word comments (not in the visible text) – a new, useful
      pattern: when a brief's own "Figure N" prose doesn't give a chart id
      directly, check the document's comments for one before falling back
      to searching the source folder by title match. Both charts
      (`lLZmM`/Figure 13, `8QaNl`/Figure 14) converted, title/description
      patched from the brief, published, and logged to Drupal. User
      feedback on the result produced several new documented conventions:
      (1) a two-category chart where one side is a specific focus entity
      (e.g. a single country) and the other its own broader aggregate
      (e.g. the region it sits in) gets UN blue for the aggregate/baseline
      and UN yellow for the focus entity – the reverse assignment from the
      existing "focal peer-group vs residual" rule (e.g. G20 vs Other),
      since this is a part-vs-whole relationship, not two peer groups –
      and should stay consistent with how that same entity is already
      coloured elsewhere in the same project; (2) never colour a
      two-category chart with two shades of the same family (the original
      had UN dark blue + UN blue, easy to mistake for one colour); (3)
      spell dollar amounts out as "dollars" in prose, never "US$"/"US
      dollars" (UN convention already assumes US dollars by default,
      only name the currency when genuinely ambiguous); (4) don't stack
      multiple highlight mechanisms on one series – a bar already
      coloured + bold-labelled doesn't also need its value-label text
      coloured to match; (5) the existing "thick bars for very few
      bars/rows (2–3)" guidance was too narrow – confirmed a real 10-row
      chart also reads better thick; (6) column-type value labels default
      to `'inside'` placement, not floating above the column (an
      above-column label visually inflates the column's apparent height);
      (7) separating lines between bars/groups are a situational aid for
      multi-series charts with many categories, not a default. All seven
      written into `SKILL.md`'s "Preparing a chart directly" checklist,
      `references/to-web-conversion-rules.md` (the colour rules, next to
      the existing year-pair/G20-vs-Other rule), `references/good-
      practices-2026-11-review.md`, and the portable
      `references/UNCTAD-datawrapper-ai-guide.md`. Also reconfirmed in
      this run: the already-documented country-names check is easy to
      forget when a chart otherwise looks finished – the user had to ask
      directly ("did you check the country names?") before it got done
      (it turned out all ten country names in the Figure 13 chart were
      already correct) – added a line to the checklist flagging this as a
      separate step, not something the other fixes surface on their own.

- [x] **Five Handbook of Statistics 2026 charts built from raw UNCTADstat
      CSVs, not from existing print charts** – 2026-11-30, folder `464892`
      ("2026 – Handbook of Statistics"). Brief was a `.docx` publication
      page (`HBS2026_PublicationPage.docx`) with no "Suggested graph"
      title/description blocks and no source chart ids – instead, 5 Word
      comments (by Sonia Blachier) anchored to empty placeholder
      paragraphs after each relevant finding, each giving an UNCTADstat
      Data Insights "Online version" link plus a direct CSV download URL.
      **The "Online version" link is not a template to copy** – checked
      all 5 live insight pages and in 3 of 5 cases the online page showed a
      *different* visualization of a related but distinct dataset (e.g.
      comment 1's linked page was a bilateral-flows chord diagram, while
      its paired CSV was a simple North-North/North-South/South-South
      time series) – used the link only as `describe['source-url']`
      citation, and built the actual chart from the CSV + the brief's own
      prose, per the standing "brief's wording is authoritative" rule,
      extended here to also cover the UNCTADstat insight page's prose
      findings when the brief itself gives no exact title/description.
      Chart ids: `f2hY9` (world merchandise exports, with a 2026 nowcast),
      `8XD3d` (North/South trade flows), `SSJED` (FDI inflows/outflows by
      region – see the `grouped-column-chart` orientation fix above),
      `0tyKZ` (digitally-deliverable-services index), `DfGlT`
      (biodiversity-export dependence by economy group). All left
      **unpublished**, per the standing "never publish without being
      asked" rule – this was a build-only run.
      **`check`'s "sums to ~100%" donut heuristic produced a real false
      positive** on `DfGlT`'s data (5 *independent* economy-group
      percentages that happen to sum to ~103 by coincidence, not slices of
      one whole) – built as `d3-bars` instead, by inspecting what the
      numbers actually meant rather than trusting the automated
      recommendation at face value.
      **A genuine nowcast/nowcast-boundary chart** (`f2hY9`, 2010–2025
      actual + a 2026 UNCTAD nowcast point) has no supported per-segment
      dash in this tool's `d3-lines` metadata builder (`buildLineStyles`
      dashes the whole series or nothing) – first handled with the
      benchmark-annotation pattern (a dashed vertical `range-annotations`
      line at the actual/nowcast boundary plus a `text-annotations` label),
      added by hand in the browser's Annotate tab rather than guessing the
      date-axis JSON encoding blind. **The user then replaced this with a
      clearer technique** (2026-11-30, same chart): a shaded `type:
      'Range'` highlight spanning the whole forecast period plus a plain
      `"Nowcast"` text label, and dropped the subtitle's now-redundant
      `"(2026 nowcast)"` parenthetical since the band + label + notes
      sentence already say it – see the new "Marking a forecast/nowcast
      period" section in `good-practices-2026-11-review.md`. Explicitly
      flagged by the user as a technique, not a template – the exact date
      range and label wording are per-chart calls. Also caught: my own
      first-pass notes text said "dotted segment", describing the
      annotation's own rendering rather than the data – the data line
      itself was never dotted, only the (now-removed) boundary marker was.

- [x] **`assignPalette()`'s single-series default was wrong since the
      2026-11-26 theme-order reorder** – fixed 2026-11-30, caught by the
      user on `f2hY9` (the merchandise-exports nowcast chart above): a
      lone, un-highlighted series was getting `SERIES_PALETTE[0]`
      (UN dark blue, since that reorder made dark blue the multi-series
      slot 1), instead of UN blue, the real convention for a single series
      (confirmed against a real published chart, `vAsdn`). Fixed in
      `src/datawrapper-metadata.js`: `colouredNames.length === 1` now
      assigns `UN_BLUE` directly rather than indexing into
      `SERIES_PALETTE`. Also fixed on `f2hY9` itself via `patchMetadata`
      (`color-category.map`), and documented in `good-practices-2026-11-
      review.md` and the portable AI guide's Palette section so this
      doesn't need rediscovering per-chart.
      **Same turn**: the dollar-wording rule ("millions of dollars", never
      "US$"/"$") was confirmed to also apply to chart **titles**, not just
      description/subtitle prose – `SKILL.md`'s bullet only said
      description/subtitle; fixed on `f2hY9`'s title
      (`"...exceed $30 trillion..."` → `"...exceed 30 trillion
      dollars..."`) and the bullet reworded to say so explicitly.

- [x] **`DfGlT` (biodiversity-export-share chart) manually corrected by the
      user, 2026-11-30, four changes** – all reviewed and confirmed
      correct in the editor, three recorded as general findings (fourth
      explicitly flagged by the user as chart-specific, not a rule):
      (1) switched chart type `d3-bars` → Columns, since 5 short-labelled
      categories read better vertically than as horizontal bars;
      (2) reordered the subtitle so the date range is the last element,
      not buried mid-sentence before the unit word ("percentage");
      (3) re-enabled vertical-axis label position "Inside" (reset when the
      type switch moved the measure axis from `d3-bars`' x-axis to
      Columns' y-axis – `buildBaseMetadata()`'s `y-grid-labels: inside`
      only ever applied to the original axis) **and** set Number format to
      `0%` explicitly on both the axis and the value labels (it does not
      follow automatically from the underlying values being percentages –
      defaulted to a bare `0` until set by hand); (4) enabled
      always-visible value labels – explicitly **not** generalized by the
      user to every chart, only reasonable here because 5 short labels
      don't overflow. All four written into `good-practices-2026-11-
      review.md` (the "value-label-visibility: always" bullet gained an
      overflow caveat; new bullets for the vertical-vs-horizontal choice,
      the type-switch-resets-settings gotcha, and the percentage-format
      rule) and the subtitle-ordering rule into `SKILL.md`.

- [x] **`0tyKZ` (digitally-deliverable-services chart) review, 2026-11-30 –
      found and fixed two real code gaps, not just chart-specific edits.**
      The user had manually fixed: brackets removed from `"(2015=100)"` in
      the subtitle, the date range `2015–2025` added to the subtitle (it
      was missing entirely), and the 3-series colours/legend order
      (`Merchandise`/`Digitally deliverable services` → UN blue/UN yellow,
      `Other type of services` → grey and moved last). The first two are
      wording fixes (written into `SKILL.md`). The colour/order fix
      exposed two real bugs in `src/datawrapper-metadata.js` and
      `src/datawrapper-constants.js`:
      1. **`isOtherSeriesName()`'s patterns all missed "Other type of
         services"** – it's not bare "Other"/"Others", doesn't start with
         "All other", isn't "Rest of world". Added a new `/^other\s/i`
         shape (a leading "Other " followed by more words) alongside the
         existing ones.
      2. **`visualize.lines`'s key order (what `buildLineStyles` builds
         from `assignPalette`'s `orderedNames`) does not control a
         d3-lines chart's actual legend/rendering order** – verified by
         fetching the chart's real metadata both before and after the
         user's manual fix: `visualize.lines` and `color-category.map`
         kept the raw CSV's own column order throughout, completely
         unrelated to the displayed order. The real lever, found by
         diffing the user's manually-fixed chart against the API:
         `metadata.data['column-order']`, a 0-indexed array into the raw
         CSV's columns (column 0 is always the x-axis/category column) –
         e.g. `[0,1,3,2]` for a 4-column CSV where the 3rd and 4th columns
         should swap display order. Nothing in this codebase had ever set
         this field. `buildChartMetadata()` now emits it for `d3-lines`
         whenever `assignPalette`'s own reordering (moving an
         Other-shaped series last) actually changes anything from the raw
         CSV's column order – verified it reproduces the user's exact
         manual fix (`[0,1,3,2]`) from the same 3-series input.
      **A third, directly-confirmed colour finding**: when a genuine Other
      series is present and removed from consideration, the *remaining*
      "real" series reset to UN_BLUE-first (then UN_YELLOW), not
      `SERIES_PALETTE`'s own theme-matching dark-blue-first sequence – the
      same reset the single-series case already gets. New
      `WITH_OTHER_PALETTE` constant + a new branch in `assignPalette()`,
      scoped specifically to "an Other series is present" (at the time,
      `SSJED` – 2 plain series, no Other – still used the theme-order
      dark-blue+blue, and the question of whether the *general*
      2-plain-series case should also change was left open).
      **Resolved same day**: the user then corrected `SSJED` itself too
      ("two blues" → UN blue/UN yellow) – the third real case pointing away
      from the Nov 26 theme-order default. `assignPalette()` now has a
      dedicated `colouredNames.length === 2` branch (no highlight, no
      Other) assigning `UN_BLUE`/`UN_YELLOW` directly, matching this file's
      existing year-pair/country-group 2-way blue/yellow convention.
      **Still not extended to 3+ plain series** – no real-chart evidence
      yet that the theme-order sequence is wrong there; flag if that comes
      up.

- [x] **Resolved for real, 2026-11-30, same session: the 2026-11-26
      theme-matching `SERIES_PALETTE` order is retired entirely.** A third
      correction, on a 3-series chart (`8XD3d`, North-North/Between North
      and South/South-South): the user explicitly gave the general rule
      rather than leaving a third special case to be found – default
      sequence is now UN blue, UN yellow, UN dark blue, UN dark yellow,
      purple, green, with **light blue demoted to a last-resort 7th slot**
      ("usually avoid" it, not "never use" it – it reads poorly against
      this theme's own light-blue chart background, a contrast problem,
      not a sequencing one). `SERIES_PALETTE` in
      `src/datawrapper-constants.js` carries this order directly now.
      **Simplified `assignPalette()`** in `src/datawrapper-metadata.js` as
      part of this – removed the three separate special-case branches
      added over the last two entries above (single-series, Other-present,
      2-series) since they're now redundant: the general sequence already
      starts `UN_BLUE → UN_YELLOW`, so one plain `forEach` over
      `SERIES_PALETTE` handles every case. `WITH_OTHER_PALETTE` (added two
      entries ago) is deleted, no longer needed. Verified against every
      real chart this thread has touched (1/2/3/5/7-series, Other-present,
      highlight, bare "Other") – all reproduce the expected colours, 8-series
      still correctly errors.
      **Deliberately NOT auto-applied to `8XD3d` itself**: the user is
      hand-assigning this one semantically (North-North = UN blue as the
      "developed" side, South-South = UN yellow as the "developing" side,
      "Between North and South" = UN dark blue for the literal in-between
      group) rather than by CSV column order, and said directly this
      semantic mapping is chart-specific, not a general rule to encode.

- [x] **A versioned Datawrapper embed URL (`.../<id>/<version>/`) is NOT a
      permanently-frozen snapshot – it's eventually-consistent, not
      immutable.** Corrected 2026-11-30 after initially misreading this as
      a lasting bug (see the superseded version of this entry in git
      history if needed). Context: all 5 HBS2026 charts had already been
      published and logged into Drupal's Datawrapper media directory
      using the exact `publicUrl` the Publish & Embed page shows
      (`.../<id>/2/`). A colleague (Tim Sullivan) then sent back suggested
      title edits for all 5 via tracked changes in the publication-page
      docx (`graph title:` lines anchored to the same comment ids Sonia's
      brief had used for each chart's source link –
      `HBS2026_PublicationPage_TS.docx`). Applying those (title-only
      patches, `describe` spread-and-preserved, verified unchanged) and
      republishing each chart (all bumped to version 3), then immediately
      `curl`ing the *old* logged URL (`.../<id>/2/`), still served the
      stale pre-edit title – confirmed on `f2hY9` and `8XD3d` – which
      looked like a real, lasting problem (the user caught this
      conclusion as likely wrong before it was acted on). **Re-tested the
      same URL about 25 minutes later and it now redirects to `/3/`
      (the same `window.location.href` + meta-refresh page the bare,
      unversioned URL always returns)** – so the old version path does
      eventually start forwarding to the current one, just not instantly;
      this looks like an edge/CDN convergence delay (observed window:
      stale within ~2 minutes of republish, converged by ~25 minutes),
      not a permanent divergence. **Practical upshot**: the already-logged
      Drupal media entries do not need fixing – they self-correct within
      some window after a republish. The bare unversioned URL
      (`.../<id>/`) still reflects the latest version immediately with no
      lag, so it remains the better one to log going forward (see
      `SKILL.md`'s Drupal-logging section) for anything where an
      immediate correction matters (e.g. embargoed material fixed right
      before publication) – but treat the versioned URL as "eventually
      correct", not "permanently stale", if it's already what's logged
      somewhere.
      Final titles applied (all verified via `GET /v3/charts/{id}` and a
      post-republish screenshot): `f2hY9` → "Global merchandise exports
      set to exceed 30 trillion dollars in 2026" (Tim's wording used
      "$30 trillion" – kept as "30 trillion dollars" per the already-
      standing no-$-sign rule, not applied to the live chart verbatim);
      `8XD3d` → "South-South trade's share of global merchandise exports
      has more than doubled since 2000"; `SSJED` → "Foreign investment
      inflows are highest in developing economies, particularly in Asia"
      (verified against the real chart data before applying – developing
      economies' inflows, 900.8, do exceed developed economies', 723.5,
      and Asia's 644.0 is clearly the largest share within developing);
      `0tyKZ` → "Digitally deliverable services have outpaced other
      exports"; `DfGlT` → "Least developed countries rely most heavily on
      biodiversity-based exports".

### Needs verification against a real API call

- [x] **Metadata shape for `d3-lines`** – verified 2026-08-27. Real
      `create` (not `--dry-run`) against `tmp/data-eff8j.csv`, chart
      `ZkeeG` (draft, never published), then `GET /v3/charts/{id}` to
      compare. Everything sent landed exactly as intended: theme,
      language, folder, `describe.intro`/`source-name`, `visualize.
      sharing`/`y-grid-labels`/`color-category.map`, all `publish.blocks`.
      No silent renaming/dropping by the API. Noted for later: Datawrapper
      fills in unrelated defaults we never set (`dark-mode-invert: true`,
      a `basemap`/`map-type-set` pair even on a line chart) – harmless
      now, but a future `lint`/`apply-settings` command comparing full
      metadata trees should ignore these rather than flag them as drift.
- [x] **Line thickness + label/legend for `d3-lines`** – added 2026-08-27
      per user feedback on chart `ZkeeG`. Confirmed by manually setting
      each option in the editor then re-reading `GET /v3/charts/{id}`:
      thickest width is the literal string `"style2"` under
      `visualize.lines.<series name>.width` (not tied to the pixel count
      shown in the UI); `directLabel: false` always (never label next to
      the line end); `colorKey: true` only when there's more than one
      series (a legend), omitted entirely for a single series (the
      title/description already say what the line is, so no legend or
      label at all). Implemented in `buildLineStyles()` in
      `src/datawrapper-metadata.js`, wired in only for `type === 'd3-lines'`
      – not yet checked whether `column-chart`/`d3-bars` have an
      equivalent per-series styling block worth setting the same way.
- [x] **Source line full stop only when it's a sentence** – fixed
      2026-08-27. Was requiring a trailing full stop on every source
      line; a bare "UN Trade and Development (UNCTAD)" isn't a sentence
      and shouldn't have one – only a "based on ..." clause makes it one.
      Fixed `SOURCE_LINE_PATTERN` and `validateSource()` to check both
      directions (missing period when there's a clause; stray period when
      there isn't).
- [x] **Metadata shape for `d3-bars`** – verified 2026-08-27. Real `create`
      against `tmp/data-7U4iN-clean.csv`, chart `ZmNe2` (draft, never
      published), then `GET /v3/charts/{id}` to compare, plus a visual
      check in the editor. Same shared-metadata fields (theme/language/
      folder/describe/sharing/y-grid-labels/color-category) landed exactly
      as sent, same as `d3-lines`. Not yet checked: whether `d3-bars` has
      its own equivalent of `d3-lines`'s per-series `visualize.lines`
      block (bar thickness, value-label styling) worth setting the same
      deliberate way – nothing bar-specific has been set yet, Datawrapper's
      own defaults were left as-is and looked fine on inspection.
- [ ] **Metadata shape for `column-chart`**: still unverified – only
      `d3-lines` and `d3-bars` have been checked against a real response
      so far.
- [x] **Default folder `437477`** – confirmed 2026-08-27. User: "archive"
      is just how Datawrapper names that part of the folder path in the
      URL, not a signal the folder holds archived charts – the real
      folder name is the one at the end of the URL/page title. Fine as
      the permanent default.
- [ ] **Retry/error-handling behaviour**: verified against a mocked
      `fetch` (429/5xx retry, error-message extraction, token never
      leaking into error text) – not yet exercised against the real API's
      actual error response shapes.
- [x] **8 already-published charts sat stale for 45+ minutes after a
      standalone metadata-patch script** – found 2026-09-04, the user
      asking "did you already make the changes based on the word? ... all
      should be already in unctad.org" is what actually surfaced it, not a
      self-check. Context: the 8 "Batch 3" charts (`njBZh`/`bJdyJ`/`X1rUb`/
      `shByA`/`Gj8Yd`/`9sKiZ`/`2r05c`/`VSLLb`) got title/description/notes
      fixes from a tracked-changes docx applied via a one-off script
      (`/private/tmp/apply-hormuz-edits.mjs` + follow-up wipe-bug-fix
      scripts) that called `patchMetadata()` directly – outside this
      skill's normal create/copy-then-publish flow, so the "always
      republish as the last step" rule (already documented, see the entry
      above from 2026-09-03) never got applied. Confirmed via `GET
      /v3/charts/{id}` on all 8: every chart's `lastModifiedAt` was minutes
      after its `publishedAt`. Republished all 8 through the browser
      (`/edit/<id>/publish` → Republish) and re-verified timestamps
      converged (a ~1s `lastModifiedAt`-after-`publishedAt` gap is normal –
      Datawrapper touches both fields within the same publish request, not
      a sign of stale content). Lesson generalized in the skill: the
      republish rule applies to *any* script that PATCHes an
      already-published chart's metadata, not just edits made through this
      skill's own steps – and when asked to confirm a batch is live, check
      `publishedAt` vs `lastModifiedAt` rather than assume a prior publish
      still covers it.

- [x] **`stack-color-legend` was wrongly forced `true` — should default
      `false`** – corrected 2026-09-08, live-testing a real chart (`KRN0n`,
      a stacked-bar sector breakdown). The pipeline (and this doc) had
      conflated two different fields: `categoryLabels.position` (the real
      direct-vs-legend switch) and `stack-color-legend` (a separate,
      cosmetic stacked-vs-flowing legend-layout toggle), assuming both
      needed to be `true` together. Isolated by toggling the "Stack
      labels" checkbox alone in the browser and diffing the chart's full
      metadata before/after — only `stack-color-legend` changed. Per the
      user, it should default `false` (flowing/wrapped legend) in most
      cases. Fixed in `create-datawrapper-pipeline.js` and documented in
      SKILL.md's "Rules baked into the code" section.
- [x] **Renaming a category/column label breaks its `color-category.map`
      key unless the map key is renamed too — and renaming a map key via
      `PATCH` doesn't remove the old one** – found and fixed 2026-09-08 on
      `KRN0n`. Someone had renamed 3 of 6 column headers in the chart's
      data ("Wholesale, retail & hotels" → "... and hotels", etc. — via
      Datawrapper's own `metadata.data.changes` edit-tracking) without
      updating `color-category.map`'s matching keys, which would have
      silently left those 3 series uncoloured (or default-coloured) once
      converted. Fixed by renaming the map keys to match. **Real gotcha
      hit while fixing it**: `PATCH`ing `color-category.map` with a
      renamed key (different property name) doesn't remove the old
      key — nested `visualize` objects deep-merge, so the old and new
      key both ended up in the map (9 keys instead of 6) until the old
      keys were explicitly set to `null` in a follow-up patch, which does
      delete them. **Not yet generalized into `to-web`** — this was a
      manual, chart-specific fix (comparing the map's keys against the
      real uploaded data's column headers via `GET /charts/{id}/data`,
      which needed a one-off `fetch` since `datawrapper-api.js` has no
      `getData` helper yet); worth automating a real-column-order-vs-map-
      keys consistency check if this recurs.
- [ ] **Non-country-group multi-category charts should get `SERIES_PALETTE`
      colours assigned in real data-column order, not left untouched** –
      found 2026-09-08 on `KRN0n` (6 sector categories, no country groups
      or year pairs involved). `to-web` today only recolours
      `color-category.map` for the country-group and year-pair cases —
      any other multi-category chart's colours pass through from the
      print source completely untouched. Per the user: "the colours
      should be un blue, un yellow, un dark blue, un dark yellow, un
      purple, un green if we have this many categories... for non country
      groups we should follow that logic" — i.e. `SERIES_PALETTE` (already
      defined in `datawrapper-constants.js`, already used by the
      from-CSV `create` path's `assignPalette()`) should also apply here,
      assigned in the **real uploaded-data column order** — confirmed
      distinct from `color-category.map`'s own key order, which can drift
      (see the entry above): the true order has to come from the chart's
      actual data (`GET /charts/{id}/data`), not the metadata map.
      Applied by hand this time (`Construction`→blue, `Wholesale, retail
      and hotels`→yellow, `Transport and telecoms`→dark blue, `Finance
      and insurance`→dark yellow, `Business services`→purple, `Other
      services`→green — the last two happened to already be right).
      **Deferred, not yet built into `to-web`**: needs (a) a new
      `getChartData()` helper in `datawrapper-api.js` (no such call
      exists yet), (b) a rule for what happens with fewer than 6 or more
      than `MAX_COLOURED_SERIES` (6) categories — `assignPalette()`
      already handles the `--other`/highlight/overflow cases for the
      from-CSV path, worth reusing rather than reimplementing, (c)
      deciding whether/how this interacts with a chart that already has
      an "Other"-style category (WARM_GREY rule) mixed in with regular
      ones. Ask for a second real example before generalizing further.
      **Second real confirmation, 2026-09-09, `HipZo`** (5 seaweed-product
      categories, "Food-grade seaweed"/"Non-food grade seaweed"/"Agar-agar"/
      "Carrageenan*"/"Alginic acid"): same rule applied by hand again, and
      this time it fixed a real visible bug as a side effect — "Alginic
      acid" had no colour of its own in `color-category.map` at all, so it
      silently rendered in the same colour as "Food-grade seaweed"
      (confirmed visually: identical legend swatch, and the two adjacent
      stacked segments visually merged into one in the chart itself). Also
      found 2 more orphaned map keys ("Food applications"/"Non-food
      applications") that matched nothing in the real data — same class of
      issue as the `KRN0n` key-rename entry above, different cause (never
      matched anything, not a post-hoc rename) — removed the same way (set
      to `null` in the patch). The rule now has two independent real
      confirmations; still not built into `to-web` itself (same blockers
      as before), but the "ask for a second example" bar has been met.
- [ ] **`normalizeSourceLine()` mishandles a `"<name> (<year>) analysis
      based on ..."` source shape** – found 2026-09-09 on `HipZo`. Input
      `"UNCTAD (2025) analysis based on UN Comtrade data for 2022"`
      produced `"UN Trade and Development (UNCTAD) based on (2025)
      analysis based on UN Comtrade data for 2022."` – a stray `(2025)`
      landing right after the prepended "based on", plus an effectively
      doubled "based on ... based on" (not literally identical strings, so
      the existing doubled-"based on" collapse regex doesn't catch it
      either). Root cause: the function's `^UNCTAD\b[.,]?\s*` strip only
      accounts for `UNCTAD` being followed by a comma/period or nothing,
      not by a parenthetical year – the remainder (`"(2025) analysis based
      on ..."`) doesn't itself start with "based on", so the function
      prepends a second one. Not fixed generically – exactly how to phrase
      an org+year citation is a judgment call (tried by hand here:
      `"UN Trade and Development (UNCTAD) (2025) analysis based on UN
      Comtrade data for 2022."`), not a mechanical transform safe to bake
      into the function without a couple more real examples of this shape.
- [ ] **`label-alignment` doesn't mean "value-label position" for every
      chart shape** – found 2026-09-09 on `HipZo`, a 100%-stacked
      horizontal bar chart with the two rows ("Trade share in volume"/
      "Trade share in value") as row categories on the y-axis. The
      existing bar-chart-family rule (`label-alignment: 'right'`, meant
      for "value labels sit to the right of their bar") does NOT apply
      here the way the field name suggests – toggling the Refine panel's
      "Alignment: Left/Right" control (which patches `label-alignment`)
      only moved the row-category labels ("Trade share in volume" text
      itself) left/right against the y-axis; it had no effect on the %
      value labels shown inside each stacked segment. Confirmed by
      toggling it live in the browser and screenshotting before/after –
      reverted back to `left` (the original value) since there was no
      real reason found to prefer right-aligned row labels, and blindly
      applying the existing rule here would have changed the wrong thing.
      **Not fixed in the pipeline** – `to-web`'s existing `label-alignment`
      rule stays as-is for the chart shapes it was actually confirmed
      against (real grouped-bar charts, `xxjf3`); this is a new caveat to
      check for, not a contradiction to resolve: on a 100%-stacked
      horizontal bar with row categories (rather than a category axis of
      bars), verify what "Alignment" actually moves before assuming it's
      the value-label rule from the grouped-bar case.
- [x] **Three more `HipZo` misses, found by the user after publish** –
      2026-09-09, all three now documented in SKILL.md's new "Preparing a
      chart directly" checklist:
      1. `language` was left at whatever the chart already had (`en-US`)
         instead of being set to `LOCALE` (`'en-CH'`) – only `to-web`'s own
         `patchMetadata` call sets this; driving a chart manually (not
         through `to-web`) has to do it explicitly too.
      2. The description still had bracketed unit shorthand –
         `"...by volume (kg) and value (USD), 2022"` – the user changed it
         to `"...by volume in kilograms and value in dollars, 2022"`.
         Generalizes the existing `%`/"GNI p.c." finding (see the
         multiple-columns caveat above) from axis/panel labels to
         description prose generally – but doesn't apply to a genuine
         citation parenthetical like `"(UNCTAD)"` or a year `"(2025)"`,
         only to bracketed unit/measure abbreviations.
      3. The user set `visualize.thick: true` – "as there are only two"
         [rows] – thick bars read better than the default thin ones when
         a chart has very few bars/rows and little else filling the plot.
         Judgment call, not automated (no fixed row-count threshold).
- [x] **First real `d3-scatter-plot` build, plus two more `classifyCountryGroup`
      /label-opening gaps** – 2026-09-09, `fqrFs` (PCI input-missing-rate vs.
      World Bank SPI index, 184 countries, no print source chart existed –
      built by copying an existing scatter chart, `ISjSH`, as a styling
      template per the brief's own suggested approach for untested chart
      types, then uploading new data). Full build notes now live in
      SKILL.md's new "Building a `d3-scatter-plot` chart" section
      (tooltip-variable-name gotcha, inherited-template-baggage caveat,
      percentage-vs-plain axis format, regression line has no auto equation
      text). Two real code fixes from this same chart:
      1. `classifyCountryGroup()` didn't recognise "Developing (excl.
         LDCs)" at all (only bare `/^developing$/i`) – would have left
         that whole group uncoloured. Fixed with a narrowly-scoped second
         pattern, not a general "starts with Developing" match.
      2. `buildCountryGroupLabelOverrides()` only opened up bare `ldc`/
         `sids` abbreviations, not a qualifier living inside an otherwise-
         fine "developing" name – the user's own edit expanded "Developing
         (excl. LDCs)" to "Developing (excluding LDCs)" in the legend.
         Fixed by spelling out an `excl.` substring in place when present,
         leaving bare "Developing" (no such substring) untouched.
      Both fixes verified against `classifyCountryGroup`/
      `buildCountryGroupLabelOverrides` directly, not just visually.
- [ ] **Two-series charts with no country-group/year-pair match still default to UN blue + UN yellow when styled by hand** –
      confirmed twice 2026-09-23 (`5ygsg`: Domestic vs External debt; `hXIzd`:
      2025 vs Average 2015–2025) – neither matches the existing country-group
      or year-pair rules, yet the user set `color-category.map` to
      `{UN_BLUE, UN_YELLOW}` manually both times. Not yet generalized into
      `datawrapper-constants.js`/`to-web` – open question is whether it
      should fire for any unmatched two-series chart or only a narrower
      case. Ask before coding.
- [ ] **`y-grid-format`/`value-labels-format` should be set explicitly from
      the data's real unit, never left on Datawrapper's "auto"** – `to-web`
      never sets either; `auto` silently mis-rounds (already seen on
      `tables`/`d3-scatter-plot`) and, on large values, abbreviates to k/M
      (confirmed on a 6-figure Djibouti chart, ~530 000 rendering as
      "530k"; fixed with an explicit `'0,0'` format, matching the project's
      space-grouped-never-abbreviated number convention). `maxInnerLabels: 3`
      (caps non-endpoint point labels on a dense line) seen once on
      `5ygsg`, not yet confirmed as a fixed default.
- [ ] **"No brackets in description" is broader than just unit
      abbreviations** – any parenthetical aside (e.g. `"(Index: 2015 =
      100)"`) should be folded into prose, not just unit shorthand like
      `(%)`; a genuine citation parenthetical like `"(UNCTAD)"` is still
      fine. Year/period always goes last in the sentence (confirmed 4x).
      Unit wording: "percentage" (not "per cent"), stated as prose before
      the year. "US$" → always "dollars" in prose.
- [ ] **`text-annotations.position.x`'s coordinate system is chart-type/
      axis-type dependent** – a literal date-time string
      (`"2017/04/09 06:26"`) on a `d3-lines` chart with a time x-axis, vs.
      percentage-of-plot-width on categorical/bar-family charts. Check the
      axis type before assuming either convention.
- [ ] **Root-cause bug: the country-group/year-pair colour rule, and
      `buildLineStyles`'s legend/width rules, only fire when the source
      chart already had a non-empty `color-category.map`** –
      `create-datawrapper-pipeline.js` ~line 200-201 gates the whole block
      on `sourceColorMap && Object.keys(sourceColorMap).length > 0`, so it
      only ever *recolours* an existing map, never derives one from
      CSV/series names when the source had none (common – many print
      charts rely on Datawrapper's default palette instead of an explicit
      map). Confirmed across 4 real chart-type families: bar, grouped-
      column, stacked-column, d3-lines (`sXZca`, `pl6sk`, `ftd2O`/`zVNei`).
      On d3-lines specifically, `buildLineStyles` also never ran at all
      (no direct-label-off, no shared-legend, no thickest-line) for the
      same reason. **Not fixed** – needs the series-name source widened to
      fall back to the uploaded CSV's header/category-column values when
      `sourceColorMap` is empty. Separately: the always-thickest-line
      default should probably have an exception for noisy daily-frequency
      data – not yet confirmed with a concrete example.
- [ ] **A literal blank CSV row used as a print-only visual group-spacer is
      an anti-pattern to flag, not carry through** – confirmed on `sXZca`:
      fixed by adding a real `Category` column and turning on
      `group-by-column: true` + `show-group-labels: true` instead of the
      blank-row hack. Not automated (naming the group boundaries is a
      content decision) – flag and ask on any bar/column-family
      conversion with a blank CSV row.
- [ ] **Y-axis-extend-to-next-gridline threshold** – extend `custom-range`'s
      max to the next grid-step multiple when the real max sits roughly
      half a step or more past the last labeled gridline (confirmed
      needed on `hXIzd`, ~60% into the next step; confirmed *not* needed
      on `zVNei`, ~3% in). Two data points, not coded. Separately,
      **y-axis doesn't have to start at 0 for an index/rebased series**
      (e.g. "2015 = 100") that only moves one direction from its
      baseline – confirmed once on `pl6sk` (`custom-range-y:
      ["80","220"]`), not coded.
- [ ] **`to-web` clears `custom-ticks*` on conversion but never
      `custom-range`/`custom-range-y`** – confirmed on `zVNei`: a stray
      print-source typo range (`["200","1200"]` against real data
      spanning 0–12 400) carried straight through untouched. Should get
      the same clear-or-sanity-check treatment as `custom-ticks*`.
- [ ] **Stacked chart types should sort the largest segment to the
      bottom** (`visualize['sort-values']: true`) – not yet applied
      automatically by `to-web` for `stacked-column-chart`/stacked types;
      confirmed as the user's explicit preference on `zVNei`.
- [ ] **Abbreviation-opening applies to any data-driven category/row
      label, not just LDC/SIDS** – confirmed on "SDR" → "Special Drawing
      Rights (SDR)" on `zVNei`; requires a direct CSV/data edit (same
      mechanism as the existing `multiple-columns` axis-label caveat),
      not a metadata patch. A renamed label leaves a harmless stale,
      now-unused key behind in `color-category.map`.
- [x] **A print source chart's data can be outright wrong, not just
      stale** – confirmed on 3 of 5 Djibouti report charts when re-sourced
      from an authoritative xlsx: (1) years with genuinely missing data
      (`#VALUE!`/`..`) should stay blank, not `0`; (2) one Datawrapper
      source chart (`hxPQ0`) showed the *wrong metric* with cyclically
      swapped row labels (Djibouti/LDC/LMC rotated one position) – a
      chart's own title/intro is not evidence it shows what it claims,
      spot-check real values against an independent source; (3) a
      natural-disasters period breakdown had a genuine data revision
      (100 000-person swap between two EM-DAT periods), confirmed via the
      raw event log, not an extraction error.
- [x] **Two tooling gotchas re-uploading corrected CSVs**: a bash heredoc
      (`cat > file << 'EOF'`) can silently collapse consecutive tabs in a
      row with many blank cells, shifting real values into the wrong
      columns – verify per-row column count programmatically, or build
      the file with Python/Node instead of a hand-typed heredoc. And
      `uploadData` on an existing chart can silently reset
      `color-category.map`/leave a stale `custom-range` from the previous
      data – re-verify manual styling fixes after *every* `uploadData`
      call, not just once at the end.
- [x] **A print reference chart's own secondary axis can be genuinely
      mislabeled, not a sign the extracted data is wrong** – confirmed on
      Djibouti's GDP chart: the reference's "Millions of constant 2015
      dollars" right axis was off by ~90–100x (the real series is
      690→3,481 *million*, i.e. billions). Resolved via an economic-
      plausibility check (Djibouti's real GDP order of magnitude) plus
      matching proportional growth shape, not just visual shape-matching.
      When a print reference's axis reading conflicts with independently-
      sourced data, sanity-check real-world magnitude before assuming the
      extracted data is wrong.
- [ ] **Real bug: `classifyCountryGroup` only matches bare "developed"/
      "developing", so almost every real series name falls through
      unclassified** – confirmed 2026-10-06 on the "World of Debt" web
      summary charts: two already-published source charts both had
      "Developed Countries" coloured `#004987` (UN_DARK_BLUE, the SIDS
      colour) instead of UN_BLUE, because the regex requires an exact
      `/^developed$/i`/`/^developing$/i` match and "Developed Countries"/
      "Developing Countries Excluding China" never match at all – `to-web`
      silently left whatever the source already had. The user manually
      corrected both to UN_BLUE after copying. **Needs a wider match**
      (word-boundary prefix, stripping a trailing "Countries" and
      qualifiers like "Excluding China") rather than requiring the bare
      word – not yet fixed.
- [ ] **Multi-region categorical data (not a developed/developing pair)
      gets the full 4-colour UN palette, with an "excluding China" variant
      sharing its parent region's colour family at the dark shade** –
      confirmed 2026-10-06, two real charts: a 4-region panel (Africa→
      yellow, Developing Asia and Oceania→blue, Latin America and the
      Caribbean→dark yellow, Developing Asia and Oceania Excluding China→
      dark blue) and a 3-region area chart using the same first three.
      Same pairing logic as SIDS=dark-blue-of-developed/LDC=dark-yellow-
      of-developing, extended to an arbitrary region set. Not automated –
      no existing rule covers non-developed/developing multi-region
      categoricals at all.
- [ ] **A bounded percentage/share metric with a narrow real range can
      have its y-axis zoomed to the data's own range, not just an index-
      rebased series** – confirmed on a real external-debt-share line
      chart (range 44–53%, axis set to 40–55 rather than 0–100).
      Broadens the already-logged "index=100 doesn't need to start at 0"
      exception: the real criterion is a bounded, narrow-range metric
      where starting at 0 flattens the visible trend, not specifically an
      index/rebased series.
- [x] **"In X of US dollars" should drop both "in" and "US", reading as
      bare "X of dollars"** – confirmed 2026-10-06: user changed "in
      trillions of US dollars" to "trillions of dollars". Refines the
      already-logged "US$ → dollars" rule with the exact construction to
      use (no leading "in", no "US").
- [x] **Explicit `y-grid-format` needs decimal precision matched to the
      data, not just any non-auto value** – confirmed on two sibling
      charts same day: `'0'` (no decimals) for a whole-percentage metric,
      `'0.0'` (one decimal) for a chart whose values are like 1.2/5.6.
      Refines the already-logged "set explicit y-grid-format" rule.
- [x] **The Publish & Embed page's "Republish" button needs 2 clicks far
      more often than the already-documented "sometimes 1 extra click"
      note suggests, and the page's own banner/version-history panel can
      lag behind reality** – confirmed 2026-10-06 across a 20-chart
      republish batch (metadata-only edits, no visualize changes): roughly
      a third of the charts silently failed to republish on the first
      2-click attempt (banner still read "Your visualization is published"
      steady-state, no "Congrats" message, `publicUrl` version number
      unchanged) and needed a 3rd click. The visible banner text and the
      right-hand version-history panel are not reliable confirmation by
      themselves – they can show a stale "Published version" tag for
      several seconds while a click is still being processed, or fail to
      reflect a click that didn't register at all. **The only fully
      reliable success signal is the `publicUrl` version number in the
      "Share & Embed" box actually incrementing** (cross-checked against
      `GET /v3/charts/{id}`'s `publishedAt` going recent) – check that,
      not the banner, before moving to the next chart in a batch.
- [x] **`metadata.data.changes` doesn't reliably patch a bar chart's own
      row/category label, even though it works for column headers** –
      confirmed 2026-10-06 fixing two country names on a single-series
      horizontal `d3-bars` chart (`FE3Iw`): a `data.changes` entry
      targeting `column: 0` (the label column) saved correctly and showed
      up in `GET /v3/charts/{id}`'s `metadata.data.changes`, but never
      appeared in the rendered chart (`exportChart`, re-checked after a
      delay to rule out caching) – re-publishing afterward didn't help
      either. The already-documented successful uses of `data.changes`
      (the "2000-2009"→"2000–2009" period headers, the "Manifacturing"
      typo) were both column-header (`row: 0`) or interior-cell edits, not
      a row-label/category-axis edit. **For a bar-chart-family row label,
      skip `data.changes` and re-upload the corrected CSV via
      `uploadData` directly** – same category as the already-documented
      `multiple-columns` axis-label caveat (the label comes from the raw
      data, not an overlay), now confirmed to also apply to plain
      `d3-bars`, not just `multiple-columns`.
- [x] **Official-UNCTAD-country-name check applied retroactively to the
      20 TDR2026 web charts** – only two charts
      had individual country names in their data at all (`FE3Iw`/`tFFRs`,
      both lists of ~25 countries); everything else used region/country-
      group aggregates, which this rule doesn't cover. Found and fixed 2
      real mismatches, both in `FE3Iw`: "Moldova" → "Republic of Moldova",
      "Macedonia" → "North Macedonia". `tFFRs`, despite a very similar
      country list, had zero mismatches. A prose country name in a chart
      title/description (e.g. "Democratic Republic of the Congo" in
      `ZqaLy`'s title) is **not** held to the abbreviated statistical-
      classification spelling ("Dem. Rep. of the Congo") – the TDR2026
      PDF itself uses the full name in running prose/captions, only
      UNCTADstat's own data tables use the abbreviated form. The rule
      applies to data labels (legend/axis/category values), not prose.
- [x] **Converting a chart from `multiple-columns`/`grouped-column-chart`
      to plain `column-chart`** (via `PATCH /v3/charts/{id}` with
      `{ type: 'column-chart' }`, top-level field, not under `metadata`)
      – confirmed 2026-10-14 on a real single-series TDR2026 chart
      (`M6YSV`, Figure III.7A): works cleanly and the existing `visualize`
      object survives the switch, but two real gotchas surfaced
      immediately after:
      - **A metadata PATCH that bundles `describe` together with the
        *entire* carried-over `visualize` object (spread from before the
        type change) can silently no-op the whole call** – `PATCH`
        returned `200`, but neither `describe` nor `visualize` actually
        changed on re-fetch. Isolating `describe` alone, then `visualize`
        alone, in separate calls both worked individually. Root cause not
        fully isolated (which specific leftover `multiple-columns`-only
        key triggered it), but the practical rule: **after changing a
        chart's `type`, patch `describe` and `visualize` in separate
        calls, not combined in one**, and always re-fetch to confirm
        before moving on rather than trusting a `200`.
      - **A custom y-axis tick beyond the auto-detected range needs
        `custom-range-y` set *together with* `custom-ticks-y` – setting
        `custom-ticks-y` alone has no visible effect**, even though it
        saves correctly and the API round-trips it unchanged. Confirmed
        by setting only `custom-ticks-y` via the API (silently no visual
        effect across multiple re-exports), then reproducing the exact
        same final field values through the live editor UI (`Custom
        range` max + `Custom ticks`, both under Refine → Vertical axis),
        which *did* render correctly – **and an API-only export then
        reflected the same fix once the chart had also been saved once
        through the editor UI**, even though the stored metadata was
        provably identical before and after that UI save. This means
        `exportChart`/the API GET response are not reliable proof a
        visual change has actually propagated to the render when the
        only edits were made via the API – the previously-documented
        "exportChart renders the chart exactly as published" assumption
        has a real exception here, at least for axis-range-dependent
        ticks on `column-chart`. When an API-only patch doesn't show up
        in an `exportChart` render despite round-tripping correctly in
        the metadata, try the same edit once through the live editor UI
        before concluding the field is wrong.

### Deferred, not built yet

- [x] **`lint` / `apply-settings` – built 2026-11-26**, as part of
      reconciling a handover bundle of earlier Claude Chat research
      (`src/datawrapper-lint.js`, wired into `bin/create-datawrapper-chart.js`).
      `lint` fetches a chart, diffs it against `buildBaseMetadata()`'s 11
      settings (a target key absent from the chart's own
      `metadata.visualize` is reported "not applicable", not "non-compliant"
      – e.g. a donut chart has no `y-grid-labels`), runs `validateChartText`
      against its current `describe` fields, flags `isMapChartType`, and
      does a best-effort palette check (any `color-category.map` hex not in
      the known UNCTAD palette/role list gets a warning – not a strict
      order check, since country-group/year-pair/highlight exceptions are
      real and legitimate). `apply-settings` diffs the same way and patches
      only those 11 keys, re-fetches to verify, and always reports the
      chart as not published. Verified against three known-good real charts
      (all fully compliant) and one known abandoned draft, `vX09U` (correctly
      flagged: `en-US` locale, placeholder title, sharing disabled,
      `y-grid-labels: auto`) – see
      `.claude/skills/create-datawrapper-chart/references/good-practices-2026-11-review.md`.
- [ ] `publish` – the only command that would make anything public;
      `publishChart()` exists in `src/datawrapper-api.js` but is
      deliberately never called from any CLI command yet.
- [ ] `export` – PNG export via `GET /charts/{id}/export/png`;
      `exportChart()` exists but is unwired.
- [ ] Chart types beyond `d3-lines`/`column-chart`/`d3-bars` – e.g.
      `d3-scatter-plot`, `stacked-column-chart` as its own explicit type
      rather than just a `check` recommendation. The brief's suggested
      approach for these is `POST /charts/{id}/copy` from a manually
      pre-styled template chart, not guessing the metadata shape from
      scratch. `tmp/create_datawrapper_charts.py` (a real script from the
      UNCTAD media-intelligence project) covers `d3-scatter-plot` and
      `d3-maps-choropleth` (the latter n/a here – UNCTAD doesn't publish
      Datawrapper maps) and could inform the scatter-plot case.
- [ ] `--json` output on `create`/`check` – implemented, not yet checked
      against a real downstream consumer.

## `un-audit-project`

- [x] **`SYNC-PROD` is gated only on `buildChanged`, not on remaining
      vuln count – confirmed against a real run** – 2026-09-21, investigated
      after the user asked why `2026-palestine_report` showed a `sync-prod`
      run with no prod-impact vulnerabilities. `src/pipeline.js` (~line
      260-329): `syncProdStatus` only checks whether the built output
      differs before/after the update+fix step (`buildChanged`, via
      `diffBuildFiles`) – it never looks at `remainingProdImpact` or the
      vulnerability counts at all. A routine non-security dependency bump
      that changes the build output triggers `sync-prod` exactly the same
      as a real vulnerability fix would.
      **Root cause of the build change itself, traced deeper than "an
      audit fix happened"**: `src/pipeline.js:221` runs `npm update`
      *unconditionally*, before `npm audit fix` (line 222), on every real
      (non-dry-run) run – regardless of whether the baseline audit found
      anything. `npm update` bumps every dependency to the latest version
      matching its `package.json` semver range, vulnerability or not. For
      `2026-palestine_report`'s commit `e491984`, replaying `npm audit
      --json` and `npm audit fix --dry-run --json` against the exact
      pre-commit lockfile (copied into a scratch dir, no install)
      confirmed **zero vulnerabilities and zero proposed audit-fix
      changes** – `npm audit fix` alone would have left `react`/
      `react-dom`/`scheduler`/`@unctad-infovis/general-tools`/
      `@unctad-infovis/unctad-flags` exactly where they already were
      (19.2.8/0.27.0/1.7.2/1.0.2). The actual bump to 19.3.0/0.28.0/1.7.3/
      1.0.3 in the real commit came entirely from the `npm update` step,
      which then changed the minified bundle
      (`dist/js/*.min.js`/`dist/css/*.min.css`/`dist/index.html`) enough
      to trip `buildChanged` and fire `sync-prod` – all five bumps were
      patch/minor releases within already-declared `^` ranges, none
      security-driven. The commit message `chore: npm audit fix + update`
      (a fixed string in `commitAll(...)`, line ~281/285) is accurate –
      it covers both steps, not just the audit-fix one, which is easy to
      miss since the `SYNC-PROD` report column implies a security
      connection that isn't actually there.
      **Not a bug** – this is the pipeline working as designed (keep
      dependencies current, not just vulnerability-free) – but worth
      knowing when reading a report row: a `sync-prod` with `PROD-IMPACT:
      0` almost always means "routine `npm update` changed the bundle",
      not "a vulnerability was silently fixed in prod."

## Cross-project audits

- [x] **Highcharts version survey across all UNCTAD projects** –
      2026-09-21, read-only, no files changed. Surveyed all 111
      `package.json` files under `~/Work/unctad` (51 with a direct
      `highcharts` dependency), cross-referenced each against its
      `package-lock.json`-resolved version. By year of project: 2022 (11
      projects, all `10.3.3`); 2023 (18 projects, split `10.3.3`/`11.4.8`);
      2024 (7 projects, all `11.4.8`); 2025 (10 projects, mostly `12.6.0`,
      one outlier `2025-tariffs_dashboard` on `13.0.2`); 2026 (2 projects,
      both `13.0.0`). Current latest upstream is `13.0.2` (confirmed via
      web search). No project declares `highcharts-react-official` or
      `highmaps` as a separate dependency. `un-init-project` itself has no
      Highcharts dependency.
      **Security relevance checked**: zero new Highcharts CVEs reported in
      2026; the only 2026 advisory activity (`CLSA-2026-1782867614`,
      2026-08-04) is a TuxCare/CloudLinux backport of two old CVEs
      (XSS – fixed upstream in v9; ReDoS in `SvgRenderer.js` – fixed
      upstream in v6.1.0). Every version in use across every project
      surveyed (`10.3.3` through `13.0.2`) already ships well past both
      fixes – no security-driven upgrade need identified for any project.
