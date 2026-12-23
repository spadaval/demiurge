---
name: Demiurge
description: Night Edition. The manuscript is the page and the world is its apparatus.
colors:
  ground: "#11191f"
  rail: "#0d141a"
  raised: "#1b2730"
  ink: "#f0f1eb"
  ink-2: "#c0cdd0"
  ink-3: "#95a9b2"
  rule: "#29363e"
  rule-strong: "#465861"
  accent: "#92d9c7"
  wash: "#1d3637"
  brass: "#edc68d"
  ai: "#e34b2f"
  time: "#8da2f0"
  time-band: "rgb(141 162 240 / 0.28)"
  subtext: "#e8b923"
  say-0: "#7cc4b5"
  say-1: "#e7a59b"
  say-2: "#c4a8e0"
  say-3: "#b4c98c"
  say-4: "#d9a67e"
typography:
  display:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "32px"
    fontWeight: 400
    lineHeight: 1.25
  headline:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "30px"
    fontWeight: 400
    lineHeight: 1.25
  title:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.25
  body:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.62
  stamp:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "14px"
    fontWeight: 400
    letterSpacing: "0.06em"
  apparatus:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  gloss:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    letterSpacing: "0.1em"
  key:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1
  sheet-title:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 500
    lineHeight: 1.25
  talk:
    fontFamily: "Source Sans 3, Source Sans Pro, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  excerpt:
    fontFamily: "Old Standard TT, Iowan Old Style, Georgia, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  code:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "5px"
  small: "4px"
spacing:
  rail-width: "280px" # the sidebar
  header-height: "52px" # a pane's tab strip
  pane-min-width: "420px" # Split right refuses a split that would go narrower
  pane-gloss-min: "960px" # a document pane at least this wide keeps the gloss column
  pane-full-min: "1140px" # a document pane at least this wide uses the full column widths
  margin-width: "96px"
  prose-width: "620px"
  gutter-width: "40px"
  gloss-width: "340px"
  rail-inset: "20px"
  paragraph: "20px"
  note-gap: "14px"
  ledger-row: "32px" # minimum row height; rows with secondary lines grow
  turn-gap: "18px"
components:
  button:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    typography: "{typography.apparatus}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ground}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "#f3eee2"
    textColor: "{colors.ground}"
  layers-button:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "5px 10px"
    typography: "{typography.apparatus}"
  layers-popover:
    backgroundColor: "{colors.rail}"
    rounded: "{rounded.control}"
    padding: "6px 0"
  layer-toggle:
    textColor: "{colors.ink-3}"
    padding: "6px 10px"
  layer-toggle-on:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
  inline-action:
    textColor: "{colors.ink-2}"
    typography: "{typography.apparatus}"
  # The Segmented Switch. The key keeps its old name because .impeccable/design.json refers to it.
  view-switch-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    padding: "6px 8px"
  title-field:
    textColor: "{colors.ink}"
    typography: "{typography.display}"
  ai-segment-plate:
    textColor: "{colors.ink}"
    padding: "12px 16px"
  ai-segment-caption:
    textColor: "{colors.ai}"
    typography: "{typography.label}"
  gloss-note:
    textColor: "{colors.ink-2}"
    typography: "{typography.gloss}"
  scene-row:
    textColor: "{colors.ink-2}"
    height: "32px"
    padding: "0 92px 0 20px"
  notice-error:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    padding: "8px 32px"
  sheet-title:
    textColor: "{colors.ink}"
    typography: "{typography.sheet-title}"
  ledger-row:
    textColor: "{colors.ink-2}"
    typography: "{typography.apparatus}"
    padding: "7px 0"
  reference:
    textColor: "{colors.ink}"
  talk-turn-head:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
  talk-turn-body:
    textColor: "{colors.ink}"
    typography: "{typography.talk}"
  talk-excerpt:
    textColor: "{colors.ink-2}"
    typography: "{typography.excerpt}"
  slip-part:
    textColor: "{colors.ink-2}"
    typography: "{typography.gloss}"
    padding: "7px 0"
  tool-call-name:
    textColor: "{colors.ink}"
    typography: "{typography.code}"
---

# Design System: Demiurge

## Overview

**Creative North Star: "The Night Edition"**

A late-printed edition of the writer's own manuscript, read by lamplight. The page is a blue-black ground with bone ink in three steps and hairline rules; the prose sits in a single serif column at book measure, and everything the world knows about it (who speaks, when it is, what is implied, which names are canon) is set around it as apparatus: margin cues to the left, a lettered gloss to the right, marks painted behind the words. The prose is the stage; the apparatus is quiet, small, sans-serif, and attached to the words it is about.

Density is that of an annotated edition, not a dashboard. The workspace is laid out like an IDE for fiction: a sidebar that shows the Story, the story trees and the World together, and one or more panes side by side, each with its own tab strip, so a scene can sit beside a character's article, another scene or its own Talk page. Chrome is the sidebar, the pane tab strips and hairlines; there are no panels, no cards around notes, and no chat surface. Conversation with the model happens only on Talk pages, the backstage of one thing (the world, a scene, a passage or a record), opened like any other sheet: there is no global chat, docked chat or chat launcher anywhere (see [Talk](#talk-pages)). The story bible is read the same way, as ledgers set in hairlines on a sheet of their own (see [World Inspector](#world-inspector)), not as dashboard panels. AI work is always visible and signed but never loud: the one saturated warm colour in the system belongs to AI-made text and nothing else.

Layers are paint, not layout. Every mark is in the DOM all the time; turning a layer on changes only colour, background size and opacity, so the prose never moves (measured 0 px of movement, click to paint within 34 ms in the shipped build). The same holds for everything that appears over the prose: the inline Generate next and Prompt actions, the Layers popover and an opened slip never move a line. A pane's width alone decides its columns. Motion follows the same grammar: marks fade, underlines draw left to right, nothing slides or bounces.

**Key Characteristics:**
- Blue-black ground, bone ink in three steps, 1px hairline rules for all structure.
- A stacked Manuscript, Story trees and World sidebar, and split panes of tabs; any sheet opens in any pane.
- Old Standard TT for the writer's words and the page's stamps; Source Sans 3 for every piece of apparatus.
- Vermilion reserved for the double-ruled AI segment plate.
- Each layer hue does one job: speaker tints, time blue, subtext gold.
- Gloss notes are lettered keys on gutter ticks, never cards.
- The bible, talk pages and agent traces are apparatus too: sans, hairlines, no fills, no cards.
- Every conversation is scoped to one thing and shows its scope; there is no global chat. Talk is each page's backstage.
- Persistent chrome says nothing when there is nothing to say: no zero counts, no "nothing here" lines.
- Paint-only layers: colour, background size and opacity; never box geometry.
- Fade 140 ms, draw 150 ms, one expo-out ease; reduced motion zeroes both.

## Colors

The cool ground separates the page from the darker sidebar. Sea green marks selection and action. Brass picks out the emblem and night sky.

### Primary
- **Bone Ink** (`ink`): the writer's prose, document titles, the active scene and tab, the primary button's fill and the selected segment of a segmented switch. The brightest neutral and the only one used as a fill for action.

### Secondary
- **Night-Edition Vermilion** (`ai`): AI-made text only. It draws the double ruling of the AI segment plate and colours its caption. Nowhere else.

### Tertiary
- **Almanac Blue** (`time`): story time. The chronology spark in the sidebar and on the Scene order sheet, scene years, story-time values in the World inspector and the agent slip (dates, spans, durations), the "inferred" mark on the story-time stamp, the time key letters and time note heads, and the Time toggle's underline. Its translucent form (`time-band`) is the lower-half highlight behind time expressions.
- **Subtext Gold** (`subtext`): implication and reveal. The dotted underline beneath implied passages, subtext keys and note heads, and the Subtext toggle's underline.
- **Speaker Tints** (`say-0` Sea Glass, `say-1` Rose Clay, `say-2` Lilac Ash, `say-3` Lichen, `say-4` Tawny): one per speaker, assigned per scene in order of first speech, only to speakers present. A tint always travels with its speaker's name: the caps cue in the margin, the swatch in the Layers popover's speaker list, and the spoken words when Speakers is on. `say-4` is also the fallback for a fifth and later speaker.

### Neutral
- **Lamp-Black Ground** (`ground`): the page and each pane's tab strip.
- **Rail Black** (`rail`): the sidebar, one step darker than the page so the page reads as lit, and the Layers popover and slip fields.
- **Raised Slate** (`raised`) separates controls and form groups from the ground.
- **Second Ink** (`ink-2`): apparatus text, inactive sidebar rows, gloss bodies, the stamp, quotations.
- **Third Ink** (`ink-3`): labels, scene numbers, dimmed controls, placeholders, the World hairline and the writer's own notes, ledger metadata (counts, status, authority), rejected candidates and the underline of a reference. Still legible on the ground (about 6:1).
- **Hairline** (`rule`): every structural border: sidebar edge, tab strip base, tab separators, the divider between panes, control outlines, gloss divider.
- **Strong Hairline** (`rule-strong`): hover border on controls, a pane divider while hovered or dragged, the Layers popover's border, the gutter ticks, blockquote rule, scrollbar thumb.

### Named Rules
**The Vermilion Signature Rule.** Vermilion marks AI-made text and only AI-made text: the plate's two rules and its caption. If a surface is not an AI segment, it carries no vermilion, not even as an accent or an error. A model's turn on a talk page, a tool call, a tool result and a bible record the agent wrote are not AI segments: they are signed by their author line ("Model · profile", "inferred", "suggested"), never by vermilion. AI-made prose meant for the manuscript is an AI segment wherever it is shown, a talk page included, and is always set in the plate.

**The One Job Rule.** The workspace accent marks navigation and primary actions. Layer colours retain their meanings in the manuscript. Amber notices always include an icon or a written explanation.

**The Paired Tint Rule.** A speaker tint never appears alone: it is always paired with the speaker's name, in the margin cue or the Layers popover's swatch row, so colour is never the only carrier of who is speaking.

## Typography

**Display Font:** Old Standard TT (with Iowan Old Style, Georgia, serif), self-hosted at 400, 400 italic and 700.
**Body Font:** Old Standard TT for prose; Source Sans 3 (with Source Sans Pro, system-ui) for apparatus, self-hosted at 400, 400 italic, 500 and 600.

**Character:** A nineteenth-century book face for the writer's words against a clear humanist sans for the edition's apparatus. The serif belongs to the text; the sans belongs to everything said about the text.

### Hierarchy
- **Display** (Old Standard 400, 32px, 1.25; 27px at 860px and below): the document title field at the head of the sheet.
- **Headline** (Old Standard 400, 30 / 25 / 21px for h1 / h2 / h3, 1.25, 1.4em above, 0.5em below): headings inside the prose. Headings stay at regular weight; size alone ranks them.
- **Body** (Old Standard 400, 19px, 1.62, 620px measure; 18px at 860px and below): manuscript prose. Paragraphs are separated by 20px of space, not indents.
- **Stamp** (Old Standard 400, 14px, 0.06em, uppercase): the story-time stamp in a document's head row ("FROST 12, 1203 · NIGHT"). The wordmark is the one 700 serif setting (16px).
- **Apparatus** (Source Sans 3 400–500, 13–14px): sidebar rows, tabs, controls, notices, Settings fields.
- **Gloss** (Source Sans 3 400, 13.5px, 1.45): note bodies; emphasised phrases lift to `ink`, not to bold.
- **Label** (Source Sans 3 600, 12px, 0.1–0.12em, uppercase): sidebar section headings, margin cues, gloss note heads, the AI caption. Labels name the thing beside them; they are always functional.
- **Key** (Source Sans 3 600, 11px, 1): the lowered letter after a noted phrase, set out of flow.
- **Sheet title** (Source Sans 3 500, 21px, 1.25): the title of a sheet that is not a document: an inspector view, a bible record, a topic, Settings. A record's name and a topic's title are apparatus, like a speaker's name in a margin cue, even when the writer typed them.
- **Talk** (Source Sans 3 400, 15px, 1.55, on the 620px measure): the bodies of talk-page turns, human and model alike. Emphasis is italic, strong is 600; headings inside a turn are no larger than a Label.
- **Excerpt** (Old Standard 400 italic, 15px, 1.5, `ink-2`, a 1px `rule-strong` rule at its left, 12px inset): manuscript prose quoted in apparatus: a passage topic's anchor, a quotation in a turn or a bible record.
- **Code** (system monospace 400, 12.5px, 1.5): tool names, tool arguments and results, and request parameters. It wraps (`white-space: pre-wrap`, `overflow-wrap: anywhere`) rather than scrolling sideways.
- **Numerals** use tabular figures wherever they align (scene positions, years, scene number, ledger counts, story-time values, tool-call durations).

### Named Rules
**The Two Voices Rule.** Old Standard TT carries prose, the wordmark and display headings. Source Sans 3 carries navigation, form controls, reports and annotations.

**The Fixed Weight Rule.** Weight, size and style never depend on a layer. World entities are always 700 and notes always italic apparatus whether or not their layer is on, because changing them would reflow the line.

## Layout

An IDE for fiction, set as an edition. The workspace is the 280px sidebar beside the main area, and the main area holds one or more panes side by side. Each pane is a tab group: a 56px tab strip, a notice row and its scrolling page. Inside a pane, a document sheet keeps the four-column grid: the left margin (96px) for cues and the scene number, the prose column (up to 620px), a gutter (40px) for ticks, and the gloss column (340px). The sheet pads 52px above and 160px below so the last line can be written mid-screen. Sidebar content insets 20px; the current scene carries a 3px ink bar at the sidebar's left edge.

Margin cues and the scene number hang right-aligned in the left margin, 22px clear of the prose. Gloss notes are positioned absolutely beside the line they annotate, stacked with a 14px gap when they collide.

### Panes
Any sheet opens in any pane: a scene, a World article, a Story lens or record, a Talk page. Two scenes side by side, Timeline beside Scene order, or a scene beside its Talk page are all the same mechanism; nothing is a special-cased drawer.
- **Tab strip.** Each pane has a 52px header. The split icon at the right opens the active tab again in a new pane. Closing the last tab of a split removes that pane.
- **Preview tabs.** Each pane has one italic preview. Opening another page replaces that preview in place. Selecting a tab, scrolling and following links leave previews temporary. Double-click a preview’s title or press Enter on the active tab to keep it open in regular type. Working in the prose, using a field or page control, moving the tab or splitting it also keeps it open. Saved panes remember which tabs are previews.
- **Active pane.** The pane the writer most recently used receives links opened from the sidebar. Its active tab has an accent line.
- **First article controls.** Reserve the same responsive four-button row and save-status line before the first keystroke. Outline & versions, Write & revise, Links & citations and Bookkeeping use the ordinary apparatus type, neutral hairline and keyboard focus treatment. They enable when the document session opens. Before then, disabled controls omit panel references; once enabled, each control names its real panel. Keep the existing wrapping and narrow two-column layout, so saving does not insert a row above the caret. Errors appear beneath the writing. A read-only article and a prose mirror have no writable tool row. Merely opening an article creates no document.
- **Pending writing tools.** Keep the selected tool, Write & revise payload and Bookkeeping review in the world/version/document service, independently of the toolbar mount. Each collapsed tool button shows “Pending” while its work needs attention. Passive selection alone is not pending work. Hidden tools do not capture selection, and discard suppresses the current quote until the writer selects again. Keep the four-button row and its first-article spacing. World home's Unfinished writing lists the current owner title and tool, with a direct return action and explicit discard. Articles return through their World Article sheet. A running entry returns to the same Stop control and streaming text; reopening never sends. Idle work holds data rather than another live editor. Separate tool payloads have independent pending and operation guards, so discarding one cannot clear another.
- **Stale writing previews.** Keep the exact canonical source, including a beat's anchored text when its excerpt is empty, alongside the saved request. Recheck text and block order, beat assignments, active alternative and ownership before either use action. A refusal leaves Copy and Discard available. A reserved segment ID and consumed action prevent repeated Insert or Keep activations from creating another effect after failure or retry. Directions and previews last until explicit discard or browser reload, with shared departure and unload guards. 
- **Word comparisons.** Story proposal text fields, Bookkeeping summaries and Write & revise use the same complete Before and After presentation. Stack both sides at every pane width, with neutral hairlines, wrapping long words and `break-spaces` to retain whitespace. Mark removals with semantic deletion and a strike-through, and additions with semantic insertion and a double underline. Keep the legend in text and offer a native Read additions and removals disclosure with explicit Removed and Added labels for readers that do not announce those semantics. Show whitespace is a labelled checkbox; spaces become dots and other whitespace gets a named code point or line-ending marker. Native disclosures, focus outlines and 44px narrow-screen targets follow the existing apparatus. Never truncate either version. Above 40,000 combined UTF-16 units, 2,000 word segments per side or 250,000 alignment cells, label the complete versions as a replacement instead of attempting detailed alignment. Use the same full versions with a browser-specific explanation when word segmentation is unavailable. Identical text and pure additions/removals need no alignment. Show a change between an absent field and an empty string as “Not set” and “Empty text”. Named relationships, IDs, nontext values and indivisible proposal decisions keep their existing presentation.
- **Writing action previews.** Compare the request's captured canonical passage with the result of the existing generated-text parser. An anchored beat reads its captured anchors and source tree even when the outgoing excerpt is empty. Never read today's prose as the old side. Keep as alternative has its own comparison; for inline targets parsed paragraphs join with one space, while block and beat targets retain separate paragraphs. Insert is labelled as added material and always retains parsed paragraphs, including after an inline Keep. Explain line trimming, tabs, controls, emphasis and links; show formatted versions in a native disclosure. Keep the complete unparsed draft in another disclosure and pass the same retained string to Copy. Generation's existing outer trim remains unchanged. Leave Request, action names, stale-source guards, retries and mutation paths alone. Pending streaming retains the ordinary AI output treatment; completed proposed prose keeps the vermilion rule and prose type inside its comparison.
- **Writing selection.** Display the retained excerpt that will actually be sent. Capture its canonical text, range, anchors and alternative at selection time; refuse changes before sending and again after delayed assembly. A stale quote stays visibly refused until Clear excerpt and reselection, with direction preserved. Disable stale preview use while keeping Copy and Discard. A selected beat omits any hidden excerpt, and an unanchored beat offers Insert or Copy rather than Keep as alternative. Keep a removed selected beat visibly unavailable, with an explicit choice of another beat or Free direction that preserves other work. During annotation loading, keep Send disabled and retain the selected source without stamping empty apparatus; an edit before loading completes requires reselection. Distinguish a refusal before mutation from a failed save that can retry the same attempt. Only our synchronous Keep mutation can advance its expected apparatus; a competing alternative cannot authorize a later attempt.
- **Removed writing work.** Refuse affected removal when requested during a request or write, before a serialized read can wait for that operation to finish. Check the current graph again before removing; unrelated documents remain removable. Idle work permits removal when the existing guards allow it, and failed removal preserves the previous state. After a successful removal, withhold the work's text and actions: World home shows restore guidance and Discard only. Restoration leaves the old target invalid, offering copy or discard and a fresh request. Invalidation belongs to the captured target, so an empty slot stays usable and per-draft discard releases its stale selection without a second discard. Missing sources keep a discardable recovery entry. See [document work](docs/rebuild/document-work.md) for lifetime and verification limits.
- **Shared article prose.** An Article sheet and its document tab share one live editor in the focused pane, with a prose mirror in the other. This applies while the first saved link is still refreshing. Both title fields share the article's title draft and rename the article, and its document stays out of Drafts throughout that refresh.
- **Dividers.** Panes are separated by a 1px `rule` line with a 6px invisible hit area; it strengthens to `rule-strong` while hovered or dragged, and dragging it resizes the panes on either side. While there are two or more panes, none gets narrower than 420px (`pane-min-width`); "Split right" is disabled when a split would make one narrower, and dragging stops there. A single pane has no minimum and takes whatever the window gives it, down to a phone's width.
- **Moving tabs.** Use drag and drop or focus a tab and press Alt with Left or Right. Add Shift to move to an adjacent pane.
- **Persistence.** Panes, their tabs and their widths are per-world UI state, kept like the open tabs today (`app/src/workspace/tabs.ts`).
- **When the saved panes don't fit.** If the main area cannot hold every saved pane at 420px plus its dividers (after a window resize, the sidebar opening, or a reload on a smaller screen), the panes merge for now into one tab group, in the ≤860px order below: left pane's tabs first, the focused pane's active tab still active. The saved arrangement is kept, not rewritten, and comes back as soon as the main area can hold every saved pane again. The writer's own changes while merged (opening or closing tabs) apply to the merged group and are folded back into the pane each tab came from; a newly opened tab returns to the focused pane.

**Columns by pane width.** A document pane's own width decides its columns, through a container query on the pane, never the viewport and never what is open in it:
- **At least 1140px** (`pane-full-min`): the full grid above, with a 340px gloss column.
- **960–1139px** (`pane-gloss-min`): the margin narrows to 80px, the gutter to 32px and the gloss column to 220–300px.
- **Below 960px:** one column, as a phone shows it. Margin cues move into the gap above their paragraph (paragraph spacing grows to 26px to hold them), the scene number hides, the save status follows the title, and gloss notes and an opened Request slip follow the prose as a keyed list under a hairline, showing only the layers that are on.

The gloss column is reserved whenever the pane is wide enough for it, empty or not. Turning a layer on, a slip opening or the inline actions appearing never brings the column in or takes it away, so the prose never moves. Only resizing a pane, by dragging a divider, splitting, closing a pane or resizing the window, may change the columns. (The shaping brief's "reclaim the gloss column when nothing is in it" is dropped for this reason: it would reflow the prose on every layer toggle.)

**Responsive behaviour** of the frame:
- **≤1180px:** the sidebar leaves the grid and becomes an overlay drawer (up to 86vw), opened from a 32px toggle at the left of the first pane's tab strip; it fades in, it does not slide. Panes still split; at this width two panes are each below 960px and use the one-column sheet.
- **≤860px:** one pane, always, whatever fits. Every tab group merges into a single strip, left pane's tabs first, and the focused pane's active tab stays active. "Split right" hides. The head wraps, as it does in any pane narrower than 960px: the tabs and the head row's controls share the first row while they fit, the controls wrapping below the tabs, still at the right, when they don't, and the story-time stamp takes the row under them. The split layout is remembered and comes back when the window widens again.

On any width the whole sidebar collapses with `⌘B` or the toggle at its head, and the panes take its width.

### Sheets
A pane shows one sheet at a time. The four-column measure applies to prose. Planning and Overview use their own responsive widths.
- **Document sheet:** a scene, or a World article. One tab per document in a pane; the same document may be open in two panes, and both edit the one document.
- **Planning and continuity sheets** each have a dedicated tab, as does each record.
- **Talk sheet:** one topic, or a subject's Talk page listing its topics ([Talk](#talk-pages)), one tab each, crumb `Talk ›`. Discussions is a ledger sheet. Earlier Talk, Topics and Inbox tab identities still open it.
- **Home sheet:** the world's front page while nothing else is open ([Home](#home)).

**Document head row.** On a document sheet, the right of the pane's tab strip carries the sheet's own controls, in this order: the story-time stamp (scenes only), "Talk" or "Talk (N)" ([Talk](#talk-pages)), and "Layers" ([Layers](#layers)), then the pane's "Split right". On a sheet that is not a document there is no stamp and no Layers. A topic sheet's composer carries Context and Send. No sheet carries "Generate next" or a "Context" control in its head: Generate next and Prompt live at the caret ([Inline Generate](#inline-generate-and-prompt)).

**Following references.** Clicking a reference opens or selects its tab. Back returns to the previous record. Ctrl-click or ⌘-click a reference to open it beside the current page when space allows.

### Named Rules
**The Split Pane Rule** (retires the One Page Rule). The main area holds one or more panes of tabs, and any sheet opens in any pane. Nothing docks beside the manuscript except as a pane: there is no fixed inspector, no chat panel, no Talk drawer and no overlay over prose (the Layers popover and the narrow-screen sidebar drawer are the two overlays, and neither holds content). The slip stays a gloss-column note attached to what it explains, not a pane. Workspace tasks such as Find, Versions and [Settings](#settings) use temporary modal dialogs. Below 860px there is one pane.

**The Stable Measure Rule.** A pane's columns depend only on the pane's width. Nothing that happens inside a pane (a layer, a slip, a popover, the inline actions, a note arriving) changes the width or position of its prose column.

**The Paint-Only Rule.** A layer may change colour, background size and opacity. It may never change a box: no width, padding, margin, border, font weight, display or position. The inline Generate next and Prompt actions and the Layers popover are out of flow (`position: absolute`) and take no space from the prose. Any new layer rule or overlay is tested by showing it and measuring zero prose movement, in a wide pane and in a pane below 960px.

**The Zero-Noise Rule.** Only show nonzero counts in persistent navigation. Explain a new workflow on the page where the writer can start it.

**Split panes** preserve the prose measure, layer marks and scoped discussions wherever space allows.

## Elevation & Depth

Flat by construction. Depth comes from tonal steps (sidebar one step below the page, warm amber for the few filled blocks) and 1px hairlines, never from shadows. The single shadow in the system belongs to the sidebar when it overlays the page on narrow screens, where it must separate a floating drawer from live prose. Panes sit side by side on one plane, divided by a hairline; the Layers popover is set off by the `rail` fill and a `rule-strong` border, not a shadow.

### Shadow Vocabulary
- **Drawer** (`box-shadow: 12px 0 32px rgb(0 0 0 / 0.45)`): the open sidebar drawer at 1180px and below. Nothing else casts a shadow.

### Named Rules
**The Hairline Rule.** Structure is drawn, not lifted: borders are 1px in `rule`, strengthening to `rule-strong` on hover. The pressed-toggle underline is an inset 2px line, not elevation.

## Shapes

Square paper, softened controls. The page, plate, notices and blocks have square corners; interactive controls (buttons, the segmented switch, the Layers button and popover, the sidebar toggle) round to a gentle 5px, and the small tab-close square to 4px. Speaker swatches are the only circles (8px), with the Layers button's 6px layer dots and the sidebar's attention badge. The AI plate's form is its own: a 1px border plus a 1px outline offset 3px, a double rule like a printer's frame.

## Components

### Buttons
Plain and printed.
- **Shape:** gentle corners (5px), 1px `rule` border, no fill, 13.5px Source Sans 500, 7px 14px.
- **Primary actions** use a sea-green fill and dark text. Reserve that emphasis for the main action on a surface.
- **Hover / Focus:** secondary buttons strengthen their border to `rule-strong`; primary brightens to a paler bone (#f3eee2). Focus everywhere is a 1px `ink-2` outline offset 2px (inset 3px on segmented controls).
- **Navigation actions** combine icons with visible labels. Icon-only controls have accessible names.

### Layers
One labeled control in a document's head row that opens the layer legend as a popover. It replaces the five-toggle strip in the masthead.
- **Button:** 13px Source Sans 500 in `ink-2`, 5px corners, 1px `rule` border, with a `▾` after the label. With no layer on it reads "Layers". With layers on it reads "Layers · N", followed by one 6px dot per layer that is on, in that layer's hue (Time in `time`, Subtext in `subtext`), or in `ink-2` for Speakers and `ink-3` for World and Notes, in the popover's order. Speakers takes a neutral because a speaker tint means one speaker and must travel with a name (the Paired Tint Rule); the named swatches are in the popover's speaker list. `aria-haspopup` and `aria-expanded` say what it is; `L` opens it when focus is in the pane and not in the prose.
- **Popover:** hung from the button's lower right, out of flow (`position: absolute`), 220px wide, `rail` fill, 1px `rule-strong` border, 5px corners, no shadow. It may lie over the gloss column; it never moves the prose. It fades in (140 ms).
- **Rows:** one toggle per layer, in order Speakers, Time, Subtext, World, Notes, as 32px rows set in the layer toggle's form: 13px Source Sans 500 in `ink-3`; on, a slightly warm amber fill ({colors.raised}), `ink` text and an inset 2px underline in the layer's own hue (`ink-2` for Speakers, for the same reason). Each row is a `button` with `aria-pressed`. A layer this sheet has no data for (Subtext on a scene with no subtext, World on a scene that names no record) shows its row in `ink-3` with a 12.5px "none in this scene" at the right, and can still be pressed; nothing changes on the page.
- **Speakers:** under the Speakers row, the speakers in this scene, one 28px row each: the 8px swatch in their tint, then their name in `ink-2` (the Paired Tint Rule). This list moves here from the old rail.
- **Foot:** under a `rule` line, "Turn all off" as an `ink-2` text action, shown only when a layer is on.
- **Keyboard:** arrow keys move between rows, Enter or Space toggles, Escape or a click outside closes it and returns focus to the button. Toggling never closes it.
- **Defaults:** Speakers on, the rest off, and a layer with no data in the scene is never turned on by default. The pressed state is per world, as now.
- **Scope:** layers paint document sheets only. A sheet that is not a document has no Layers control.

### Segmented Switch
A choice of two or three, as a strip: 5px-rounded, 1px `rule` outline and dividers, 13px Source Sans 500 in `ink-2`; the selected segment inverts to bone fill with ground text. It serves the agent slip's scope choice and Settings. It no longer switches the sidebar's views; the 3-way Manuscript / World / Topics switch is retired ([Sidebar](#sidebar)).

### References
A reference is a link to a record, scene, entry or topic, set in the surrounding text's size: `ink` text with a 1px `ink-3` underline offset 3px, the underline lifting to `ink` on hover. A scene reference reads as its tabular position and title ("4 The Ferry"); where it carries a year, the year is in `time`. A reference to something that no longer exists stays as plain `ink-3` text with "(removed)". One form serves the inspector, talk pages and the agent slip.

### Sidebar

The 280px sidebar has a pinned brand, a single scrolling project tree and a fixed footer. At 1180px and below, a drawer opens over the page. Its backdrop and Escape close it. The sidebar toggle and ⌘B work at any width.

**Manuscript, Story trees and World** are the only primary headings, in that order. The World title opens home at `/overview` in the preview slot, preserving kept tabs and the saved key. Its separate, labelled disclosure button folds World without navigating. Its current marker follows the focused pane, including an empty pane and restored splits. Story planning nests under Manuscript; Wiki, World Scratchpad and Continuity nest under World. Existing per-world section keys keep all four fold preferences. There are no standalone Overview or Scratchpad rows. Following a drawer link closes the drawer and focuses the page, including a link to the current address. Folding and cancelling keep the drawer open.

- **Manuscript** holds empty and populated books and chapters, every scene in reading order, and loose drafts. Fold keys name durable container IDs. Ambiguous old title-based folds are dropped while section folds and the existing per-world storage key stay intact. Book and chapter titles open their own sheets. Adjacent labelled disclosure buttons fold without navigating; Edit remains separate. Blank titles read as Untitled book or Untitled chapter. A planned scene uses an empty-page icon and opens its scene record; viewing it creates nothing. Start writing commits its one document and link together, then opens the prose in the same pane. Failed saves remain retryable. No prose editor is offered until that initial commit succeeds.
- **Plan** follows the manuscript beside New scene. It opens a compact sidebar form for a book, chapter or planned scene. Each row has an Edit button for its title, parent and placement. Native labelled fields and selects support keyboard use, Save plan submits, and Escape or Cancel dismisses. The title receives focus on open; focus returns to the invoking control on close. The manuscript section stays open while a form is shown, and world departure waits for Save or Cancel. The form fits the sidebar drawer through phone widths up to 860px. Read-only tabs show no editing actions. A form commits the name and move atomically and explains refused splits in place.
- **Scene numbers** come from the full manuscript, including planned scenes and empty chapters. Each book starts afresh; scenes in a chaptered group use chapter.scene. A direct scene run in that group occupies a chapter number without inventing a heading. Empty chapters count, and blank chapter titles still identify a chapter. The sidebar, prose tabs, margin, scene sheets, article backlinks and Reader-Order use the same number. Reader-question references include the scene title to distinguish numbers repeated across books. Book and chapter menus follow outline order, including after a move. If conflicting assignments would change the telling order, show a notice and the ungrouped sequence until they agree. Scene placement choices additionally show their current telling-order position to distinguish repeated scene titles. Empty sibling placement cannot reorder populated scenes; see the [container contract](docs/rebuild/manuscript-containers.md). The chronology stays aligned to 32px rows on desktop and 44px rows through 860px or with any coarse pointer, with no point for an unplaced scene. Drag within a chapter or use Alt with Up or Down on the focused scene row.
- **Story trees** lists the world's trees with the same 32px rows, title link and Edit pencil as the manuscript. The pencil opens the compact form: Title, Save title, Cancel and Remove tree. An untitled tree goes by the first thing it was asked for. New story tree sits below the list, makes one and opens it with its field focused. Removed trees wait in a fold at the foot, shown only when there are some; removing one opens the fold and focuses its Restore.
- **World Wiki** puts New article and New folder above the tree. New article opens a kept untitled sheet with its title selected. Choose article kind keeps every kind and explicit root placement within reach without requiring a setup form. A folder title opens its collection sheet; its separate chevron folds children. Choose More on any folder to create inside it. New folder creates a saved child and opens its title on the page, replacing the sidebar folder form. The nearest folder default suggests the type, falling back to the starter folder kind, and the destination stays fixed. Defaults are optional and do not change existing articles. Enter saves the article title; leaving keeps the untitled record. Escape or Cancel closes optional kind choices and restores their trigger, including inside the open drawer. Indentation, a fine rule and a count of direct children show the hierarchy. More replaces the count on hover or focus and stays visible on touch. It offers Rename, Move and Delete in words. Drag a name to a highlighted folder or to the wiki root above the tree. Move offers the same destinations by path for keyboard and touch.
- **Story planning**, inside Manuscript, holds Scene order, Timeline, and Cast & motivations.
- **Continuity**, inside World, holds Open questions and Contradictions.

Discussions is the single conversation entry in the footer. Its nonzero count names open discussions raised by a model. Continuity counts retained contradictions separately. A labelled workspace control group below a divider holds Versions with the current version name, Settings and Trash. Trash stays visible even when empty. Icons accompany labels. A sea-green background and brighter text mark the selected page. Creation and mutation controls are absent in a read-only world.

**Versions** opens one workspace modal, independent of panes and sidebar visibility. Its trigger names the open version, and readers see that name without a button. Every branch of the world is called a version; loose prose remains Drafts and unsent messages remain discussion drafts.

- **On the left, the versions**, Main first, a check on the one that is open and an archive icon on one put away. Below 740px they are a row that scrolls. Choosing one only shows it. **New version** starts from the open version as it is now.
- **On the right, the chosen version**: its name, an old proposal's note as a quotation, and what can be done with it. Switch is the only filled button. Then its **named moments**, then its **changes**.
- **Changes** have a heading for each day and a label for each run of one maker's changes. A row says what was done in bold, to what, and when at the right edge. Typing with pauses under half an hour is one row. **Only the agent's** is a toggle with a check, and covers generated text. Forty changes show at a time.
- **A row opens in place**, with See the world then, and the same line, Undo and before-and-after as an agent's turn in a topic. On a version that isn't open there is no Undo.
- **A moment takes the place of the list**, with one button back to the same row. Everything in the world then is listed by kind, scenes first and in telling order, and each opens to its text. Compare with current uses the same list for what differs.
- **What asks first** is what changes the whole world: switching, restoring and using a version as Main. The question stands under the version's name, on the accent ground, and takes focus. It says what will happen to later work. A restore and Use as Main are ordinary changes afterwards, with Undo on their row.
- **Said once**: a world from before the history began names the versions it no longer keeps, with **Got it**.

Opening Versions saves what is open and pins where the history stands. A switch is refused if anything else was written since. It checks the same live guards as world departure, before and after saving, then hands off to World home in the same world. Restoring and Use as Main check them too. The shared guard covers generation before streaming, saving Bible and discussion edits, pending scene creation, Trash removal and restore, edited next requests, and unfinished fields and drafts. The review service registers open controls and the full stage, accept or decline operation with `AppServices.reviewWork`; closing saved review controls releases their hold and must invalidate their callbacks. A saved proposal alone does not block leaving. One Escape closes an idle dialog, also when loading left focus on the body, and focus goes back to the trigger. The arrangement is in `versions.css`.

Escape closes an idle Versions dialog and returns focus to its trigger in the open drawer, even immediately after loading disabled the focused button and left focus on the body. Busy operations consume Escape without closing. An input method or a control that handles Escape keeps it. Closing the modal never closes the drawer. Through 860px and on coarse pointers, rail navigation, folds, manuscript edit buttons and Versions controls have 44px minimum targets. Manuscript rows and chronology points share that row height. Points stay circular and centred on their scenes, including past book and chapter headings. The chart and Edit each occupy a separate column. Beside a chart, a 44px row puts the number and flashback year above the title so all three stay legible.

### World Scratchpad

A quiet World Scratchpad row below the Wiki opens `/scratchpad` in the normal preview slot. The sheet has a fixed title, one Plate editor and the normal save status and failure text. Viewing it creates nothing. Its first text edit commits the reserved document and its owner together. Failed first writes keep the editor and warn before leaving. Try saving again retries the same writing. If a recovery copy fails on open, the saved text remains read-only with a single alert and a retry action. Try opening again retries a failed load. Later edits use normal autosave and recovery snapshots. Split panes share one editor and show a prose mirror elsewhere. At 860px and below the sheet uses one pane. The sidebar link and retry button have a minimum height of 44px.

The reserved ID never appears in Drafts or ordinary document tabs, even before its owner arrives. Old saved tabs and direct document links open the Scratchpad sheet. An incomplete owner/document pair or unrelated content at that ID shows a refusal and keeps the original data. The live writer pane offers Process selection and Process whole page as separate 44px buttons in the writing column. Mirrors and readers have no producer. Selection capture keeps the exact range through pointer or keyboard toolbar focus, including the first-save handoff. A missing or collapsed range asks for a fresh selection and never becomes the whole page. Editing or changing the selection after preview requires a new choice.

Process opens an inline preview and focuses its heading. It shows all chosen text, the configured Agent model and destination, and that additional context and earlier conversation are absent. A disclosure holds the complete first request, instructions, creation/linking tool schemas and model options. Send for review is the only sending action. Choosing a new scope cancels the previous preview, even if the new selection is empty. Cancel or Escape returns focus to the chosen scope button. Closing, unmounting or page departure invalidates an unsubmitted preview. Preview controls and the full model/save lifetime hold the shared departure and Versions guards.

A running attempt leaves writing editable and offers Stop Process. Stop cannot recall a sent request. Saved requests travel with the world. A completed attempt opens the shared saved review unless the writer has returned to writing or moved elsewhere. In that case the saved list updates without opening a panel over the draft. Closing the panel keeps it closed across tab and pane changes. A failed or stopped attempt has no acceptable subset; retry requires choosing text again and uses a fresh run. Any collecting or pending set makes either Process button open that saved review first, including after reload. Closing a saved review releases its controls without deciding. Acceptance and decline preserve the pad and later writing. Process adds no prose generation. Ordinary discussions use their separate controls below.

Discuss selection and Discuss whole page use the same exact capture and full-text preview as Process. Native 44px buttons open the Scratchpad discussion subject beside the pad, or in the same pane with Ctrl/⌘-click. Its composer receives focus. The head quotes the captured excerpt; the composer names the configured model and says that additional automatic context and earlier conversation are absent. Send and Ctrl/⌘+Enter submit the first question. Discard discussion draft removes the choice. A missing selection asks for fresh words and never becomes a whole-page choice. Readers and mirrors have no capture controls.

Replies show the original quote and a History accompanying sends disclosure containing the saved provider conversation, including model replies and tool results. The normal Context slip retains request edits and instructions. Editing the pad never refreshes the quoted excerpt. A different choice opens a separate discussion with empty history. An unfinished draft keeps its first choice across tabs and panes until sent or discarded. Saved Scratchpad discussions opens `/talk?about=scratchpad`; that route lists topics and links back to choose text but never creates a composer from the address. Only saved topics get individual links. Saved excerpts remain readable in old topic tabs and Versions; loading sends nothing. Ordinary discussion tools and inline renaming after send remain unchanged.

### Readable manuscript download

World home places Read outside Demiurge below the manuscript total, with a Download manuscript button for writers and readers. Continue or New scene remains the single primary action. The copy names Markdown, the included scene prose and excluded private work, and distinguishes the restorable JSON backup in Settings. Use the existing wrapping single-column manuscript section, 44px button target and half-rem action gap. Keep the button mounted and focusable while preparing, mark it aria-disabled and ignore repeated activation. Status explains Saving and checking manuscript for writers or Preparing saved manuscript for readers. Errors name only affected active scenes with positions in reading order, explain how to retry and deliver no partial file. A title refusal tells the writer to reopen the relevant page if closed, finish or retry its title save or discard the edit, then activate Download manuscript again. For sidebar title work, say to reopen Manuscript if hidden, choose Save plan or Cancel, and wait for pending saves or retry failures. Keep scene title drafts, explicit book/chapter title drafts and sidebar rename state in their owning stores across pane changes, tab closure and form unmount. Sidebar and page drafts resolve independently. Untouched and placement-only plans, new plans and omitted headings do not block the title check. Edits followed by cancellation during preparation still require a fresh attempt. Never submit an explicit title save or deliver automatically when a pending rename finishes. Check only contributing headings, including edits begun during the last async check; unrelated fields and omitted headings remain usable. Browser handoff feedback does not claim the file reached disk. Report omitted plans, empty sections and flattened parent assignments outside the file. Leaving the page cancels pending delivery; a new explicit activation starts a new attempt.

Headings follow durable group runs in telling order, even when names repeat. Books, independent chapters and unassigned scenes start at level 1. Chapters within books and scenes directly under a book or independent chapter use level 2; scenes within both use level 3. Body headings shift below the scene heading, capped at level 6. Return to shallower headings to end a group. Missing or conflicting parents flatten the scene without relocating prose. There is no world heading, synthetic divider or omission notice in the file. Preserve prose rules, marks and surviving links through the shared private-note projection. Interrupted generation needs ordinary writer recovery, a successful save and a fresh confirmed read. Preparation never opens or normalizes an editor. See [the download contract](docs/rebuild/manuscript-download.md).

### Find

A labelled Find control in every pane header stays visible with the sidebar closed. Command+K and Control+K open the same native workspace dialog before the editor receives the chord. Opening closes the phone drawer and focuses a 16px search field. Prior modals and IME composition retain their keys. Plate's unused floating-link chord is unbound; explicit link actions and automatic URLs remain.

Use ground, rail, ink and rule tokens, a bounded 660px dialog and a scrollable list of at most 50 result buttons. Each row shows title, type and position, matching field and a bounded text-only highlighted extract. Exact names and aliases precede partial names, then summaries, synopses and prose. Previous/Next reaches later pages. Up/down selects and keeps the active row visible, Enter opens, and Tab reaches native buttons and disclosures. A polite status announces the selected page. Command/Control+Enter works in the field and on a focused result. It, modified click and Open beside use the invoking pane and current fit rules, including merged layouts. A Find button names its own pane even without pointer or focus events. When a result opens in another pane, the source retains its current active tab, preview, pinned tabs and content. Opening focuses the destination pane and adds ordinary navigation history. Plain Enter and Space keep native result-button activation; composition and repeated activation cannot open a second result. At 860px and below and on coarse pointers, controls have 44px targets and wrap within the dialog. The dialog fits 320px without a content minimum width.

Scope and key guidance use a closed disclosure. Incomplete writing has a separate disclosure naming permitted active pages and distinguishing checks from missing or incomplete writing. Blank input, complete zero matches, incomplete zero matches, unavailable reads, unsaved text and failed saves never imply the same result. Refresh stays reachable after failure. Readers see Saved writing. Exclude Scratchpad, conversations, requests, removed writing, other worlds, inactive versions, private notes and private planning fields. Queries and excerpts never enter URLs or preferences.

Capture the browser's directional editor range at opening unless Slate has an unrendered edit; that edit's newer selection remains authoritative. Keep a transforming range reference while the dialog owns focus. Escape and Close restore both endpoints synchronously and leave the next keystroke usable. A control hidden by closing the drawer returns to its visible opener. Opening never pins the current preview. Activation uses the Find service's fresh ownership read and a dialog-local cancellation token. Escape, query changes, Refresh, disposal and world departure invalidate the token; a late read cannot navigate or take focus. See the [contract and integration selectors](docs/rebuild/find.md#dialog-and-keyboard).

### Manuscript word counts

World home places one quiet total below its header, labelled Current manuscript for a writer and Saved manuscript for a reader. Use tabular numerals, the existing rule colour and a wrapping single-column layout. Refresh has a 44px minimum target. Loading and a failed whole read show no number. An incomplete manuscript replaces the number with an explanation and affected active scene titles plus telling-order positions, without naming hidden owners. Approximate totals say Approximately. Unsaved edits and failed saves are explicit; Retry saves is a writer action, while Refresh reads only. Group Refresh and Retry saves with a wrapping half-rem gap and 44px targets. Keep Refresh mounted and focusable while busy; repeated activation does nothing. Retry saves stays mounted through its attempt, failures and pending external saves or confirmation reads. Once saves settle without failures, retire it, including after automatic retry or recovery from another pane. Unrelated unsaved edits do not keep it around. Focus moves to Refresh only if it remained on Retry saves. Label scene ordinals as positions in reading order; do not imply rail chapter.scene numbering. Missing, invalid and disputed prose offers a fresh read; only unfinished generation offers reopening and saving, with readers directed to the writer. Both panes share the same in-memory selection. While a closed saved editor awaits version validation, affected pages say Checking saved writing and withhold the number. When validation is the sole cause, this pending state offers no read-failure advice. If any other scene is incomplete too, retain the incomplete heading, explain the pending validation separately and keep each failure’s recovery advice. Finishing validation must not promise to repair other scenes. An unrelated scope keeps its complete count. No counts are added to the rail or document tools.

Scene records place a compact native count disclosure before At this point. Scene writing and mirrors place it below the title and At this point link, before the document tools. Book and chapter sheets place it below the title. The summary names Current scene/book/chapter for writers and Saved scene/book/chapter for readers, followed by the word count. A reserved second line shows Unsaved writing or Not saved without moving the toolbar on the first edit. Opening the disclosure explains the included scenes, zero-word plans, any affected active scenes and recovery, with Refresh and writer Retry saves as needed. It reads the shared workspace view without opening a document or scanning storage. Counts use each scene’s own durable membership, so a conflicting book assignment need not equal the sum of its chapter counts. Keep the existing placement warning, reading order and scene numbering. Summaries and actions have 44px targets, tabular numerals and wrapping text within narrow panes. A long page title never shares the count’s row. Count updates subscribe independently of the prose editor and preserve its selection. Pointer and keyboard inspection of a mirror count, including Refresh, keeps the mirror mounted and does not focus its pane or alter its history. Clicking mirror prose still transfers the one editor. Reset a scene record’s disclosure and Retry saves state when its durable scene ID changes. Ordinary typing after Home, End or a selection change must use the browser’s current range, preserving the next character and Undo; Before the first IME update, composition start also retains the browser’s current caret instead of restoring an older range. Composing input, Android’s input manager and browser replacement targets retain their normal handling.

The workspace selection combines the coherent saved ownership read with permitted live editors. It retains ordered scene membership and classified pages for Find and download. Stored interrupted generation cannot become countable merely because opening an editor normalized it: a successful save and fresh ready read are required. Text, source maps and editor selections never enter workspace preferences. See the [workspace writing contract](docs/rebuild/workspace-writing.md).

### Tabs

Each pane has a scrollable strip. Every record, planning view and document has its own tab with an icon, title and visible close button. The selected tab meets the page, with a sea-green top edge in the focused pane. Drag between tabs to reorder them, onto another strip to move between panes, or to the right edge to split. A drop changes the layout without closing the document. When panes are temporarily combined on a narrow screen, the saved order stays intact.

### Inline Generate and Prompt
Generating the next passage starts at the caret, not in the chrome.
- **Where:** two text actions, "Generate next" and "Prompt", set right-aligned in the paragraph gap below the active block (the block holding the caret), out of flow (`position: absolute`), in 12.5px Source Sans: "Generate next" in `ink` at 500 with its key hint "⌘↵" in `ink-3`, then a `·`, then "Prompt" in `ink-2`. Both underline on hover. Right alignment keeps them clear of the margin cues, which sit at the left in a one-column pane. They take no space: the paragraph gap is the same with or without them, and the Paint-Only test covers them.
- **When:** they fade in (140 ms) when the editor has focus and the caret has rested for 600 ms, and fade out while the writer types, while text is selected (when "Talk about selection" takes their place) and while a generation runs. A read-only tab never shows them.
- **Generate next** (or `⌘↵` / `Ctrl+Enter` anywhere in the prose) fires at once with the assembled request, placing the AI segment plate after the active block. If no model is configured, it opens [Settings](#settings) at Writing if there are saved providers or at Models for first setup, and says why in a Notice.
- **Prompt** opens the Request slip ([Agent Slip](#agent-slip)) beside the active block in the gloss column, on a leader like a note's, to read and edit the request before Send. In a pane below 960px the slip follows the prose with the gloss list, as now.
- **Touch:** on a touch device the actions show after the caret rests, without the key hint.

The masthead's "Generate next", its "Context · N cards" button and its layer strip are gone; the slip's own head says how much context it holds when the writer opens it.

### Margin Cue
Fountain-style speaker cue: 12px Source Sans 600, 0.1em, uppercase, right-aligned in the left margin in the speaker's tint. Always in the DOM; it fades in with the Speakers layer.

### Layer Marks
Painted behind the words as three background layers sized by width, so they draw left to right:
- **World:** a 1px `ink-3` hairline under known entities (always 700) and under words naming a story-bible record a World note is about (at the prose's own weight); suggested names get a 3px-dash `ink-2` hairline.
- **Time:** a `time-band` wash over the lower 42% of the line.
- **Subtext:** a 2px dotted gold rule (1.5px dots).
- **Notes:** the writer's `[[ notes ]]` gain a faint bone wash and lift from `ink-3` to `ink-2`.
- **Speakers:** spoken words take the speaker's tint.

### Gloss Note (signature)
A lettered key, not a card. The noted phrase ends in a raised 11px key letter in its layer's hue; beside it in the gloss column, a 26px `rule-strong` tick in the gutter leads to the note. The note is a head (letter · kind, 12px uppercase label in the layer hue) with its authority right-aligned in `ink-3` ("inferred", "suggested", "linked"), a 13.5px body in `ink-2` with key facts lifted to `ink`, and one-click text actions in `ink` ("Confirm", "Not implied") that underline on hover. Unavailable actions dim to `ink-3`. Notes and ticks appear only when their layer is on: the note fades, the tick draws.

**Bible notes.** On a scene whose prose a story-bible scene names, the bible sets its own notes in the same grammar, with the authority "story bible" (or "inferred" for an inferred time): Time notes for when the scene is after the scene before it and when each event it shows happens; World notes for each count as the scene opens and as it changes, and for each version of an event beside what really happened; Subtext notes for what the scene plants and pays off, the viewpoint's dramatic irony, and what is still held back. A note sits on the first words in the prose that name its record (its name, a stated year, a count of ten or more). A note whose record the prose doesn't name is about the whole scene: it has no key in the text and no tick, is lettered after the notes on words, and follows the scene's last line, so notes on words keep their places beside them. The stamp in the head row reads the bible's time for the scene (its latest placed event) before the outline's.

### The Agent's Mark
A paragraph an agent wrote or changed (`app/src/app/agent-mark-view.tsx`) has a 2px `ink-3` rule 12px to its left, `ink` on hover, focus or while open. It isn't a plate and takes no vermilion: the text is the writer's manuscript, changed because they asked, and the rule only says where. It lies over the page, so no line of prose moves when it comes or goes. It goes when the paragraph is edited, when the change is undone, or when it is dismissed.

- **Opening it.** The strip of margin the rule stands in opens a card under the paragraph: `raised`, a 1px `rule-strong` border, 340px at most, no shadow. It says "The agent wrote this when you asked in “<topic>”:", then the request in the prose face (four lines at most) and the text actions "Open the request", "Dismiss" and, with several from one request, "Dismiss all 4 here". The request opens beside the scene, as references do. Escape or a press outside closes the card.
- **Below 960px** there is no margin to press, so the words "Agent’s edit" (12.5px, `ink-2`) stand in the gap above the paragraph, after its speaker's cue. The first paragraph and one after a heading have no such gap; theirs stand below it, at the right.
- **Keyboard and touch.** The marks are one toolbar with one tab stop, before the prose. Up, Down, Home and End move between them, Enter opens one, and dismissing one moves focus to the next. Through 860px and on coarse pointers every target is at least 44px.
- A read-only tab shows the marks without the Dismiss actions.

### AI Segment Plate (signature)
AI-made prose inside a double-ruled vermilion frame (1px border, 1px outline offset 3px), padded 12px 16px. Its caption is a 12px vermilion uppercase label ("AI segment · model") with Request, Regenerate and Accept at the right; while generating, the caption breathes between full and 55% opacity over 1.6s. The prose inside keeps the body setting; only the frame says who wrote it.

- **Version switch.** Once a place has more than one result, "Version 2 of 3" stands between two chevrons before Request, as on a story tree's piece. It is `ink-2` with `ink` arrows, never vermilion: it says which text this is, not who wrote it. At either end the arrow is `ink-3` and `aria-disabled`, so it keeps focus. The whole switch is absent when there is one result.
- **Focus.** Each version is a plate of its own. After Previous, Next, Regenerate or Stop, focus goes to the same action on the plate that took its place, unless it has moved elsewhere.
- **Small screens and touch.** At 860px and below, or with a coarse pointer, every caption action is at least 44px square and the row wraps. The first arrow's target starts 14px outside the row, so the arrow lines up with the text.
- **After Accept** the plate and its switch are gone, so a Notice says where the other versions are: "Accepted. The other 2 versions are under Alternatives in Outline & versions." There the group is titled "AI text" and offers no Restore original, since none of them is the writer's.

### Notices

Warnings occupy a contrasting amber row at the foot of the focused pane. The storage warning names the risk and links directly to the World File section of Settings. It stays visible while the page scrolls. A failed save or lost connection also explains what the writer can do next.

### Ledger
The one form the World inspector, Talk ledgers and Settings use for lists: rows between hairlines, like the sidebar's lists set at sheet width.
- **Width:** on a list sheet the ledger spans the prose column, gutter and gloss column (up to 1000px). The left margin holds each row's tabular number (position, date or count), right-aligned 22px clear, as the scene number hangs beside a title.
- **Row:** at least 32px, padded 7px 0, a 1px `rule` line above each row and below the last. The row's lead (a name, a question, an event's summary) is 14px apparatus in `ink`; secondary lines below it are 13.5px in `ink-2`; metadata (status, authority, counts) sits at the right in 12.5px `ink-3`, tabular. Sub-rows (a drive under its actor, a candidate under its question) indent 20px.
- **Groups:** a Label in `ink-3` with its count right-aligned, 22px above the group's first row.
- **Hover and focus:** a row that opens something strengthens its top line to `rule-strong`; no fill, no zebra striping. Focus is the 1px `ink-2` outline inset 3px.
- **Empty:** one 13px `ink-3` sentence saying what would appear there ("No contradictions kept. When two records disagree, they are held here."). No illustrations.
- **Loading and errors:** no skeletons or spinners; the sheet renders when the story store answers. A failed read is a Notice under the pane's tab strip.

### World Inspector
The story bible read as the edition's appendix: five ledgers and a detail sheet per record, set in Source Sans 3 apparatus and hairlines. Its views are lens *sheets* that open in any pane like any other sheet, never a fixed inspector docked beside the manuscript; a writer who wants Timeline beside a scene splits a pane (the Split Pane Rule). It mostly reads: a few high-frequency edits are direct controls (below), and every other change to the bible is the agent's.

**Sidebar.** Planning and continuity links have nonzero totals and a common icon in the sidebar, the tab and the sheet.

**Sheet head.** Each report names its section and purpose. A populated sheet shows totals and an add action. An empty sheet pairs an illustration with the first useful action, such as adding a character. Characters and their motivations go through the same story commands as Wiki edits.

**At this point.** A native disclosure near the top of a scene record opens an on-demand evidence check. Planned scenes need no document session. The writing head links to that same record outside the document toolbar, including read-only writing and split-pane mirrors. Following it opens the record; expand the disclosure there. Ordinary activation opens the record in the originating pane. Back returns to the prose and Forward reopens the record. Ctrl/Meta-click opens beside it. Focusing or pressing a mirror link keeps that link mounted until activation. Clicking the mirror prose still transfers the single live editor.

The check uses unfilled text, hairlines and nested native disclosures for What happened before opening, Viewpoint at opening, Prior reader disclosures, Within this scene and Beat intentions (free text). Each record reference includes its name and durable ID. Story time determines the opening and learning boundaries; manuscript order determines prior disclosures. The scene's depicted events and typed disclosures, withheld records and knowledge changes stay separate from the opening state. Account disclosures and implications do not prove an account true. Untracked facts say so explicitly; missing viewpoint, unordered boundaries and unreadable evidence never become claims of knowledge or ignorance. A fallback holding requires its participation, telling event or every event of its disclosure scene to finish strictly before opening. Simultaneous events, overlapping intervals and unplaced scenes cannot establish a prior holding. Only relevant sources contribute uncertainty. Explicit knowledge keeps its own boundaries; nested `during` constraints can establish an opening without clock positions, which remain visibly absent. Unknown event order uses the Timeline's display order with an explanation.

Beat intentions use saved annotation records through a read-only load, without an editable controller. Their Summary, Purpose, intended learning and intended withholding keep the writer's exact wording. Unsaved notes are excluded. Missing annotations mean no saved intentions; failed or unreadable annotations mean unavailable intentions and offer an explicit retry. Missing or unreadable prose does not erase the typed record. A failed story refresh withholds the previous check until retry succeeds. Closing the disclosure releases its loaded notes; another opening reads again. Summary controls and the writing link have 44px targets through 860px and for coarse pointers. Long names, IDs and notes wrap within the pane. No check writes a record, infers from prose, alters model input or sends a request.

**The five views**, each one ledger:
- **Cast & motivations:** grouped by actor, characters then organisations. The actor's row leads with its name and, as one secondary line, counts that are references into its detail ("2 relations · 1 membership · 3 turns"). Its drives are sub-rows: the want as the lead, then "stakes · action" in `ink-2`, then a line of references: origin events ("from …") and the drives it opposes, allies with or competes with. A gap is an `ink-3` phrase in the row ("no drive yet", "no origin"); a deliberate gap reads "gap kept · reason". No speaker tints and no swatches: the cast is story-wide.
- **Open questions:** one row per question, its text as the lead, its status at the right ("open", "answered", "left open"). Candidates are sub-rows. The chosen one is marked with an `ink-2` Label, "Chosen". Live candidates are `ink-2`. Rejected ones are `ink-3`, with "Rejected · reason" as their secondary line (no strike-through). Each candidate's reach is at the right ("touches 4"), a reference to its touches. Superseded answers fold under one line ("› 2 superseded", the slip-part fold); opened, each shows what replaced it. Questions left open group last under "Left open", with their reasons.
- **Timeline:** two ledgers on one sheet. Timeline lists events in story order, with the year in the left margin in tabular `time`, the summary as the lead, and a secondary line that starts with the full story-time value in `time` and goes on with references: the scenes that depict it and the events that cause it. An event in a kept contradiction carries "1 contradiction" at the right, a reference into Contradictions. Events not yet placed in time group last under "Not placed in time". Counts lists counted spans and tallies, one per row: the label as the lead and the value at the right in tabular figures. Story-time quantities (days, years, spans, ages) are in `time`, and plain tallies (scenes, openings, mentions) are in `ink`.
- **Scene order:** scenes in reading order on 32px rows, matching the sidebar's Manuscript, with the reading position in the margin and the scene's year at the right of the row in `time`. The gutter and gloss column carry the chronology spark at sheet scale, with the same 1.5px blue line, blue points, larger flashback points and an `ink` point for the active scene, one point per row. Below, the reader-question ledger lists each question with the scene positions where it opens, progresses and is answered. A question-order break is a row under the Label "Breaks", phrased as the order it breaks ("Answered in 3 before it opens in 5").
- **Contradictions:** one row per contradiction, with its kind as an `ink-3` Label ("Cause after effect", "Circle of causes", "Noted conflict"), a description in `ink-2` with references to the records involved, and its state at the right ("kept"). Resolved ones group last. A contradiction is story material: no warm amber, no warning icon, no error wording.

**Record detail.** The record in the prose column: fields as a Label in `ink-3` over a 14px `ink` value (free text at 1.5 and up to 60ch), groups of fields separated by a `rule` line and 14px of space, quoted prose in the Excerpt setting. The gloss column holds its touches as two keyed lists, "Touches" (outgoing) and "Touched by" (incoming), each grouped by kind under Labels, every row a reference. An actor's detail links to its entry document ("Open entry"), since actors stay entries.

**Direct edits.** The edits where a click is faster than asking the agent, and nothing else: on an open question's candidates, Choose, Reject (with a reason) and Reopen (a chosen answer reopens the question; a rejected one goes back in the running); on Scene order rows, "earlier" and "later", one place in the telling order; on a scene's detail, its viewpoint as a select of the cast; on a count's detail, a value at an event, with an optional note; and on any record's detail, its gaps under the Label "Gaps", each with Mark deliberate (with a reason), and kept gaps with Unmark. Actions are bare 12.5px `ink-2` text that underlines on hover, set in the row's metadata or as one more secondary line; a reason opens as an inline field in the slip's setting (`rail` fill, `rule` border, 5px corners), never a dialog. Each edit is the story command the agent's tool of that name runs, and its outcome shows under the sheet head between hairlines: what was done, then the contradictions it kept (story material in `ink-2`, each with a reference to Contradictions) and the records and scene prose that may still state the old version, as references with their reasons in `ink-3`. A refusal or a failed save is the one filled case, warm amber with `ink`. A read-only tab shows no controls.

**Responsive.**
By pane width, as a document sheet ([Panes](#panes)):
- **960–1139px:** margin, gutter and gloss narrow as on a document sheet; ledger secondary lines wrap, and the metadata column keeps its width.
- **Below 960px:** one column. Margin numbers move inline, in `ink-3` before the lead, as cues move above their paragraph; right-hand metadata drops to the end of the row's last secondary line; the Scene order spark hides and years stay on the rows; a detail sheet's touches follow its fields under a hairline, as gloss notes follow prose. Nothing scrolls sideways.

### Talk pages
Conversation in Demiurge is the backstage of a page, after Wikipedia's Talk (`docs/rebuild/talk-pages.md`), never a chat. Every scene, World article and record has a Talk page behind it, and the Talk page holds that subject's topics. A topic is a sheet with a title, a scope, a status and a record of attributed turns; the model is a participant whose words are signed and whose request can be read.

**Scoped, not global.** These are the differences from chat, and each is a check:
- Every topic has exactly one scope: the world, a scene, a chapter, a passage in a scene, one bible record, or an explicitly chosen Scratchpad excerpt. The scope is always shown at the topic's head as a reference, and it decides what the model sees.
- A composer exists at the foot of an open topic’s sheet or on its subject’s Talk sheet before the first message. There is no conversation without a topic, no "new chat", no chat panel docked, floating or drawn over the manuscript, no launcher bubble, and no composer fixed to the viewport.
- The Discussions composer explicitly names World scope; a topic started from a scene, chapter, passage, article or record (`worldcrafter-rxvy`) takes that scope. The writer asks first. The first durable message supplies a title from normalized text, up to 72 grapheme clusters including an ellipsis when shortened. Inline rename becomes available as soon as that question is saved, including while its reply is running.
- Turns are a record, not a stream of bubbles: no avatars, no left/right alignment, no typing dots, no read receipts.

**The Talk action.** Every document sheet carries "Talk" in its head row ([Sheets](#sheets)), and a record's detail sheet carries it under its title, as Wikipedia puts a Talk tab on every article. It is an `ink-2` text action, "Talk" or "Talk (N)" when the subject has N open topics, the count in tabular figures and never "(0)".
Chapter sheets use this same Talk action and pane rules. Their subject route is `/talk?about=chapter:<complete ID>`, encoded as a query value. The scope link returns to `/chapter?id=…`. Repeated titles, escaped IDs, preview tabs, splits and saved tabs keep the original identity. Readers can open the ledger without a draft or send controls.

- **Where it opens.** On a desktop width, Talk opens the subject's Talk page beside the page, by the same rule as "Open to the side" ([Sheets](#sheets)): the pane to the right, or the pane to the left from the rightmost pane, splitting first if there is one pane and room for two, and the same pane if there is not. If that pane already shows the Talk page, it is brought forward. Below 860px it opens as a tab in the single pane. `⌘`-click opens it in the same pane.
- **The subject's Talk page** is a ledger sheet: the subject as a reference in the head ("Talk · Scene 4 The Ferry"), then its open topics, then resolved and archived ones under their own Label. Each row is the open-topic row below. The Label row's action is "New topic". A subject with no topics yet opens its focused first-message composer on that subject’s Talk sheet. The subject route remains a usable saved tab before any message exists.
- **Talk about selection.** While words are selected in a scene, in one paragraph or over several, "Talk about selection" takes the place of the inline Generate actions, in their form and position below the selection's last block ([Inline Generate](#inline-generate-and-prompt)). It opens a passage composer on the scene’s Talk sheet where Talk would open. The anchor and quote stay in memory. A second selection preserves an unfinished first composer and explains that the writer must send or choose Discard discussion draft before selecting again. An untouched composer may adopt a new selection.
- A record's detail also lists its open topics in a "Talk" field in the record-field form, each a reference with "a passage" or "raised by model" as an `ink-3` secondary line where it applies.
- A read-only tab shows no Talk about selection and no New topic; Talk still opens the page to read.

On a scene sheet, a passage's open topics (`worldcrafter-rxvy`) are gloss notes of kind "Talk" on the Notes layer, because a talk page about a passage is the writer's annotation grown up. They follow the Gloss Note grammar exactly. The key letter, the head and the toggle underline take the Notes layer's `ink-3`, and the passage's words carry a 1px `ink-3` hairline while Notes is on. The topic's title is the body, the authority is "yours" or "raised by model", and "Open" is the action. A topic about the whole scene, and a passage topic whose words are gone, follow the scene's last line, as a scene note does. The key is always in the DOM, and the note fades in and its tick draws only when Notes is on (the Paint-Only Rule). This adds no layer and no hue. While Notes is off, the scene's passage topics are still listed on its Talk page and in Discussions under Passages.

**Discussions.** One footer link opens `/talk`, with the World first-message composer before the saved lists. New discussion returns keyboard focus to that composer without replacing an unsent question. Open conversations group by scope (World, Scenes, Chapters, Passages, Scratchpad, Articles, Records); each row names its scope and adds “raised by model” where applicable. Resolved and Archived have their own labelled lists on the same sheet. The sidebar's count includes only open model-raised conversations and disappears at zero. Readers get the same lists without a composer or draft controls.

Old `/topics`, `/topics/closed` and `/inbox` URLs and saved tab keys render the same Discussions destination without rewriting their identities. Typing keeps the actual hosting tab; sending retains it beside the new saved topic. Subject links and individual topic IDs stay unchanged. The focused pane alone marks Discussions current, including its old destinations. Scoped subject sheets remain distinct.

The lists link directly to Continuity's Contradictions, showing the retained count independently of discussion status. Resolving a discussion does not settle a contradiction. Open questions is labelled as story decisions and candidate answers, with its own Continuity link. Long titles, scope names and attribution wrap within the pane; metadata follows the row below 960px. The composer, notices and lists follow the same DOM and visual order. Through 860px and on coarse pointers, discussion links and actions have at least 44px targets. Split lists use unique accessible heading IDs.

When Back or a direct URL changes the active sheet, release a focused outgoing contenteditable before moving the shared editor between panes. Slate restoring a selection in the remaining pane must not refocus it and replace the chosen URL. Pane focus otherwise retains its existing navigation behavior.

**Topic sheet.**
The composer explains that an article includes its linked prose and a chapter includes active planned and written scenes in telling order. Context preview shows the assembled text. Opening that preview and sending a fresh question first save current prose, including edits before autosave and an article’s first writing. Failed saves preserve the question and request edits. Unedited preview context refreshes on Send; explicitly edited context remains the writer’s choice. Trash and unchosen Scratchpad prose are excluded. These controls use the existing wrapping, narrow-pane layout and focus treatment.

- **Head (prose column):** a Label line in `ink-3` naming the scope, the scope itself a reference ("Scene · 4 The Ferry", "World", "Drive · Ardelia wants the Ninefold"). A passage topic then quotes its passage in the Excerpt setting; if the anchor has gone stale, an `ink-3` line says so ("The passage changed. This note stays with the scene. Restore the passage or start a new discussion to send another message."). Then the Sheet title, with the status at the right in `ink-3` ("Open", "Resolved", "Archived") followed by text actions ("Resolve", "Archive", or "Reopen"). A 12.5px `ink-3` line says who started it and when.
- **Turns (prose column, 620px):** each turn sits under a 1px `rule` line with 18px above its head. The head is a Label: the author in `ink-2` ("You", or "Model · profile label"), the time at the right in tabular `ink-3`, and on a model turn a "Request" text action that opens that turn's agent slip. The body is in the Talk setting in `ink`, for both authors. A model turn is also set off by a 1px `rule-strong` rule down its left edge, with the head and body inset 14px. That carries the attribution in form, legible without colour. Quoted manuscript prose takes the Excerpt setting, and records and scenes are references.
- **Tool use in a turn:** one fold line under a model turn's body, in 12.5px `ink-3` ("› 3 tool calls · reader-order, touches, trace"). Opened, it lists each call's name in the Code setting with a one-line result in `ink-2`. The arguments and full results live only in the agent slip, which "Request" opens. When an edit removes the subject, detaches the quoted passage from its scene or moves writing to Trash, a notice above the fold explains why the turn ended locally. The fold distinguishes the completed edit from any later calls that did not run.
- **What a turn changed** (`app/src/app/run-change.tsx`): when a turn changed the world or the text, one 12.5px `ink-3` line follows its fold: "Changed 4 articles and 2 scenes." with the text actions "Show" and "Undo". It is quiet on purpose: the agent acts without asking first, and this line is where the writer takes it back. A turn that changed nothing has no line. A turn that failed or was stopped after changing something has one too.
  - **Show** opens the changed records under the line, each between `rule` lines with its name in `ink-2`, its kind and "Added" or "Removed" where that applies. Every part has "Before" and "After", side by side from 460px of room and stacked below. Removed words are struck through and added words have a double underline, so the difference never rests on colour.
  - **Undo** becomes "Redo", and the line says "Undid the changes to 4 articles and 2 scenes." There is no confirmation, because Redo brings it all back. While the topic runs a turn or another undo works, the action stays focusable and is `aria-disabled`.
  - **What stayed** is listed under the line without having to be opened: what it is, why ("changed since"), the older text behind a `rule-strong` rule, and "Copy" and "Put back". Text over 240 characters is folded. An older order ("The story, scene order: changed since.") has no text to show, so it offers Put back alone, which keeps anything added since. An item goes once its older text or order is back.
  - **A refusal** is one line in the notice colour saying what to do ("Text is being written in “Arrival”. Stop it or let it finish, then try again."). Nothing was changed.
  - A read-only tab offers Show and Copy only. Through 860px and on coarse pointers every action is at least 44px in both directions.
- **Proposals:** a turn that proposes a fact, a relation or a decision ends with one `ink-2` line per proposal, saying what would be recorded, followed by an `ink` text action ("Record as fact"). Prose proposed for the manuscript is an AI segment and is set in the plate (the Vermilion Signature Rule); it is the only vermilion a topic sheet can carry.
- **Running turn:** the pending model turn shows its head with Stop as a text action at the right (the only Stop for an agent turn; the composer keeps Send, disabled until the turn ends), and a live `ink-3` status line naming the current step ("Running touches…"). Streamed text appears in place as it arrives. There is no pulse (the breathing pulse belongs to the AI caption), no spinner and no typing dots. A failed turn shows its error in the Notice error form inside the turn, with "Try again". A saved question without a started run and a turn ended by Stop show the same explicit recovery control, including after reload. Repeated activation shares the active operation. Try again uses the saved turn and request choices; it can attach an already finished answer without a configured model. Opening the sheet only reads and reconciles stored answers. Removed subjects, unavailable saved context and changed passage anchors show actionable recovery text and keep the question.
- **Composer:** at the foot of the turns, only on an open topic. First a 12.5px `ink-3` line saying what the model will see ("The model sees this scene, 4 records it touches, and this topic."), with a "Context" text action that opens the next turn's agent slip. Then the textarea, in the slip's field form (rail fill, 1px `rule` border, 5px corners) and the Talk setting, growing with its content up to 12 lines. Send is the composer's one primary button, at the right, and Ctrl/⌘+Enter sends. It sends the composer's text with the next-turn slip's edits, if there are any, stored as that turn's request revision. It is disabled while a turn runs or awaits retry, while the composer is empty. Typing for the next message remains available during recovery. A resolved or archived topic has no composer, only "Resolved on <date>." and "Reopen".
- **New topic:** the subject’s Talk sheet hosts a focused composer, a New discussion heading, the scope and any selected passage. There is no title gate. Nothing is stored before the first durable question, and no draft ID or unsent quotation enters its saved route. Tab changes and closing the subject tab retain unsent text for the current world session. Discard discussion draft explicitly clears it. Reload and browser close request a warning while text, a rename, an edited request or a turn is unfinished; world and version departure use the shared guard. Reload restores the subject sheet with an empty composer. A first question opens a kept topic tab in the sending pane once it commits and keeps its subject tab. A writer who left during that save stays where they went; the saved topic appears in its subject’s list. Old missing topic links explain that earlier unsent drafts cannot be restored and offer Discussions, while failed reads retain Try again. Inline rename shares unfinished text across panes and preserves it on a failed save. A held first reply or earlier read cannot restore an older title over a saved rename. Resolve and Archive keep unfinished edits visible. Opening Talk from a scene preserves its passage draft even before typing. Removing the subject hides the passage and leaves the unsent question available to copy or discard. A failed first save refreshes only identifiable generated topic context in an unused session, preserving authored instructions and model overrides; earlier requests and profile defaults remain unchanged.
- **Gloss column:** holds the agent slip beside the turn it explains, on a leader, or beside the composer for the next turn. Nothing else.

**Responsive.**
By pane width, as a document sheet ([Panes](#panes)), so a topic split beside its scene reads well at half a widescreen:
- **960–1139px:** the gloss column narrows and the slip with it; turns keep the 620px measure where it fits.
- **Below 960px:** one column. Turns run full width in the Talk setting, and the model turn's left rule stays. An agent slip opens inline, directly after the turn it explains (the next turn's slip directly above the composer), under a hairline. The composer stays at the foot of the turns, in the flow.

Optional craft and article metadata stays available through typed commands, CLI and agent tools without adding a required setup form. Bookkeeping labels article proposals “Article summary” and compares the current summary; author notes remain separate. Apply and Dismiss stay per suggestion. A stale field, unfinished summary or changed source refuses Apply with visible re-review guidance; independent suggestions remain actionable. Loading passage alternatives disable Review and Apply with wait guidance. Failed or unreadable alternatives explain how to reopen or resolve Outline & versions. The same review becomes usable when unchanged alternatives are ready. Dismiss and Apply act only on the exact current suggestion; handled suggestions stay handled, and an old row cannot act on a replacement review. An interrupted save can be retried from the same review without duplicating its effect. After browser page restoration, the old review stays visibly stale with a page-session explanation. Claim changed prose only when the source fingerprint changed. Re-review starts a fresh request. Collection keeps Stop reachable, and Apply keeps its per-suggestion status across tab closure and editor replacement. Clear review and World home’s Discard affect only Bookkeeping and refuse while it is busy. Handled suggestions release departure guards; idle pending suggestions still request a browser warning. Auto stays opt-in and shows the same count across remounts and discard, retaining the three-run limit and 60-second cooldown. Remounting never schedules an automatic request. Failed requests release the running controls and explain recovery. World names stay in the registry. See the [metadata contract](docs/rebuild/authored-metadata.md).

### Agent Slip
The Request Slip extended to agent turns. One component (`app/src/generate/context-viewer.tsx`) shows a prose generation's request and an agent turn's prompt, context and tool trace (`worldcrafter-w4mr`, reused by `worldcrafter-aq1r`). It keeps the slip's form: in the gloss column beside what it explains, on a leader like a note's, apparatus throughout, Escape or Close puts it away, and every part folds to one line (its name and its size or state) between `rule` lines until opened.

**Writing request explanation.** Prompt and each Write & revise preset use the same saved breakdown. Folded Task and direction and Story window parts expose the full assembled text, including a beat brief when the writer instruction is null. World-card rows name each recorded reason: manually pinned, automatically linked to this scene and matched “<name or alias>” in the story window. Reasons can overlap. An older ambiguous pin says “pinned or scene-linked (older request; source not recorded)”. Each row opens the saved card text with an ordinary keyboard disclosure. Bible rows similarly open their saved text and distinguish section choices from budget omissions. A missing breakdown, missing recorded match and cleared section have explicit neutral explanations. Selection and budget order opens the unchanged priority rule; the exact request shows final order.

Prompt retains its editors, section actions, Discard edits, Send, retargeting and revisions. Local edits and stored revisions label the breakdown “Original assembly breakdown, before edits” and direct the writer to the current messages or prompt. Write & revise uses the same explanation with read-only stored message, prompt and parameter parts and no Send or section controls. Failed or empty attempts remain separate from usable drafts with Request and Discard attempt. Their status distinguishes stopped before sending, delivery unconfirmed and response received without usable output; a response is not evidence of usable model prose. Recovery follows the existing world/version/document lifetime and Trash withholding rules. Inspection has no assembly or network action.

In panes or viewports up to 900px wide and on devices with any coarse pointer, Prompt buttons, Discard attempt and shared disclosure rows have at least 44px touch targets. Section actions and fold labels wrap within the available pane. Keyboard focus and editable text remain available.

**Head.** A Label title in `ink` ("Request" for a prose generation, "Turn 3" for a past agent turn, "Next turn") with Close at the right. Then the target line in 12.5px `ink-3` (profile · endpoint · URL), and "Edited from request …" when the shown request is a revision.

**Parts, in order:**
1. **System prompt.** Editing it shows a scope choice in the settings strip (the [Segmented Switch](#segmented-switch)), "This session" or "Profile default", starting on "This session". With "Profile default" chosen, an `ink-2` line says what it reaches ("Changes the prompt for every new session with this profile."). The fold line says which scope an edit has ("edited · this session").
2. **Model.** The profile's label and its sampler parameters (the parameters part, in the Code setting), with the same scope choice for an edit.
3. **Context packet.** The breakdown lines (story window, budget, world cards) and the message parts, as the Request Slip shows them now. A prose request for a scene's document lists its story bible sections under "Story bible for scene:…", one hairline row each (title · size, "pinned", "left out"), with Pin and Leave out as quiet `ink-2` text actions at the right; a pressed one is underlined in `ink`. Section choices rebuild the request. A writer who has edited a message, prompt or parameter must send or discard those edits first. While the request rebuilds, keep the section button focused and pause further changes to sections and text. Only opening the slip may focus Send. A section left out to fit the budget reads in `ink-3`. For the next turn they are editable, with one `ink-2` line: "Edits apply to the next turn only and are kept with it as a revision." For a past turn they are read-only, shown in their settings between hairlines without field borders, and the fold line reads "as sent".
4. **Tool trace** (agent turns). An ordered list with one fold line per call: the ordinal in tabular `ink-3`, the tool's name in the Code setting in `ink`, a one-line summary of the arguments in `ink-2` that ellipsizes, and the state at the right in tabular `ink-3` ("212 ms", "running"). Opened, it shows Arguments and Result, each a Label over Code-set text in `ink-2`. Records and scenes named in a result are listed as references above the raw result. A failed call's state reads "failed" in `ink`, and its error shows in the Notice error form. Calls are appended as they start, with the 140 ms fade and no other motion.
5. **Kept contradictions.** A Label, then rows in the Contradictions ledger's form.
6. **Touched by this change** (`trace` suspects). A Label, then one row per suspect: a reference to the record or scene, then the reason in `ink-3`. Following one opens its sheet (a record's detail, a scene's tab), and the slip stays open with its turn.

**Actions.**
- **Prose request slip:** "Discard edits" as a text action and Send as the slip's one primary button. While the request runs, Stop takes Send's place, as now. It has no composer, so the slip sends.
- **Next-turn slip** (topic sheet): "Discard edits" and no Send. Its edits wait for the composer's Send, which sends them with the writer's text. A line in `ink-2` says so ("Sent with your next message.").
- **Running turn's slip:** read-only and live. Its tool calls append as they start, and its parts can be read but not edited. It has no Send and no Stop; Stop is the text action on the running turn's head.
- **Past turn's slip:** a record, with no Send.

**Colour.** Nothing in the slip is AI prose, so it carries no vermilion: not the assistant messages in the context packet, not the tool arguments, not the results. Neutrals throughout, `time` only for story-time values, warm amber only for a failure.

**Responsive.** The slip takes the gloss column's width (340px, or 220–300px in a pane of 960–1139px), and long values wrap. In a pane below 960px, on a scene sheet it follows the prose with the gloss list, as now; on a topic sheet it opens inline after its turn (see [Talk](#talk-pages)).

**Prompt defaults stay in the slip.** The slip's "This session" or "Profile default" choice is where a writer edits a prompt for one request. [Settings](#settings) holds the profile defaults themselves; it never replaces the slip's per-session edit.

### Settings

Settings opens over the page, because a writer who changes a model wants to go straight back to the sentence they left. It is a modal dialog of up to 1040 by 780px, and it fills the window at 720px and below. `⌘,` or `Ctrl+,`, the sidebar's Settings row and any link to `/settings` open it. Escape, the close button, a press outside it and Back close it, and the page underneath has kept its scroll position, focus and unsent text. Escape closes one layer at a time: a model picker or the provider dialog first, then Settings. Settings has no tab. A saved Settings tab from an earlier version is dropped when the world opens.

The left navigation holds **Models** and **World File**. It moves above the content in narrow panes. The selected item uses the same sea-green fill as the sidebar.

**Models** (`section=models`) opens first. The old `/model` address opens here. The provider list shows each saved connection, its default model and a count when it has multiple models. Edit the list of model IDs here. Make default swaps the chosen ID with the previous default. Add provider and Edit open a native dialog. Test connection uses the current draft. Cancel and Escape discard that draft. The first provider serves all three roles. Adding another leaves the current choices alone.

**Model roles** sits below the providers. Each row shows the current model above its provider. The picker expands directly below the role with search focused, a provider rail on the left and matching models on the right. In narrow panes the rail scrolls horizontally above search. Escape closes the picker and returns focus to the role’s model button. All providers groups results by connection. A check marks the selected model. Choosing the default follows subsequent default changes. Other choices stay on the selected ID. Expand a row for sampling and instructions. Temperature, Top P, Top K, Min P and Repetition penalty are number fields in two columns at every width, and an empty one leaves the choice to the server. A llama.cpp provider adds XTC and DRY in a disclosure, which starts open when either is in use, with one line under each saying what it does and when it is off. Additional parameters takes everything else as JSON. It refuses a value that has a field for that kind of server and names the field, so a value is never set in two places. Every change to a role saves as it is made, so a role has no Save button: a picked model at once, and typed values and instructions as they are typed. A value the app can't use stays in its field with the reason, the row says Not saved, and the last usable value stays in force. Off disconnects the role and keeps its saved choices. A connection can be removed once no role uses it. Each role remembers its model and sampler per provider. Instructions stay with the role.

- **Writing** (`section=writing`) controls drafting and revision.
- **Agent & Talk** (`section=defaults`) controls Talk and bookkeeping. The prompt and step limit for new Talk sessions can be saved before connecting a provider. When there is no model, the Talk composer links here.
- **Brainstorm** (`section=ideas`) controls suggestions and variations.

**World File** (`section=file`) exports a backup and opens the isolated import page. **Include the history of every version** is a checkbox above the buttons, on by default. The line under it says that history can hold deleted text, and with the box off, what the file leaves out. Provider connections and keys are never in the file. The import page says how much history a file has before anything is made. Every JSON import creates a separate world, even from an empty or read-only source (decision `worldcrafter-58ir`). There is no in-place import or merge. Entering import checks editor guards before and after saving, just like switching. The original URL is only a return address. The import page opens no source storage and acquires only the fresh destination's writer lock after explicit creation. A failed or interrupted creation stays visible in recovery; its file is never imported again automatically.

**Import review.** Choosing a file checks its format, record fields and duplicate keys before showing a labelled inventory of every collection, including document snapshots and legacy records. Counts describe stored records, not a semantic check of the story or content trees. The file name suggests an editable New world name, which receives focus. Enter submits Create separate world. A blank name disables it. Choose another file clears the old preview as the replacement is read. Cancel or Escape returns without creating or changing a world, including while a file read is pending. Escape stays with an active input method or a control that already handled it. After confirmation the controls stay disabled through navigation so another click cannot import the file twice. Interruption uses the existing recovery path. Errors receive focus and keep the selected file and name when creation fails. The Night Edition inventory uses neutral hairline rows in two columns, one at 440px and below. Names and file names wrap, actions wrap, and fields and buttons retain 44px targets through 860px.

**Recoverable removal.** Move to Trash opens a confirmation beside its trigger on a scene, article, loose draft or Wiki row. Escape or Cancel returns focus. On success the notice offers Restore and Open Trash. A saved Trash tab lists each item's kind, title and availability. It never opens hidden prose. A missing record waits for sync. A record with late prose can return before the text arrives. Restore works in the writing tab. Confirmation and restore buttons have 44px minimum heights through 860px and on coarse pointers. Old links to removed writing lead back to Trash. World recovery stays in the switcher.

The store keeps the complete graph and one marker per removed identity. The Trash list reads those markers and document titles. Ordinary readers use the active view, which cannot be saved. Restore clears only the selected marker and keeps later edits and suspended links. The serialized command rechecks ownership and refuses to clear a missing owner's marker. Opening a world skips hidden documents during legacy Wiki migration without marking them migrated. JSON backups and the history retain markers, references and prose. There is no purge action.

Before removal, check competing edits and ask the writer to settle affected titles, summaries and scene plans. Suspend affected editors across panes and held sessions, flush writing including first prose, then check the stored links again. A failed save or marker write releases the same editors in place. Close affected document tabs only after commit. Until the active view catches up, stale editors refuse writing even if the read fails. Previously assembled prose requests must be assembled again when the Trash selection changes.

**World switcher.** The name beneath Demiurge in the sidebar is a quiet text button with a small switch icon. It is available through the sidebar drawer on phones. It opens a native modal titled “Your worlds”, with bone text on the Night Edition ground, neutral hairlines between rows, and a sea-green current-world check. Active worlds form a list of text actions, with Rename and Remove beside each name. A labelled name field and the primary Create world button follow. Import JSON is secondary. Removed worlds offer Restore. Interrupted worlds offer Recover and reversible Remove. Removal asks inline and explains that writing and all versions remain on this device. There is no permanent-delete control.

The modal uses the browser's focus containment, Escape closes only the modal, and focus returns to its trigger in the still-open sidebar. Rename focuses its labelled field. Enter submits the name forms. All actions have visible focus and phone targets at least 44px high. At widths up to 860px the modal keeps a 12px outer margin and scrolls within the viewport; below 440px the creation field and its action stack, as do long world rows. Names wrap in lists and truncate only in the sidebar. No panel slides or changes the prose layout.

**Departure and recovery.** Switching, creation, current-world removal and import entry flush prose and new article drafts, and check live editor guards both before and after that save. The switcher's guarded rename updates the current name in place. Generation and request assembly, Bible and discussion saves, pending scene creation, Trash removal and restore, open story reviews and proposal operations, unfinished titles and fields, edited requests, unsent Talk and failed prose saves keep the editor mounted and explain what to finish. World home and folder fields also guard a version switch before and after its save. The workspace is inert while a departure saves. Failed registry or lock operations keep the current world in place. A full-page switch starts at the destination's own tabs, with no carried document route or version switch.

Startup pins a resolved identity in `?world=` before taking its lock. Invalid or removed explicit links, missing storage and a launch without any active selection lead to the same creation and recovery chooser, without opening another writable world automatically. A registry failure shows a storage explanation and Try again. Recovery of an interrupted empty creation can finish it; recovery of an import opens only what committed and never replays the file. Restoring a removed active world requires its original storage. Read-only tabs may switch or create another world but cannot rename or remove the world held by another tab. Lifecycle writes require Web Locks.

If an older tab is writing, selecting that world leaves the writer connected and asks the user to save and close it before upgrading. If the browser refuses to check the lock, Demiurge stops before opening the world. Recovery shows one current error and focuses it after a failed attempt.

World identity is independent of its display name. Startup registers the existing default database in place and never revives a removed default. Names live outside Story and history, so an old version cannot rename a world. Removal preserves storage, history, settings and tabs under the same ID. See the [storage contract](docs/rebuild/world-registry.md).

### Home

World home appears when the last tab closes and opens as a preview at the existing `/overview` address. The tab uses the world's local name, falling back to World home, including in an empty pane. Editing promotes the preview. The focused pane alone determines whether the sidebar link is current; old `/world` inspector addresses remain independent sheets.

The front page uses a restrained night landscape above a left-aligned Old Standard TT title, a quiet World home label and the last scene’s book, chapter and manuscript position when available. Continue names the most recently edited active scene; without written scenes, New scene is primary. New article, Discussions and model setup remain independent. A writer can begin without configuring a model. The landscape is decoration and carries no information.

Below a hairline, About this world holds Summary and Premise in labelled, unfilled textareas. Craft defaults opens a native disclosure for Genre, Style, Tense, Point of view and Era notes. Each field has its own Save and Discard actions while edited. These are optional notes, with no required setup sequence. The title itself is the labelled registry name field for a writer in a local world; Enter saves its form. The demo title is fixed and readers see no name editor. A refused save keeps the input and a neutral error with retry instructions. Both panes share each field's input and saving state. Closing or replacing a tab keeps it in the session; returning reveals unfinished craft fields. Unfinished fields ask for a browser warning on reload or close, even after leaving the sheet. Stored values return on reload. Saving one field never resubmits the others. A registry rename from either surface updates the sheet, switcher, home tab and JSON filename without reloading. Earlier checkouts keep that local name.

The adjacent return column starts with a World Scratchpad link and a short explanation, then up to five recent writing links and five active Wiki entries. These are text rows between hairlines, with quiet kind labels and wrapping titles. There are no prose excerpts or dashboard tiles. Recent writing uses current scene and article titles, includes truly loose drafts, and sorts by the later authored or prose edit time. A first save already linked to an article or a planned scene keeps that owner while the bible refreshes. Hidden material, reserved Scratchpad identities and ambiguous document owners are excluded. Failed ownership reads remove recent and Wiki links and offer Try again while leaving existing work intact. A timeline failure alone keeps those links and Continue available. The scene position returns when the timeline loads. Empty and planned-only worlds explain how those lists will fill.

The page has a 1100px maximum width and two content columns. At pane widths through 860px it becomes one column, with notes above the return links and 44px minimum fields and actions. Craft fields use two columns until 440px, then one. Native labels, forms, details, links and buttons support keyboard use, and input and actions retain the workspace's visible focus treatment. Long notes, read-only names and list titles wrap without widening a narrow pane. The single-line name editor and tab label truncate long names with an ellipsis.

### Saved story reviews

World home and Scratchpad show a quiet Story changes list when saved proposals exist. Each row names its source kind, state and run identity and opens an inline review in that pane. Reload reads the active world's current records. Scratchpad Process produces proposals; no fixture producer is shipped. Unsupported or invalid imported reviews get an inert diagnostic beside valid siblings; their commands never become controls.

The reusable review sets the actual field effects in hairline rows, Before and After labelled in text. Existing records show before and after values only for changed fields. Unchanged relationships stay visible alongside the edit. Candidate answers include the question and both IDs. Creates include canonical defaults. Record identities and relationship endpoints include their IDs as well as names, so two people called Keeper remain distinct. Empty text, None, empty lists and Not set have separate labels; actual clearing is explicit. Whitespace and newlines are preserved. Order and dependencies and the explicitly chosen source live in native disclosures. Raw tool arguments are not the primary explanation.

Opening focuses the review heading when the writer has stayed with its opener. Accept all changes and Decline changes are explicit buttons for a complete pending set. There is no partial acceptance. Readers get the same explanation without decision controls. Collecting, failed and stopped attempts explain why they cannot be accepted and that collection retry needs a fresh attempt. Applied and declined sets report the saved outcome. During a decision the active button says Applying or Declining and retains focus with aria-disabled. A failed confirmation keeps the exact review available and permits a safe retry; a stale record or replaced proposal explains the refusal and offers close and reopen. Outcomes receive focus when focus is still in that review. Escape and Close review detach controls without deciding and return focus to their opener.

Each pane owns its review controls. A decision updates other panes showing the exact same proposal in this version without moving focus. If an interruption invalidates the controls, replace them with a message explaining how to reopen the review. Closing one does not release another pane's guard. Open controls and full stage, accept and decline lifetimes register with the shared Versions and world-departure guard. The callback's lifetime and exact saved content are checked under the writer queue, with a final lifetime check immediately before the batch. Closing, page departure, unmounting or a changed world/version invalidates old callbacks. A reload or version checkout creates fresh capabilities from current storage. A pending saved record alone never holds the writer in a world. Local review and decisions require no provider connection.

Scratchpad keeps Story changes in the writing column under its heading. Empty worlds reserve no space for reviews during a refresh. Rows, actions and long identities wrap within the pane. Before and After stack below 380px of pane width, and buttons and disclosure summaries have 44px targets through 860px or on coarse pointers. Reviews remain independent of the Scratchpad's shared editor and mirror. Process uses this same saved-review surface; ordinary discussion policy stays unchanged.

### Story trees

A story tree's page (`/tree/<id>`) works like a file tree beside an open file: an outline of every page on the left, and one page open at a time on the right, which ends with a list of what happens next. Every action is one press and can be undone, so none of them asks first. In the interface a node with text is a **page**, one without is an **idea**, pages of one idea are its **versions**, and pruning is **Delete**. The arrangement is the first block of `story-tree.css`.

Having an idea and writing its page are separate acts. An idea costs nothing and waits for as long as the writer likes. Only Write asks the Writing model for a page.

- **Outline.** 264 to 340px on `rail`, with 30px rows: a fold chevron, an icon, and the name on one line. The icon says what it is: a page for the model's, a feather for the writer's own, a turning ring while writing, an amber warning when writing failed, a bulb for an idea nobody has written, compared pages when two devices edited it, a broken plug when its earlier part is missing. The open row is filled with `wash`, and the icons on the way to it are `accent`. Hover or focus shows Rename and Delete over the end of the name, so nothing moves. Its head has the tree's title (press to rename) and Undo. New start is under the rows. A folded page says how many it hides.
- **Indents.** Only a first page and a fork indent what follows. The rest of a branch stays in one column, joined by a hairline, so a long story doesn't walk off the side. Ideas are not a fork: they sit dimmed right under their page, and the branch goes on below them.
- **Names.** A page goes by its idea, or its text when it has none, with no model call. Versions of one idea are named by the start of their text. Rename sets another; emptying the field goes back.
- **Toolbar.** Version switch ("Version 2 of 3" between chevrons, absent when there is one), then Regenerate, Edit, Copy and Delete, and a More menu with What was sent. Each has an icon. Words hide below 1,000px of pane and icons stay. Below 360px Copy and Delete are in the More menu.
- **Regenerate.** Writes another version of the same idea at once. The old one stays. Pressing the idea above the text (its pencil always shows) changes it, and Enter writes it as a page of its own beside this one.
- **The open page.** A link to the page it follows, the idea in 15px Source Sans in `ink-2`, then the text as Body prose. Edit or a double-click opens the text where it stands, a double-click at the word it picked. Leaving it, Escape, or Command or Control+Enter saves.
- **No vermilion.** The double-ruled plate marks AI text inside the writer's manuscript. Nothing here is manuscript.
- **What happens next.** The one list at the end of every page, in one column between hairlines, each row an icon, the words and what to do with them. A page that follows opens when pressed. An idea is dimmer, with Change, Delete and Write. Then a field, Add an idea…, where Enter saves and stays for the next one, Command or Control+Enter saves and writes, and Shift+Enter starts a line; Save and Write appear once something is typed. There is no other place to type and no mode to choose.
- **Suggest.** Beside the empty field. The Brainstorm model's ideas appear below it as they arrive, between dashed hairlines, each with Keep and Write. They belong to nobody: they are never saved, and go when the writer leaves the page or presses Suggest others, which asks for another kind. Nothing is suggested unasked.
- **An idea's own page.** The idea, Write, and "Or type this page yourself…", which opens the text for typing. Nothing follows it until it has a page.
- **What the model is told.** Models and guidance are set in Settings, never on this page. What was sent for a page opens in a dialog.
- **Empty tree and New start.** The same list with no page above it, called Ways to start, under a short heading, with the field focused.
- **While writing.** The new page opens and its text grows. Stop joins the toolbar, and Escape presses it. The list comes back when the page is done. A screen reader hears the start and the end, not each word.
- **Delete.** Takes the page and what follows it, and opens another version of it, or else the page before. A toast over the foot of the page says how many went and offers Undo. Undo in the outline's head and Command or Control+Z take back deletes, edits and renames, latest first. The key works even when the control last pressed is gone, but a field keeps it for its own typing. Deleted pages also wait in a fold at the foot of the outline, each with Restore.
- **Keyboard and screen readers.** The outline is an ARIA tree with one tab stop. Up and Down move and open, Right and Left unfold and fold or go in and out, Enter opens, F2 renames, Delete deletes.
- **Narrow panes.** Below 760px the outline and the page take turns under the toolbar's Pages button, and the toolbar shows Undo while there is something to undo.
- **What needs the writer.** Notes sit behind a `rule-strong` hairline: a second device's text with its two choices, why a page was recovered, a removed tree with Restore. Failures use the warm amber hairline with what happened and Try again. An edit that couldn't be saved is named on every other page, with Go to it, and marks its row.
- **Read-only.** The outline, the text, the list, the version switch, Copy and What was sent remain. The field and every action that changes something are absent.

### History

A document's history (`/history/<id>`) is a tab of its own, so it can stand beside the document, and works for writing that has no open page: in Trash, deleted, or in a read-only tab. With `?block=` it is one paragraph's. The code is `document-history-page.tsx` and `document-history.css`.

- **Ways in.** History and Paragraph history end the document toolbar of scenes, drafts and articles, stand in the Scratchpad's head, and are all of the toolbar that a read-only tab keeps. Paragraph history takes the paragraph at the caret when it is pressed. Trash rows link to History, and Deleted writing below them lists what only the log still has.
- **List.** 230 to 300px, under day headings. A row has what was done in semibold, then who and when, then what it came to: "2 paragraphs changed, 7 words fewer". The chosen row is filled with `raised`. A command nobody has worded says only "Edited": the list never guesses at what was done. The last row is When recording began, for writing older than the log.
- **The text then.** Beside the list, in Body prose, with a 2px `accent` hairline and a word on each paragraph the change touched: Changed, Added, Removed, Moved, Formatting changed, Accepted from AI text. Words that went are struck through and words that came are double underlined, so neither relies on colour. A sentence that was rewritten shows whole, old then new, instead of word by word. Text that was AI text then has the vermilion hairline.
- **Actions.** Restore this text is the one button. Undo or Redo, Go to the next change, Request and Conversation are text actions beside it. A paragraph's own actions wait behind its "…": Put back and Earlier wordings. Nothing asks first, because everything can be undone. An action is absent where the document says that already, and in Trash and read-only tabs, where Copy takes its place.
- **After an action.** The older text stays until the list has the new change, which is then the one shown, with Undo. Its heading takes focus.
- **Paragraph history.** One column of wordings, newest first, each with who, when and its own Put back, Copy and Request. The request opens in place in the context viewer.
- **Narrow panes.** Below 820px of pane the text takes the list's place, with All changes to go back. Focus follows into the text and returns to the row. Targets are 44px through 860px and on coarse pointers.

### Book and chapter sheets

A book opens `/book?id=…` and a chapter `/chapter?id=…`, with the complete durable ID in its tab key and query, including legacy escapes. Repeated titles remain separate sheets through Back, preview replacement, splits, renames and reload. Their tab breadcrumb names Manuscript. Each page uses the existing collection measure and a labelled serif title input, Synopsis, then a native Planning notes & details disclosure for Notes, Status and Word target. Books include Summary, Genre, Style & voice, Default tense, Default point of view and Calendar & era. Each optional field has its own Save and Discard; clearing titles shows the untitled fallback in navigation. Targets accept nonnegative whole numbers or blank. Reader fields are read-only and writing actions are absent.

Drafts belong to the world session, container kind, ID and field. Both panes share pending text, errors and saving state, including a newer edit during an older save. Editing keeps the preview; closing it keeps a World home return link. Departure, browser reload and version checkout guard unfinished fields. Only saved text survives reload. If a record disappears, its unavailable page offers the remaining input for copying and explicit discard.

Contents use the same active Manuscript projection as the rail: child chapters, empty chapters, and planned and written scenes retain their telling order and exact chapter.scene numbers. Direct book scenes keep their numbered runs. Removed scenes never supply a title, summary or link. Conflict fallback shows matching active scenes in manuscript order with a notice and no reconstructed headings. Try again reads both the story and the timeline, including after a failed first read.

Plan chapter and Plan scene open the sidebar form with the current parent selected. A missing parent appears as Unavailable book so the writer can explicitly choose No book or a replacement. Edit placement preserves its keyboard controls. An untouched title follows changes saved on the page. If both titles changed, the plan shows the newer saved title and keeps the typed one for the writer to revise or cancel.

Planning actions reveal and focus an unfinished form even after hiding the drawer or collapsing the rail. The form stays open across page visits. Save or cancel it before switching worlds or versions. Closing the browser tab or reloading requests a warning. Escape returns focus to the opener on desktop or to the container row in the open drawer. Start writing invokes the existing atomic first-prose command for that scene. Its existing document opens on repeat.

New scene sits alongside planning actions. It opens a kept prose tab in the invoking pane and selects the full title once. Returning to a scene or moving its editor across panes leaves the selection alone. The title and recovery actions have 44px minimum heights through 860px and on coarse pointers. A chapter adds at its own end, an empty chapter at its outline position, and a book directly after its last child. Outside a container, New scene continues the last saved scene’s grouping.

While creation is pending, disable repeat activation and keep the opener focusable. A failed write shows a dismissible error in the focused pane. A failure from the phone drawer closes it to reveal the notice unless the writer has moved on to another drawer control. If the scene is saved but cannot open, show the problem with Open saved scene and Dismiss in the focused pane. A writer who changed panes, visited another page or began editing another field sees the same offer without an error or a focus change. Dismiss leaves the saved scene in the manuscript.

The sidebar gives disclosure, title and Edit separate controls on one 32px row, or 44px through 860px and on coarse pointers. Long titles truncate to one line. The book and ordered-list icons distinguish book and chapter tabs. A missing record reads Missing book or Missing chapter. A blank title reads Untitled book or Untitled chapter. The chronology gutter keeps that same row centre, including after independent folds. Collection actions wrap and fields fill the pane through phone widths.

### Wiki folder sheets

A folder has its own `sheet:folder/<complete ID>` tab and `/folder?id=…` address. The query value encodes the complete stored ID, including legacy slashes, colons, Unicode and URL punctuation. The outer query still selects the world. Names are labels, so repeated names, renames and nested moves keep independent pages, saved panes and Back navigation. Existing article and inspector addresses stay unchanged. A deleted or missing folder keeps a return link to World home. Local deletion requires saving or discarding the folder’s edits first. World home lists unfinished folder edits by their original name even after the tab closes. If a folder disappears elsewhere, its link opens the remaining values for copying and offers Discard folder edits.

The page places the ancestor path above an editable title, description and optional default kind. It uses World home's guarded field model and Save/Discard controls: fields belong to record IDs across tabs and panes, keep newer typing during held saves, retain failed writes and block departure and version checkout until resolved. The browser asks before leaving with unsaved fields when it can. A reload restores saved values. After a successful write and a failed refresh, Try again clears only a matching saved value with no newer typing. Clearing a default inherits from the nearest parent or starter folder, falling back to Note; existing articles keep their kind.

Direct children appear as a quiet list, child folders first and articles in the same order as the Wiki tree. Article cards use authored summaries and exclude hidden articles. Notes remain private to their existing surfaces. An empty page explains how to begin. A failed bible refresh hides child links until a successful retry. World home offers top-level folder links.

New folder creates an Untitled folder at the chosen parent and opens a kept sheet with its title selected. The initiating pane owns a held creation. New article creates an untitled record at that folder with its inherited kind and opens a kept sheet with the title selected. Choose article kind offers each kind with optional placement, including an explicit Wiki root. Move folder, Delete folder and Reveal in Wiki open the existing tree controls and drawer. Sidebar titles remain drag sources, chevrons only disclose, and More keeps Rename, Move and Delete. On touch and through 860px, disclosure and page controls have 44px targets. Indentation uses 8px steps up to six levels, leaving room for the title beside the count and More. Cancelling a page action in the drawer returns focus to its folder row.

### Motion
Two durations and one ease: fade 140 ms for opacity (marks, cues, keys, notes, close buttons, the drawer, the Layers popover, the inline actions), draw 150 ms for background size and tick stroke, both on `cubic-bezier(0.16, 1, 0.3, 1)`. Nothing moves position. Under `prefers-reduced-motion` both durations are zero and the generating pulse stops. On the inspector, talk pages and the agent slip, folds open without animating their height (only their chevron turns, in the fade duration), new turns and tool calls fade in, and streamed text simply arrives; nothing scrolls the page on its own except to keep a running turn's end in view while the writer is already at the foot.

## Do's and Don'ts

### Do:
- **Do** keep every layer mark in the DOM and switch it with `data-layer-*` attributes on the sheet, changing only colour, background size and opacity.
- **Do** reserve vermilion (#e34b2f) for the AI segment plate and its caption.
- **Do** give each layer hue exactly one meaning, and pair every speaker tint with the speaker's name.
- **Do** set the writer's prose in Old Standard TT at 19px / 1.62 on a 620px measure, and all apparatus in Source Sans 3.
- **Do** attach notes to their words with a key letter and a gutter tick, and resolve them with one-click text actions.
- **Do** fade opacity in 140 ms and draw underlines and ticks left to right in 150 ms on `cubic-bezier(0.16, 1, 0.3, 1)`, and zero both under reduced motion.
- **Do** draw structure with 1px hairlines (`rule`, `rule-strong`) and tonal steps.
- **Do** give every topic one scope, show it at the topic's head, and keep its composer at the foot of its own sheet.
- **Do** set the bible, talk turns and the agent slip in Source Sans 3, signed by author lines, with story-time values in `time` and everything else neutral.
- **Do** open lenses, articles and Talk pages as sheets in tabs, in any pane, and attach the agent slip to the turn or block it explains.
- **Do** decide a pane's columns by the pane's width alone, and keep the gloss column reserved in a wide pane whether or not anything is in it.
- **Do** show the Story, the story trees and the World in the sidebar at once, as collapsible sections.
- **Do** put Generate next and Prompt at the caret, out of flow, and Talk on every page's head.
- **Do** show a count in persistent chrome only when it is not zero.

### Don't:
- **Don't** let a layer change weight, size, padding, border, display or position; it reflows the prose.
- **Don't** put gloss notes in cards, boxes or filled panels; they are keyed text in the margin.
- **Don't** slide, bounce or translate anything, including the narrow-screen sidebar drawer, a pane being split or closed, and the Layers popover.
- **Don't** use vermilion for errors, emphasis or brand; errors use warm amber with bone ink.
- **Don't** reuse a layer hue for an unrelated meaning.
- **Don't** add shadows beyond the overlay sidebar drawer.
- **Don't** build a global, docked or floating chat, a chat launcher, or a composer fixed to the viewport; conversation lives on scoped topic sheets. A story tree's field for ideas is a row in its page's list, and adds to the tree rather than holding a conversation.
- **Don't** set the bible in dashboard panels, cards or filled tiles, or dock it as a fixed inspector beside the manuscript; it is a sheet the writer may split beside a scene.
- **Don't** special-case a drawer or panel for the bible, Talk or chat; a second thing beside the manuscript is a pane.
- **Don't** bring the gloss column in or out when a layer or slip changes, or let an inline control take space in the prose.
- **Don't** print zero states in persistent chrome ("Nothing in the world inbox", "Context · 0 cards", a "0" badge).
- **Don't** switch the sidebar between Manuscript, World and Topics; Story, Story trees and World stack, and Talk is backstage.
- **Don't** colour a model's talk turn, a tool call or a contradiction with vermilion or a layer hue; sign a turn with its author line and set off model turns with a hairline.
- **Don't** give a kept contradiction error styling; it is story material.


### Starting an article

World home, Wiki, folder collections and Cast create a real record before opening its sheet. Cast creates a person; other default actions inherit the chosen folder’s nearest kind, or person at the generic entry point. Optional kind actions carry the chosen folder unless the writer explicitly picks root or another destination. Creation checks the current stored folder identity, so moves preserve placement and missing folders refuse it. Repeated titles keep distinct identities.

The new sheet’s title receives focus and selection once in the initiating pane. Enter commits the name. Leaving keeps the untitled article. When the writer leaves during creation or recovery, the app keeps them on their chosen page. Open saved article returns to the committed record. Visiting it normally clears the offer without selecting its title. Removing it clears the offer too.

After a failed refresh, repeating the same creation request retries the read. A different kind or destination starts a new article. If creation finished normally after the writer left, New article starts a separate record even while the previous offer is visible.

In the Wiki sidebar, New folder has its own row and the ten article kinds use two columns. Creating an article closes the phone drawer. Cancelling a choice keeps it open and returns focus to the local trigger. Kind choices, title and summary fields and actions have 44px targets through 860px and on coarse pointers.

Summary appears below the article title as an explicit Save and Discard field. Its session draft belongs to the article across panes and tabs; failed saves retain the input. Only summary changes, leaving notes and other metadata intact. Folder cards show the stored summary. World home links back to unfinished summaries after tabs close. An unavailable article presents unfinished text for copying and discarding. Unfinished summaries guard checkout, world departure and browser unload; reload restores saved values only. Prose still begins lazily with the existing single editor handoff and held-refresh ownership.
