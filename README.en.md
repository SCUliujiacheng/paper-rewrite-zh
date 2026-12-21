# Paper Rewrite

A local workbench for revising AI-assisted drafts and checking what changed.

This is an experimental preview. The workbench and local inference run end to end, but outputs can omit disclaimers, shift modality or make only minor edits. They need paragraph-by-paragraph review. Known failures and raw records are published alongside the code; this is not a guarantee of publication readiness or passing detection.

Rewriting a paragraph should not quietly change a measurement or turn a tentative conclusion into a firm claim. This project keeps the source next to the revision, checks concrete details, and shows rejected candidates instead of hiding them.

[Releases](https://github.com/SCUliujiacheng/paper-rewrite/releases) · [Start locally](docs/downloads.md) · [Model setup](docs/model-setup.en.md) · [Detector reports](docs/detectors.md) · [Evaluation and limits](docs/evaluation.md#english-summary) · [中文](README.md)

## What it does

- Revise selected paragraphs in a formatted Word copy. Text modes also support TXT, Markdown, simple DOCX, saved drafts and optional reload recovery.
- **Compare drafts** checks two existing texts locally without model weights. Inspect changed paragraphs, filter those with findings and export the checked pair as JSON.
- Verbatim terminology, numeric/unit and citation checks, formula and URL protection. Any issue, including a warning, withholds the candidate from automatic selection.
- Edit the revision and run a fresh check. The export keeps the original model report separate from a `manual_revision` record.
- Preserved headings, tables, code and reference sections. TXT and JSON exports include reviewable results.
- Separate, opt-in detector comparisons through a GPTZero adapter or imported reports. “Not run” is never represented as a zero score.

Available local backends are the existing [humanizer model](https://huggingface.co/jialinyyzz/humanizer) and the general instruction model [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B). This project did not train those weights; it implements the workbench, orchestration, checks and reports. The Qwen path is not a detector-evasion fine-tune. See [NOTICE](NOTICE) for attribution.

**The first live web comparison showed no reduction: GPTZero displayed 99% for both one Chinese synthetic source and its rewrite.** The UI also warned that the text was under 100 words and might be less accurate. The English pair was blocked by a free-scan/registration limit. [Raw evidence and limitations](docs/core-iteration-2026-10-14.md) are public. This is not a paper-detection pass rate or a guarantee of acceptance. Rule checks cannot prove semantic equivalence; review the content and follow your institution's AI-use and disclosure rules.

## Run locally

The release ZIP includes a prebuilt frontend and does not require Node.js. See [download instructions](docs/downloads.md). The steps below are for a Git checkout.

Install Python 3.12, [uv](https://docs.astral.sh/uv/getting-started/installation/), and Node.js 22.20 or a newer 22.x release. For model rewriting, also follow [the model setup guide](docs/model-setup.en.md). Comparing existing drafts only needs the local workbench.

Run these commands from the repository root. For generation, start Qwen at `http://127.0.0.1:8091`.

```sh
uv sync --locked --python 3.12
npm --prefix web ci
npm --prefix web run build
uv run paper-rewrite serve --backend qwen --open
```

Open `http://127.0.0.1:8765`. Try the built-in sample before importing your draft. The interface has Chinese and English controls; interface language and draft language are independent.

### Check existing drafts

Choose **Compare drafts**, then paste or import both texts. Optionally enter one protected term per line, up to 30 terms of 100 characters each. Click **Check drafts** to see changes and filter flagged paragraphs. Editing either text or the terms invalidates the report. The JSON export includes both full texts, terms, checks and hashes. Keep it private.

The CLI `check` command and manual rechecks use the same rules. Blocks are paired in order, including headings, code and references. This flags measurements or citations swapped across paragraphs even when document totals match. If block counts, protected-block positions or processing limits prevent pairing, the report warns that only whole-document checks ran. Verify reordering, changes within a paragraph and meaning manually.

Each draft can contain up to 12000 characters, 60 paragraphs and 1000 characters per prose paragraph. The default is two candidates per paragraph, up to three. The first changed candidate with no audit issues is selected. These rules are conservative and may flag valid paraphrases. There is no automatic paid detector loop.

Reordered values and citations within a paragraph can trigger warnings even when the totals match. The numbers after # identify their positions. Please verify which claims they belong to. These warnings prevent automatic acceptance. They cannot detect every change of meaning or a swap of labels that leaves the numbers in the same order.

### Save your work and resume

1. Before leaving, click **Save draft** and verify that your `.paper.json` download completed. It includes all editor text from both modes, including hidden text, protected terms, draft language and candidate count. Keep this plain-text file private. The limit is 1 MB.
2. Choose **Open draft** to resume. Recheck the text. Draft files exclude prior checks, generation reports and consent to send text externally. Use **Export JSON** separately to retain evidence. Review reports cannot be opened as drafts.
3. **Restore on reload** optionally stores the draft as plain text in this tab's session storage. It protects against accidental reloads. Closing, restoring or duplicating a tab can lose or copy the session, depending on the browser. Avoid this on shared computers. Turn it off or clear drafts to remove this tab's copy. If saving fails, download a draft file immediately.
4. Editing the source or terms preserves manual revisions and invalidates old checks. A failed generation retry leaves the previous draft available. Save before confirming a replacement, example or clear action.

### Edit a formatted Word copy

1. Keep the original. In **Word copy → Choose Word file**, open a trusted, unencrypted, macro-free `.docx`. The complete file goes to the local service for inspection and export, including any comments, metadata and external links. The copy keeps those parts. Review them before sharing.
2. Select an editable paragraph and type into **Revised text**. Manual editing and export work with the model offline. To request a suggestion, set the text language and protected terms. **Suggest rewrite** sends only the selected original paragraph and terms to the configured model. Review the result and choose **Apply suggestion** to use it.
3. Before leaving, choose **Save paragraph edits** to download your work. This plaintext JSON contains revisions, pending suggestions, queued paragraph IDs, terms, language and an original-file fingerprint. Keep it private. To resume, reopen the **exact same original file** and use **Load paragraph edits**. Even a Word resave may change its fingerprint. You can save incomplete paragraphs to a draft. Fix blank, multiline or oversized edits before exporting a Word copy.
4. Choose **Export formatted copy**. If checks flag changes, review each affected paragraph and correct it or choose **Confirm export** to proceed. Open the new `-revised.docx` and verify wording, page breaks, field results, numbering and references. Text length can change pagination.

The editor replaces text in top-level body paragraphs with uniform run formatting. It retains paragraph and run properties. Tables, pictures, fields, hyperlinks, tracked edits, mixed formatting and recognized reference sections stay locked. Locked previews are abbreviated. Edit those items in Word. Use the text modes below for excerpts from unsupported documents. This tool does not create tracked changes or reproduce Word’s page layout on screen.

Limits are 12 MiB per DOCX, 48 MiB expanded, 2,048 archive entries, 4 MiB body XML and 5,000 top-level blocks. Use one non-empty line per edit, up to 12,000 characters without tabs. Suggestions accept up to 1,000 characters per original paragraph. The edits file limit is 4 MiB. Encrypted, macro-enabled, digitally signed or malformed packages may be rejected.

Use Word itself to edit documents with editing protection or Track Changes turned on. The copy editor refuses these settings to avoid untracked edits.

#### Find paragraphs and review changes

- Search for a phrase, a citation such as `[12]`, or an exact paragraph number such as `#120`. Search runs in this tab across source paragraphs, edits and pending suggestions. Only the first 150 characters of a locked block are available. Each paragraph appears once. Select a result to jump to it. In the search box, Enter and Shift + Enter move between matching paragraphs.
- **To do** counts each paragraph once across the queue, unreviewed suggestions, retained originals, unchecked edits and flags. These categories can overlap. Use the filters to narrow the list, then **Back to search** to return from the editor. Searching and filtering leave the queue and export scope unchanged.
- **Check all edits** applies the same local checks as Word export without downloading a file or calling a model. Inspect **Flagged** to find changes in numbers, citations or negation, invalid edits and rejected suggestions. Changing text invalidates that paragraph’s edit check. Changing protected terms or restoring a draft clears all checks. A clean check still requires human review.
- Use **Save paragraph edits** or enable local autosave even if every attempt retained the original. Inspect any rejected candidates before leaving. The draft saves only a paragraph ID and reason for each retained attempt. It omits rejected candidates, old check reports and permissions.
- After restoring, choose **Review retained text**. Failed and risky attempts still appear under **Flagged**. A paragraph awaiting a retry counts once in **To do**. **Reviewed, close record** removes only the marker, preserving manual edits and queue selections. Choose **Resume** to retry unfinished work. Export rechecks every edit.
- Drafts with retained records use format v4. Use this build to reopen them. Versions 1–3 still load, but records omitted by older builds cannot be recovered.

#### Optional Word autosave

- The default is off. Choose **Enable local autosave** for an open original in a recent Chrome or Edge browser. Wait for **Saved locally** and the timestamp before leaving. Changes still marked as saving can be lost. Keep a separate downloaded copy.
- Reopen the same original in the same browser profile at the same address and port. Choose **Restore and resume autosave**. This restores the paragraph, edits, terms, language and pending suggestions. Checks and permissions do not come back. Choose **Resume** separately to continue generating.
- There is one plaintext snapshot per original in browser local storage. It contains draft data, your paragraph position and a timestamp. It excludes the Word file, file name and prior reports. Avoid on shared computers. Storage limits, private browsing or clearing site data can prevent recovery. Download the JSON to switch browsers, addresses or editions.
- If another tab saves or deletes this draft, autosave pauses without replacing your edits. Save your current version to JSON before restoring a different one. **Save this version instead** replaces the previous local copy after confirmation. If storage fails, check the timestamp before using any older copy.
- Pausing or closing retains the local copy. **Delete local draft** stops autosave and removes the saved version for that original. Without an open document, **Clear local Word drafts** removes the Word drafts for this site, even when you no longer have the original. Text mode drafts and downloaded files are separate.

#### Review several paragraphs together

- Set the text language and terms first. Open **Batch rewrite** and tick the paragraph numbers, or choose **Select all eligible** across pages. The list excludes locked and edited paragraphs, pending suggestions and source paragraphs over 1,000 characters.
- Choose **Generate selected**. Each request sends one original paragraph and its terms to the configured model in document order. You can keep editing other paragraphs. **Pause** interrupts the current request. **Resume** retries unfinished work. Switching modes pauses a running batch. **Cancel batch** clears the remaining selection and keeps finished suggestions. If generation stops unexpectedly, reconnect the model and resume.
- **Review pending** shows the original and the suggestion together. **Apply and review next** checks one suggestion and continues. **Next suggestion** leaves it pending. **Dismiss suggestion** removes it. The app asks before replacing manual edits and rechecks the text against current terms, numbers and citations before applying. Review any paragraphs without usable suggestions under **Review retained text**.
- **Save paragraph edits** also includes pending suggestion text and unfinished paragraph IDs. After loading, choose **Resume** when ready. Earlier paragraph drafts still open. Generation history and rejected attempts stay in the current page. Only accepted suggestions and manual edits appear in the exported Word copy.

### Text-only import and export in the other modes

TXT and Markdown accept UTF-8 or UTF-16 with a byte order mark, up to 100 KB in the browser. The local service converts unencrypted `.docx` files in memory. The archive limit is 4 MB and the body XML limit is 2 MB. Paragraphs are separated by blank lines. Recognized Heading 1–6 styles gain Markdown heading markers.

**Keep the original Word document.** Only body text is imported. Formatting, hyperlink destinations, headers, footers and comments are omitted. Unsupported structures including tables, equations, images, auto-numbering, fields and tracked changes may prevent the entire import. Paste the passage instead. Verify the extracted text against the original, especially numbers, citations and superscripts. **Export Word** creates a fresh text-only DOCX with literal Markdown characters. The CLI can also read DOCX and create new Word documents for output paths ending in `.docx`. Legacy DOC and PDF files are unsupported.

## CLI

```sh
uv run paper-rewrite rewrite draft.txt -o revised.txt --report review.json --backend qwen --language en --keep BM25
uv run paper-rewrite check draft.txt revised.txt --keep BM25
```

Existing output files are not overwritten. Rewrite exit codes: 0 completed, 2 partial or unchanged, 3 model failure, 1 input/file error. All outputs still require human review. `check` returns 2 for blocked differences.

## Privacy and scope

Drafts are processed between your browser, the local service and the local model. The server does not persist manuscripts, collect analytics or automatically upload text. Browser reload recovery is off by default. Exports are saved at your request.

External comparison requires a server-side `GPTZERO_API_KEY`, explicit consent and a click. It sends both texts to GPTZero and may cost money. Cancellation stops further processing; it cannot recall text already sent. Never put credentials in frontend code or Git.

This is a single-user localhost application, not an authenticated multi-user service. Do not expose it to the internet.

## Development

```sh
uv run pytest
uv run ruff check src tests scripts
npm --prefix web test
npm --prefix web run build
```

The frozen smoke corpus contains eight Chinese and six English precision-stress passages. A supplementary prose set contains six Chinese and four English methodological proposals. Both sets are synthetic, not real papers or held-out generalization evidence. See [evaluation notes](docs/evaluation.md) for commands, raw outputs and failures. Passing software tests is not a model-quality result.

The Python core separates document structure, model inference, detail checks, orchestration and detectors. CLI and UI use the same implementation; the React frontend lives in `web/`. The Chinese and English repositories share code and tests; only the landing README and the default in `src/paper_rewrite/edition.json` differ.

## License

Project code: Apache-2.0. Synthetic fixtures: CC0-1.0. Model weights, runtime and dependencies retain their own licenses. This does not grant rights to private manuscripts, upstream training materials or submitted academic work.
