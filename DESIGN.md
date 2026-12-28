---
name: Demiurge
description: An obsidian writing desk with bone ink. The manuscript is the page, and everything else stays quiet until it is wanted.
colors:
  rail: "#090a0d"
  ground: "#0e1015"
  field: "#12151d"
  raised: "#151821"
  popover: "#181c27"
  selected: "#1a1f2b"
  hover: "#1c202c"
  scrim: "rgb(4 5 8 / 0.72)"
  ink: "#f7f7f5"
  ink-2: "#b5bcc9"
  ink-3: "#848ea3"
  rule: "#232836"
  rule-strong: "#343c50"
  field-rule: "#5d667c"
  accent: "#fbbf24"
  tint: "rgb(251 191 36 / 0.11)"
  brass: "#eab354"
  good: "#6ee7b7"
  danger: "#f87171"
  danger-fill: "#b91c1c"
  warn: "#fcd34d"
  warn-fill: "#261f12"
  warn-rule: "#57441e"
  ai: "#ff7657"
  ai-wash: "rgb(255 118 87 / 0.08)"
  time: "#7dd3fc"
  time-band: "rgb(125 211 252 / 0.22)"
  arc: "#c084fc"
  subtext: "#f2cf3f"
  say-0: "#6fd0c4"
  say-1: "#ffa6a0"
  say-2: "#cfadf5"
  say-3: "#b9d67e"
  say-4: "#e3b48c"
  kind-person: "#6fd0c4"
  kind-organization: "#62bce8"
  kind-place: "#b8c95c"
  kind-culture: "#f08fc4"
  kind-magic: "#d070e0"
  kind-object: "#cfadf5"
  kind-history: "#b3a08c"
typography:
  display:
    fontFamily: "Literata Variable, Literata, Georgia, serif"
    fontSize: "40px"
    fontWeight: 500
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Literata Variable, Literata, Georgia, serif"
    fontSize: "30px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Literata Variable, Literata, Georgia, serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.7
  excerpt:
    fontFamily: "Literata Variable, Literata, Georgia, serif"
    fontSize: "15px" # italic
    fontWeight: 400
    lineHeight: 1.6
  talk:
    fontFamily: "Schibsted Grotesk Variable, Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  section-title:
    fontFamily: "Schibsted Grotesk Variable, Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.4
  apparatus:
    fontFamily: "Schibsted Grotesk Variable, Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "Schibsted Grotesk Variable, Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Schibsted Grotesk Variable, Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.4
  code:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
  tabular: # with font-variant-numeric: tabular-nums
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  small: "4px"
  control: "6px"
  large: "10px"
  dialog: "12px"
spacing:
  control: "32px"
  control-small: "28px"
  touch-target: "44px" # only with a coarse pointer
  rail-width: "272px"
  header-height: "44px" # the tab strip; 52px with a coarse pointer
  margin-width: "96px"
  prose-width: "640px"
  wide-width: "960px"
  gutter-width: "40px"
  gloss-width: "340px"
  page-top: "56px"
  paragraph: "20px"
components:
  button:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "4px 12px"
    typography: "{typography.control}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.rail}"
    rounded: "{rounded.control}"
    padding: "4px 12px"
  button-primary-hover:
    backgroundColor: "#ffffff"
    textColor: "{colors.rail}"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
  button-danger-solid:
    backgroundColor: "{colors.danger-fill}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
  icon-button:
    textColor: "{colors.ink-3}"
    rounded: "{rounded.control}"
    height: "28px"
  field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "4px 8px"
    typography: "{typography.apparatus}"
  bare-field:
    textColor: "{colors.ink-2}"
    padding: "4px 8px"
  segmented-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.ink}"
    rounded: "{rounded.small}"
  menu:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.ink}"
    rounded: "{rounded.large}"
    padding: "4px"
  dialog:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
  tab-active: # with a 2px accent line under it
    textColor: "{colors.ink}"
  sidebar-row:
    textColor: "{colors.ink-2}"
    height: "32px"
  sidebar-row-current:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
  sidebar-heading:
    textColor: "{colors.ink-3}"
    typography: "{typography.label}"
    height: "28px"
  sidebar-switch-selected:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.accent}"
    rounded: "{rounded.small}"
  page-title:
    textColor: "{colors.ink}"
    typography: "{typography.title}"
  ai-segment:
    backgroundColor: "{colors.ai-wash}"
    textColor: "{colors.ink}"
    padding: "0 16px 12px"
  ai-segment-caption:
    textColor: "{colors.ai}"
    typography: "{typography.label}"
  gloss-note:
    textColor: "{colors.ink-2}"
    typography: "{typography.apparatus}"
  slip:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.large}"
    padding: "8px 16px 16px"
  composer:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.large}"
    typography: "{typography.talk}"
  notice:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink-2}"
    padding: "8px 16px"
  notice-error:
    backgroundColor: "{colors.warn-fill}"
    textColor: "{colors.warn}"
    padding: "8px 16px"
---

# Design System: Demiurge

This file holds the rules for adding a page or a control that belongs in Demiurge, and the behaviour a change must keep. The tokens are in `app/src/app/styles.css` and the shared controls in `app/src/app/controls.css`. If this file and the code disagree about a value, the code is right.

## Overview

Demiurge is a place to write for hours, so the writer's words are the brightest and largest thing on screen. Around them is a near-black frame, one line of facts, and controls that appear when the pointer or focus reaches them.

- **The writer never loses their place.** The page may shift once, when the writer opens or closes the co-author, and the line they were reading is still in sight afterwards. Nothing else that opens may move the prose, and nothing moves it by itself.
- **One main thing on each screen.** A page has a title, one line of facts, its content, and at most one primary button. To make something stand out, quiet what is next to it first.
- **One way to do each thing.** A thing's actions are in one menu, reached from its row, from its page and by right-click. The writer learns it once.
- **Colour carries meaning.** The interface is neutral, so a hue always tells the writer something.
- **Actions stand where the thing ends.** What can be done with a text stands right under it, from its left edge: a paragraph at the caret, a selection, AI text, a story tree's page, a turn in a conversation.
- **Say only what helps.** Leave out text that explains the interface, zero counts, and lines saying that nothing is there. A count carries its unit (“28 words”), and a status shows only when it isn't the usual one.

### Adding a page

1. Wrap it in `.page-sheet`. Add `.page-sheet-wide` only when the page has columns to fill it. Every page then shares one left edge.
2. Put the title in `.page-head` as `.page-title`, then one `.page-meta` line. Nothing goes above the title.
3. Put the page's actions in a `MenuButton` ("⋯") at the right of the title. Show a button only for the main action.
4. Head each part with `.section-title`. Its "+" is an `.icon-button` at the right.
5. List things with `ObjectRow`, or `.rows` and `.row`, and take their actions from `useObjectMenu()`. End a list that can grow with an `AddRow`, which names what it adds. It acts at once when there is one thing to add, and opens a menu when there are more.
6. Write text the author owns in a `.bare-field`, and settings in a `.field`.
7. When there is nothing yet, show one short sentence and at most one action.
8. Add the page to `app/scripts/shots.ts`, build, and look at it on both screens it takes: a 3840 by 2160 window and the Fold's inner display (875 by 915, with touch).

## Colors

The palette is **Obsidian & Bone**: near-black surfaces in close steps, and bone ink. `app/src/app/contrast.test.ts` reads the colours from `styles.css`. It fails when an ink or a hue drops under 4.5:1 on any surface, or when a new colour isn't named in it.

### Surfaces and ink

| Token | Value | Use |
| --- | --- | --- |
| `--rail` | `#090a0d` | The frame: the sidebar, the tab strip, the co-author |
| `--ground` | `#0e1015` | The page |
| `--field` | `#12151d` | An input at rest |
| `--raised` | `#151821` | A control at rest, a sticky bar, the block a nested event opens into |
| `--popover` | `#181c27` | What floats: menus, popovers, toasts |
| `--selected` | `#1a1f2b` | A list's selected row, the chosen one of a few |
| `--hover` | `#1c202c` | Under the pointer |
| `--scrim` | `rgb(4 5 8 / 0.72)` | Over the page behind a dialog or the drawer |
| `--rule` | `#232836` | The hairline between regions and between rows |
| `--rule-strong` | `#343c50` | The edge of what floats, of a field in use and under a sticky bar |
| `--field-rule` | `#5d667c` | The edge of a switch and of a focused `select`, at 3:1 on the page |
| `--ink` | `#f7f7f5` | Writing, titles and what is current |
| `--ink-2` | `#b5bcc9` | Ordinary interface text |
| `--ink-3` | `#848ea3` | Metadata, icons, placeholders |

- **The page is lighter than its frame**, so the eye goes to it. The steps are too close to part two regions alone, so a 1px `rule` stands where one region of the window meets another: the sidebar, the tab strip, the co-author, a document's bar, a sticky bar.
- **Hairlines part regions and rows.** They never go round a row, a group or a note.
- **Inputs have no edge at rest.** `field` is enough to find one, and too little to notice it.
- **Don't dim ink.** `ink-3` is 4.94:1 on `hover`, so there is no room under it.
- The sidebar's current row is filled with `tint`, not `selected`.

### Hues

| Token | Value | Its one job |
| --- | --- | --- |
| `--accent` | `#fbbf24` | Where the writer is in the app: the current thing, focus, the caret |
| `--tint` | `rgb(251 191 36 / 0.11)` | `accent` as a fill |
| `--brass` | `#eab354` | The emblem, book and planning icons in the sidebar, drawings |
| `--time` | `#7dd3fc` | Story time |
| `--time-band` | `rgb(125 211 252 / 0.22)` | Story time behind the words |
| `--arc` | `#c084fc` | Etudes, the arcs of the story and its world |
| `--good` | `#6ee7b7` | A chosen answer, the tick when the writing is saved, and what someone gains |
| `--danger` | `#f87171` | An action that destroys, and what someone loses |
| `--danger-fill` | `#b91c1c` | The button that confirms a destructive action, with white text |
| `--warn` | `#fcd34d` | A failure, a refusal or a risk to the writing |
| `--warn-fill`, `--warn-rule` | `#261f12`, `#57441e` | A warning's background and its edge |
| `--ai` | `#ff7657` | Text the model wrote, waiting for the writer's judgement |
| `--ai-wash` | `rgb(255 118 87 / 0.08)` | The same, behind the words |
| `--subtext` | `#f2cf3f` | What is implied, told to the reader or kept from them |
| `--say-0` to `--say-4` | in `styles.css` | Speakers |
| `--kind-*` | in `styles.css` | Kinds of article |

- **`accent`** is the line under the current tab, the current scene's number, a drop line, the caret and the focus ring, and the small marks for what waits or is at work, such as the dot on a button. It never colours a paragraph or fills a button, because focus would stop standing out. Its one fill is `tint`, behind the sidebar's current row and the chosen half of its switch.
- **`time`** is a story date or a span wherever it appears, a beat's verb for the event it shows or a flashback, the place and progress in an article's Horizon Bar, and the control that opens the events nested in one.
- **`arc`** is an Etude's name or badge while it is active, the verbs that enter or resolve one, and a beat's verbs for what it plants, pays off, tests or relies on. An Etude never takes `accent`, which would say that it is the open one.
- **`good` and `danger`** colour the verb of a change in the story, as in "obtained" and "lost". The verb is always written, so the hue is never the only sign. The names after it stay in ordinary ink.
- **`danger` or `warn`.** What the writer is about to destroy is `danger`. What went wrong is `warn`: a save that failed, a value that was refused.
- **`ai`** is the segment in the prose, and the same draft in Write and in a comparison.
- **`say-0`** to **`say-4`** are given out in each scene in the order they first speak. The fifth and later speakers share `say-4`.
- **`kind-person`** to **`kind-history`** are taken from `kindHue(kind)` in `kind-hue.ts` and never by name. Species share the hue of cultures, natural laws that of magic, technology that of objects, and notes that of history, because more hues than seven can't be told apart. A person's and an object's are the same as two of the speakers', so never use both in one mark.

### Named rules

**The One Job Rule.** A hue means the same thing everywhere, and no two hues share a job. `accent` is for the app's own state and never for the story's. `arc`, `time`, `good` and `danger` say something about the story, or, for `danger`, that an action destroys. A new feature takes a neutral.

**The Vermilion Rule.** `ai` appears only on AI-made text offered for the manuscript. A request, a model's turn in a conversation and a story tree are not that, so they stay neutral. Errors use `warn`.

**The Paired Tint Rule.** A speaker's tint always comes with the speaker's name nearby, so colour is never the only sign of who is speaking. A kind's icon stands beside the article's name, which stays in ordinary ink, and the row's tooltip and description say the kind.

## Typography

There are two voices. **Literata** (`--font-prose`) sets what the writer wrote: prose, titles and quotations. **Schibsted Grotesk** (`--font-apparatus`) sets what the app says. A reader can tell the two apart without a label.

| Token | Size | Use |
| --- | --- | --- |
| `--text-xs` | 13px | Counts, metadata, speaker cues |
| `--text-sm` | 14px | The interface: rows, tabs, buttons, fields |
| `--text-base` | 15px | Reading text in the interface, section headings, quotations |
| `--text-md` | 17px | Dialog titles |
| `--text-prose` | 18px | The manuscript, at a line height of 1.7 |
| `--text-lg` | 20px | Small prose headings, a record whose title is a sentence |
| `--text-title` | 30px | A page's title, always Literata at weight 500 |
| `--text-display` | 40px | The world's name on Home, and nowhere else |

A window 2800px wide or more is a big screen at full size, seen from further off, so every size above is a step larger there (15px to 48px), and the controls, the sidebars and the page's widths grow with them. Take the tokens and it happens by itself.

- Use sentence case everywhere, badges and era names included: “Prime”, never “PRIME”. Don't use capitals or letter spacing for labels, because weight and colour already separate them.
- Interface weights are 400, 500 and 600. An open tab has the same weight as a closed one, so choosing it moves nothing.
- Numbers that line up use `font-variant-numeric: tabular-nums`, as `.count` does.
- `.tabular` sets figures in `--font-mono`, all of one width. It is for era dates (“14 BT”), worldline badges and meters, and nothing else, because a third face on ordinary text would blur the two voices. A story date is `.tabular.time`.
- The writer's `[[ notes ]]` are the one crossover: italic Schibsted at 15px inside the prose, because they are not part of the text. They look the same whether or not the Notes layer is on.

## Layout

Space comes from 2, 4, 8, 12, 16, 24, 32, 48 and 64. A gap from this list always looks deliberate next to another one.

The window is the sidebar (272px), one page and, when it is open, the [co-author](#the-co-author) (376px to 520px). Over the page is a tab strip (44px), and under it a foot for notices.

The app is made for two screens: a full 4K window (3840 by 2160 at 100%), and the Fold's inner display (875 by 971 less the browser's own bars, with touch), upright, on its side and with its keyboard open. Other sizes must work, and these two must look made for it.

- **Writing is in the middle.** Prose is 640px wide and centred, in a scene and in an article. Every other page is centred too, with its text from the left: 640px wide, or 960px where a page has columns. Every page starts 56px down. From 2800px it is 760px and 1200px wide, 80px down.
- **Fills hang outside the text edge.** A field's or a hovered row's padding goes into the margin, so words stay aligned whether or not a box shows.
- **The writing page** has the text in the middle, with what is planned in it above each part ([beats](#beats)), and what it is checked against on the right (notes, Details, an article). The left margin holds only what moves and folds a beat. The side columns share what the prose leaves, are kept when they are empty, and never move the text.
- **A bar along the foot** of a document holds what is about the whole of it. See [the bar and the right column](#the-bar-and-the-right-column).

**The page's own width decides its columns**, through container queries on `pane`. The window's width can't, because the sidebar takes a share that changes.

| Page width | What changes |
| --- | --- |
| 1080px and more | The right column on the writing page. A structured page may dock a `.side-panel` |
| Below 1080px | One column. Notes follow the prose, and what the bar opens is a sheet above it |
| Below 840px | A beat's grip and arrow stand before its sentence, because the margin has no room for them |
| Below 960px | A 24px margin |
| 720px and below | The tab strip's controls fold into one "⋯" |
| Below 480px | A beat has no grip, and its menu moves it |
| 540px and below | A 16px margin, one tab, and a list of the others |

**Structured pages** are the ones that aren't prose.

- **The World Timeline may dock a `.side-panel`** at the right for the event being edited, from 1080px. Below that, on the Fold too, the event opens as a page of its own. A page of 2120px has room for both, so the panel opens beside the list's column and moves nothing. A narrower one gives the panel a column of 400 to 560px, and the table then shows only When and Event.
- **An article has no sidebar inside it.** Its story runs down one column under a slim sticky Horizon Bar, which has the name, the era being read, a way to jump to another era and how far down the page is. The Fold beside the co-author leaves about 499px, and a second column there would cut both. The column is 780px wide, or 960px from 2800px, so that an event has its date beside it. The article's prose keeps the width prose has everywhere.

The window's width changes two things. At 1180px and below the sidebar is a drawer. The co-author is a column beside the page down to 700px, and covers the page below that.

### Tabs

One page shows at a time, and the tabs hold the others.

- **Preview tab.** One tab is in italics, and the next page opened replaces it. Double-clicking its title, pressing Enter on it, or working in the page keeps it.
- **Tabs move** by dragging, or with Alt+← and Alt+→. A tab's menu has Keep open and three ways to close.
- **Following references.** A click opens the page or selects its tab, and Back returns. ⌘-click, Ctrl-click or a middle click opens it in a tab behind the page, as a browser does.
- **One editor for each document.** Leaving a page puts its editor away. What was typed, a title on its way and work in the tools are kept, and coming back finds them.
- **Saved panes.** A layout saved when the app could split keeps all its tabs in one strip, left pane first, with the focused pane's tab active.

### Named rules

**The Kept Place Rule.** Prose moves only when the co-author opens or closes, and when a beat above it opens, folds or moves. In Text no beat ever moves it. A press in the prose or on a beat that closes or opens a header is let end first, and then the page scrolls by as much, so that what was pressed stays under the pointer. When the co-author opens, the page is scrolled so that the line being read is still in sight, and `bun run shots` measures that (`keepsLine`). A layer may change only colour, background size and opacity. Anything else that opens over or beside prose is out of the flow, and the room it needs is kept while it is closed.

**The One Page Rule.** The app shows one page at a time, so the writer has one place to look; reference material opens in a column beside it. The co-author is the one thing beside every page. Tasks that end, such as Find, Worldlines and Settings, are dialogs.

## Elevation & Depth

Depth comes from the surface steps, with a hairline where two regions meet. Only what floats has a shadow.

- `--shadow-popover` is for menus, popovers and toasts, with `popover` or `raised` fill and a `rule-strong` edge.
- `--shadow-dialog` is for dialogs, bottom sheets and the sidebar drawer. Dialogs dim the page with `scrim`.

Don't put a shadow on anything that sits in the page, because the shadow is what says "this will go away".

## Shapes

Corners are 4px inside another control, 6px on controls and rows (`--radius`), 10px on things that hold other things (`--radius-lg`), and 12px on dialogs. Buttons have no border, and a border on a rectangle therefore means a field in use or something floating. Separate list items with a hairline and groups with space, not with boxes.

Icons are Lucide at 16px with a 1.75 stroke. Each kind of thing has one icon, in `view-icons.tsx`, used in the sidebar, its tab and its menu. Each kind of article has its own as well, in the colour of its kind in the sidebar. Every sidebar row starts with its icon, or a scene with its number. Headings have none, except a book.

## Components

Use these before writing a rule, and don't restyle one inside an area. If a shared control is wrong, fix it for everyone in `controls.css`.

### Buttons

- `.button` is the ordinary action. `.button-ghost` is a lesser one, with no fill until hovered. `.button-small` is 28px, for dense rows.
- `.button-primary` is the page's main action, at most one on a screen.
- `.button-danger` starts something destructive and `.button-danger-solid` confirms it. Outside a confirmation, destructive actions belong in menus.
- `.icon-button` needs an `aria-label` and a `title`. `.text-action` is an action inside a sentence.
- A label says what happens in one or two words. A button is as wide as its label, and buttons that belong together go in `.actions`.

### Fields

- `.bare-field` is writing on the page: a title, a summary, notes. It has a fill under the pointer and while in use, never an edge, and its placeholder is its prompt.
- `.field` is a setting: a label above, the control, and an optional `.field-hint` below.
- `FieldProblem` goes right under a control whose value was refused, and `refused()` marks the control. Say it at the field, never at the end of the form.
- `Segmented` picks one of a few choices that fit side by side.
- A field never calls for attention. It is a quiet fill with no border. In use, the `accent` caret marks it and its edge firms up to `rule-strong`, never `accent`. A field for something optional, beside the text, has no fill either: only its placeholder shows.
- **Names and titles** save on Enter or on leaving. An empty name keeps the old one, and Escape restores it. A refused name stays in its field with the reason. Use `InlineRename` for a row and `useTitleKeys` for a page.
- **A record's text** (`RecordText`) also saves on Enter or on leaving. **Other page fields** (`PageFieldEditor`) show Save and Discard with the first edit.
- **Unsaved text is never dropped.** It survives closing the tab, a failed save and its record disappearing, until the writer saves or discards it. Home lists it under Unfinished, and leaving the world or switching worldlines waits for it.

### Menus

- `useMenu()` opens a menu under a button, and by right-click, the Menu key or Shift+F10. `MenuButton` is the "⋯". Shift+right-click and right-clicks in a field keep the browser's menu.
- `useObjectMenu()` in `object-menus.tsx` defines the actions of scenes, books, chapters, articles, folders, drafts, conversations and trees. Add an action there, so rows and pages both get it.
- Group items with `SEPARATOR` and put the destructive one last. Either every item has an icon or none does. An item that asks for something first ends in "…", as "Delete book…" does. A row's menu shows shortcuts and a page's doesn't, because they work on rows.
- A long choice, such as "Move to chapter", replaces the list in place, with a way back.
- In a read-only world, leave out what can't be done.

### Empty pages

A page with nothing on it is often the first the writer sees, so it is a picture and an invitation, not a list with nothing in it. An empty planning page has a night sky in the manner of Home's, with a drawing of its own subject (`empty-sky.tsx`), then its name, one sentence saying what it is for, and the way to begin. They stand in the middle of the page. A new planning page needs a drawing of its own.

### Rows

A row's name opens it. The "⋯" appears on hover and focus, and always with a coarse pointer. Don't put pencils or words such as "Edit" on every row, because they make the list hard to read. In the lists that use `useRow`, F2 renames, Delete removes and Alt+↑ or Alt+↓ moves.

### Dialogs and confirmations

Use `Dialog` for a new one. It is 560px wide, or 720px with `wide`. Escape and the close button dismiss it, and focus returns to what opened it. Mark it `easy`, so that a press outside closes it too, only when it holds nothing unsaved.

Prefer Undo to a question. Ask only when an action takes something the writer may not have in mind, and say what will happen to it.

### Notices and toasts

- A `.notice` stands at the foot of the page, so it doesn't push the page down. Failures and storage warnings use the `warn` colours and offer the way out. The warning that the browser may remove a world can be dismissed for good, and the world's row in Settings, Worlds goes on saying it.
- A toast stands in one place on every page: the middle of the foot, above the bar a document has there. That goes for a move, a removed beat, a deleted story tree page and what an edit on a World page left behind. It never covers the sidebar.
- A toast answers a move or a removal with one Undo. Only the newest shows. A move's leaves after 8 seconds unless the pointer or focus is on it, and a removal's stays until it is dismissed or replaced.
- An error says what happened and what to do, next to what failed. It never clears what the writer typed.

### Layers

Layers mark what the world knows about a scene: speakers, story time, subtext, world and notes. The "Layers" button in the tab strip opens a popover of switches, and `L` opens it when the writer isn't typing. Subtext is turned on for one scene at a time, because its guesses are not yet known to be accurate.

- Every mark is always in the page. A `data-layer-*` attribute on the sheet shows it. A speaker's name stands in the gap above what they say, a time phrase has a band behind its lower half, an implied passage has dots under it, and a name has a line in the colour of its kind. A scene shown with its beats has the names' lines without the layer, and pressing a name opens its article on the right.
- **Gloss notes** are lettered. A small letter follows the words, and the note stands level with them in the notes column, joined by a line in the gutter. They have no boxes, so they read as notes on the text.
- **AI-made text** has a faint wash and a vermilion left edge, and a foot under the words with Accept, Regenerate, Request and the model's name. The foot stays in sight while a long text runs off the page. It reaches 16px past the prose on both sides and takes no room above it, so its words stay where they are when it is accepted.
  - Once a place has more than one result, "Version 2 of 3" stands between two arrows after Regenerate, in neutral ink, because it says which text this is and not who wrote it. At either end the arrow is `aria-disabled`, so it keeps focus.
  - Each version is a block of its own. After an arrow or Regenerate, focus goes to the same action on the text that took its place, unless it has moved elsewhere. While the new text is written, focus is on the foot, one Tab before Stop.
  - Accept puts the caret after the accepted words, and a notice says where the other versions are: with the beat they are drafts of, or under Earlier versions. None of them is offered as the original, since none is the writer's.
  - Under the beat it is for, it has the edge alone, because a scene drafted throughout would be all wash. Its actions stand in the gap under it while the pointer or the caret is in it.
- **The agent's mark** (`agent-mark-view.tsx`) is a 2px `ink-3` rule in the margin beside a paragraph an agent wrote or changed. The text is the writer's manuscript, changed because they asked, so it takes no vermilion. It goes when the paragraph is edited, the change is undone or it is dismissed.
  - Pressing it opens a card with what was asked, "Open the request" and "Dismiss". Below 960px there is no margin to press, so the words "Agent’s edit" stand in the gap above the paragraph.
  - The marks are one tab stop before the prose. ↑ and ↓ move between them, and dismissing one moves focus to the next. A read-only tab shows them without Dismiss.

### References

A `.ref` is ink with a quiet underline. Use it for a link to a record in text. A name in a list is a plain link, because the row already says that it opens. Never show a record's ID.

### Beats

A beat is one sentence saying what happens. Its text is a draft of it, so the plan is what the writer keeps and the prose can be tried again (`beats.tsx`).

- **A beat is a header above its text**, on the text's own edge, at every width. One without text stands where its text will go, over "Not written yet. Type here, or draft it." Pressing that puts the caret in an empty line right there, and the words stay behind it until something is typed.
- **The headers are not in the editor.** They are drawn over room that the paragraphs keep as margin, so the caret, Backspace, a selection, copying and a phone's keyboard meet only the text, exactly as with the headers hidden. `bun run check:beats` presses the same keys with and without them and compares.
- **Whatever lies over the prose moves with it, in the same frame**: headers, notes, agents' marks, the caret's actions, the selection's toolbar. Each is placed with `useProseMoves` (`prose-moves.ts`), which follows the size of the sheet and the prose. Code that moves paragraphs without changing either size calls `proseMoved`. A new overlay uses the same hook, and `bun run check:beats` finds one that covers words or stands away from its paragraph.
- At rest a beat is its sentence, in `ink-3`, and what it links. A beat whose text has the caret is amber, unless another's header is in use: only one ever looks active. The one in use also shows the rest: Keep hidden (what the reader mustn't learn yet), the switch between drafts, and "Ask for another draft…", where the writer says what to do differently.
- **What it links** stands under the sentence, verb first: Shows, Reveals, Hints at, Holds back, Plants, Pays off, Tests, Relies on. Only the verb has a hue, and the name opens the record. In use, each has a way to unlink, and "+" opens a picker: how, then a search over the story's records. Unlinking can be undone from the notice.
- **It folds.** The arrow hides a beat's text and leaves its sentence and word count. The paragraphs stay in the document and only CSS hides them. A fold is kept for the world, and holds only for the text it was made over, so anything that changes the text opens it: Undo, the co-author, another device. Folding lets go of a caret inside. A caret or a selection that gets into folded text opens it, except that ← and → step over it, and Ctrl or ⌘+F opens every fold, because the browser's Find can't see hidden text.
- **It moves** by its grip, with the mouse or with a finger that rests on it for a quarter of a second first, by ↑ and ↓ on the grip, or by Alt+↑ and Alt+↓. An amber line shows where it would go, the page scrolls near its edges, and Escape gives up. A beat takes its paragraphs along. A quick swipe that begins on a grip scrolls the page. Every move is one step of Ctrl+Z and Redo. A notice offers Undo for 8 seconds, since the Fold has no Ctrl+Z.
- With a mouse, the grip, the arrow and the menu show on hover and in use. A folded beat's arrow, and with touch all of them, always show.
- Draft is offered only while a beat has no text. After that, Regenerate under the AI text writes another, for the beat as it is now. Text that is accepted or the writer's own has no Regenerate, so a new draft of it is asked for in words.
- **Drafting** puts the text in the page at once. A new draft replaces the text when it is complete, and the old text stays one press of ‹ away. A draft that fails or is stopped changes nothing. One that finishes after its beat was changed is kept on the beat, with Use it.
- **Changing a beat that has text changes the text to match**, as soon as the beat is left. The model is asked to change as little as it can, and only this beat's text can change. The beat then says "The text was changed to match", with Put it back and Keep. Text that still fits is left alone.
- A beat says "The text may not match this now", with Change it to match and It's fine, when nothing was changed for it: it was moved, no model is set, the model failed, its change was put back, or its text has something a model can't give back whole, such as a heading. The warning goes with the version of the text on the page, so Undo and the drafts' arrows bring it back or take it away. A change nobody asked for never leaves an error to dismiss.
- **Changing a beat's text by hand changes the beat to match**, once the caret leaves that text, and also with the beats hidden. The model says whether the beat still tells what happens. If it does, nothing shows. If not, the beat says "Updated", with Put it back and Keep in the row its controls have, so the text doesn't move under the writer. New punctuation or capitals ask nothing, and a failure says nothing: it is asked again the next time. Every beat whose text changed is asked about, also one the caret was never in, as after Undo or a cut across two beats. Something kept hidden that the text now gives away is taken off the beat.
- Whatever the writer touched last stays as it is, and the other side moves.
- Enter adds the next beat, Ctrl or ⌘+Enter drafts a beat that has no text, Alt+↑ or Alt+↓ moves the beat with its text, Escape puts the sentence back, and Backspace in an empty one removes it. "+ Beat here" starts one at the paragraph under the pointer, and Beat in the selection's toolbar does the same.
- **Every change to a beat is one step of Ctrl+Z and Redo, in turn with the typing**: adding, removing, rewording, moving, linking, It's fine and the rest. A command that changes beats pushes its step before it saves (`pushBeats`), so Ctrl+Z never takes the typing before it. It works from a header, and with the focus on nothing. What the app marks by itself is no step.
- The link picker lists facts first, then every other record, with a button for each kind there is.
- "Suggest beats" reads a scene written without any. Nothing is saved until Keep.
- The bar's **Beats, Both and Text** choose what the page shows. Beats is a list of cards to put in order, with every text folded away, and one opens in place until the page is reloaded. A caret put in text of no beat brings back Both, because that text has no card. Text is the prose alone, without the names' lines, and nothing of the beats is on the page.
- Only scenes have beats. An article is one text.

### The end of a scene

Under its text and its beats, a scene says where the story goes from there (`next-scene.tsx`). It is one place, on the text's own edges, and it shows one of two things.

- **A scene with another after it** ends with one row: "Next" and that scene's title.
- **The last scene** ends with **What happens next**, the list a [story tree's](#story-trees) page has: a field, "Suggest" for five ideas, [Simulate](#simulate), and each idea as one row. Pressing a row, or Enter in the field, adds the scene and writes it at once, with Undo in the corner. A row's pencil puts its words in the field instead. It goes once the writer has typed a plan of their own, which it would replace.
- **The field grows into a plan** and has no other mode. The first line says what happens and each further line is a beat (Shift+Enter, or Enter on touch). The people its words name stand under it as buttons that take them out, and a menu adds others and what an earlier scene set up. None of this shows until something is typed. "Only add" makes the scene and leaves the writing.
- An idea is never saved, and never said to be a problem the story has. What is left hanging is material the model gets, not a list the writer sees.
- Nothing is shown while the text is still arriving, or on a last scene with no text.
- A title that says what happens is a sentence, so the page's title wraps and is never cut off. The tab and the sidebar cut it.

### Simulate

`simulation.tsx` and `simulation.css`, over the pure `simulation-plan.ts` and `simulation-words.ts` ([Simulation](docs/rebuild/simulation.md)). It opens at the foot of the scene, in the page's own flow and under all that is there, so it moves neither the prose nor a beat. Simulate in What happens next is about the scene to come, and Simulate in the bar is about this one. One is open at a time.

- **Two sides, told apart before a word is read.** Characters has who is there and "What they all see and hear". Director stands under it behind a dashed edge, on `raised`, with a crossed-out eye and "Secret from the characters". Neither has a line that explains it. Never put the two fields side by side or under one heading.
- **When it opens** is asked only where the story doesn't say: for the next scene, and for a scene that has no place, which "Place the scene" gives it. No event is chosen in advance, because a guess could give a character the future.
- **Run is Stop while it runs**, one button in one place, so the focus stays on it. While something is missing it is not greyed out, since a finger finds no tooltip: pressing it goes to the first thing it needs and marks what is missing in `warn`. It sticks to the foot of the window with Regenerate Director, however long the moves are and also over a phone's keyboard. A line beside it says how many have answered.
- **What came of it** is in the order a writer asks: the Director's summary, what changed with its Undo, the moves, changes upstream, and what was left out. A move is one line that opens to all of it, under Wants, Does, Says or thinks, Why and Would act otherwise if. Each call has "What was sent".
- **Nothing is offered for approval.** The beats are in the scene when the run ends and are edited there. The strip has no copy of them to edit.
- **A change upstream** says what it adds, resolves and moves in sentences, by the names of things. Make this change turns into the change, with its Undo. One that couldn't be checked says why and has no button.
- What fails has the warning icon and a sentence, in the place where its answer would be.

### The bar and the right column

- At the left are whether the writing is saved, as one mark, and its word count. A failed save is said in words. At the right are Check scene, Details, [Simulate](#simulate) and [History](#history). An article's bar has only History, because its details are on its page. Earlier versions is there while some passage has any that no beat's arrows on the page can reach, and Write while it holds unfinished work.
- One thing is open on the right at a time, and it covers the notes. A dot means work is waiting in it, and closing it keeps that work. See [document work](docs/rebuild/document-work.md).
- An article opened from its name in the text shows its kind, its summary or first paragraph, its facts and its scenes. It is changed on its own page.
- **Details** (`scene-details.tsx`) is all the story holds about a scene: its summary and viewpoint, the articles it is linked to and those its text mentions, its events, facts and other records, what it cites, its gaps, and "The story so far". A tab that can only read has it too. A written scene has no page besides its text: an address of its record opens the text with Details beside it. Only a planned scene, or one whose text is gone, has these on a page of its own, and every link to the scene leads there. The title of Details stays while the rest scrolls.
- An article's page shows all it is linked to. In the manuscript lists its scenes; "+" links one, and a row's menu unlinks it. After it are the articles its text mentions and what it cites. Citations shows once there is one. Citing selected words opens the form there, scrolled into reach.

### Inline Generate, Write and Prompt

"Generate next", "Write…" and "Prompt" appear in the gap under the caret's paragraph, at its left edge or after the next speaker's cue, once it has rested for 600ms. They hide while the writer types, selects or generates. Generation starts where the text will go, so there is no button for it in the tab strip.

- ⌘↵ or Ctrl+Enter generates at once. Write opens Write & revise on the right. Prompt opens the [request slip](#agent-slip) first. With no model, both lead to Settings.
- Selecting prose shows a toolbar right under it with Discuss, Rewrite, Beat and Cite. An article's has Rewrite and Cite. It goes above only where the page ends. It waits until the pointer is released.
- **A comparison** (`text-comparison.tsx`) shows both versions whole, one above the other. Removals are struck through and additions double-underlined, with a list in words for screen readers. A stale draft can be copied or discarded but not used.

### Sidebar

The sidebar shows one half of the world at a time, so a name has the width and the list has the height. ⌘B or its button hides it. As a drawer, the backdrop, Escape or following a link closes it.

- **Head:** the emblem, then the world's name in the prose face, which opens a menu of the other worlds. Beside it are Find and the button that hides the sidebar.
- **The switch** under it is a `Segmented` choice between Manuscript and World, kept for each world. Opening a page switches to the half it lives in and shows its row, once each time the writer comes to it (`rail-place.ts`). After that, the half they choose by hand stays until they open another page. Home, Trash and History are in neither half and change nothing, and neither does the tab left when another closes, so deleting scenes down the list never swaps the list.
- **Manuscript** has books and chapters as headings, then loose Drafts, then Story trees. A single book is a heading like any other, so its menu stays in reach.
- **World** has each top folder as a heading, then articles in no folder. The starter folders that nobody has used wait under one folded heading, Empty folders. A folder the writer made, renamed or described always shows.
- **Rows** are 32px high and 44px with a coarse pointer. What a heading holds stands flush under it: nothing indents except a folder inside a folder, so names aren't cut off. A row that comes after a chapter but isn't in it has a gap before it. A scene shows its number, an article its kind's icon in the kind's hue, and a folded heading its count. A scene not written yet is quieter.
- **The last row** of each half adds to it. In World, dropping a row there takes it out of its folder.
- **Lenses** are the half's planning pages, in sight under the scroll: Scene order, Open questions and Scratchpad, or Timeline, Etudes, Continuity and World rules. Only what waits for an answer is counted: open questions, and on Continuity its contradictions with what the world's rules last found. The count never waits for a run of the rules.
- **Foot:** one row of icons for Home, Worldlines, Trash and Settings, and how sync is going for a world that syncs. Sync counts only what waits to be settled. A line above them says that a demo isn't saved, or which worldline is being written when it isn't Prime.
- **Creating** a book, chapter or folder starts with its name open for typing. No forms open in the sidebar.
- **Moving** works by dragging, by the menu, and with Alt+↑ or Alt+↓, which crosses into the next chapter at an edge.
- **Undo** has one stack for moves, filing and removals. Ctrl or ⌘+Z in the sidebar reaches the older ones.
- **Removing:** scenes, articles, drafts and trees go to Trash at once. Deleting a book, chapter or folder moves what it holds up one level, and asks first only when it holds something.
- **Keyboard:** each tree is one tab stop. ↑ and ↓ walk it, ← and → fold and unfold, Enter opens, ⌘Enter opens in a tab behind the page, and typing jumps to a name.

Scene numbers are the same in the sidebar, tabs, pages and Scene order, and count planned scenes and empty chapters. See [manuscript containers](docs/rebuild/manuscript-containers.md).

### Home

Home shows the world's name and summary, and one primary button that continues the last scene, or starts one. Below are unfinished edits, recent writing and proposed story changes, each only when there is something to list. Premise and craft notes are under Details. The writer can start without setting up a model. Download manuscript is in the "⋯" menu; it gives no file rather than a partial one, and names what to fix ([contract](docs/rebuild/manuscript-download.md)).

### Books, chapters, folders and articles

- A book or chapter shows its synopsis and contents, and a folder its description and contents. Settings that most writers leave alone are folded or in the "⋯" menu.
- **A folder's page is an index.** Each row has the kind's icon, the name, and what the thing is about: an article's summary, or what a person wants while they have none, and a folder's description, or who is in it. At the end is how many scenes or things there are. From 900px the names are one column and what they are about is another, so either can be run through with the eye.
- **The People folder also has the motivations no single article has room for:** two that are at odds, side by side, and those that are nobody's yet. A world without that folder has them on Home. There is no page that lists everyone a second time.
- **An article reads down one column** (`article-page.tsx`, `dossier.css`): its name, kind and other names, its summary, its text, its events era by era, then what else the story holds about it. Until there is a text, the notes are the text: they show as prose, and the first edit makes them one and clears them, with nothing to press. Notes beside a text have a part of their own. A tab that can't write shows them in the text's place. Parts are headings and hairline rows, never boxes. A "+" on a heading adds to that part. A part with nothing in it isn't shown, and one row at the end, Add to the story, offers those.
- **The Horizon Bar** (`horizon-bar.tsx`) says in `time` the date of the event being read, or the article's first and last dates at the top. Where the eras don't fit beside it they scroll sideways inside the bar, and fade at the edge where they run on. An article with no events has only its name there.
- **What an event changed is said verb first** (`predicates.tsx`, over `story/event-changes.ts`), in one line under it, from the side of the article being read: “obtained Brass Astrolabe”, “joined Harbor Survey”, “relocated to The Outer Light”, “learned …”, “pursuing …”, “wounded”, “entered The Quiet Subsidence”. A tie reads from the end it is read on: Corin “mentors Mara Vance”, and Mara is “mentored by Corin Hale”. The verb is at weight 600 in its hue, `good`, `danger`, `time`, `arc` or else `ink-3`, and what it names is in `ink`. There are never keys with values, such as “Holding: …”, nor a span such as “from X until Y”: a thing that ends is a verb at the event where it ends. A new holder's gain is the last one's loss only where the order of events is known.
- **What held before any event** is the part At the start, in the same words, and a tie that turns at no event is under Relationships.
- **An event in an article** has its date at the left and, under it, the events nested in it, which open in place on `raised`. They are open at once when one of them names the article. A nested event with its parent's date says only what is finer, such as the day. Events with no date come last, under Unplaced.
- A new scene or article is saved first, then opens with its title selected. If the writer has gone elsewhere meanwhile, offer the new page and don't take them to it.
- Opening a planned scene or an article writes nothing. The document is created by Start writing, or by the first words of an article.
- The scene count and word count are in the page's one meta line. Say so when a count is approximate or some writing can't be read, and don't show a number that may be wrong.

### World Inspector

The Planning pages and the page of each record use `PlanningPage` and the shared rows. They show the story bible as lists to read, not as a dashboard. See [the plain page rules](#the-plain-page).

- A planning page has a title, one line of counts and rows. An empty one has a drawing, one sentence and the first useful action.
- **Direct edits** are the changes where a click is quicker than asking the agent: choosing or ruling out an answer, reordering scenes, setting a value, rewriting a fact or a note. Each one runs the same story command as the agent's tool.
- **The result** appears in a card at the foot of the page, so the rows being worked on don't move. It says what was done and which records or scenes may still say the old thing. It leaves by itself only when there is nothing to follow up.
- **Gaps and contradictions are story material, not errors.** They have no warning colour. A gap can be left on purpose, with a reason.
- Use the writer's words from `story-words.ts`, not the story model's terms.

### The World Timeline

`planning-timeline.tsx` and `timeline.css`, over the pure `timeline-model.ts`. It lists what happened by era, each era with its name in the prose face and the years its events cover.

- **An event is in the era of its own date.** One with no date is under Unplaced, even with dated events inside it. A world with no eras has one list and no heading, and dates that no era counts are under Outside the eras.
- **An event inside one of another group is mentioned under its own era or Unplaced too**, such as a day in 12 BT of a war with no date, or a day still to be dated of a war that has its years. The mention is quieter than a row: its date if it has one, its name and what it is inside. Pressing it opens the way to the event's one row, where it is read and changed. An event with something above it in the same group needs none.
- **The spine** is the view on every screen. Dates stand in one column at the left, in `.tabular.time`, however deep the event. An event with others inside it says “3 nested”, and opens in place along a 1px `--rule-strong` line. What is open is kept for each world.
- **The table** lists every event on a line of its own, nested ones too, with what it is part of. It leaves out a column nobody has filled in. The switch to it exists only from 1080px (`usePageAtLeast`), so a narrower page has nothing to scroll sideways.
- **The date is the control.** Pressing it opens a form under the row, for a year in an era or for what it comes before or after. When a new date takes the row to another era, focus stays where it was, so the next undated event is at hand.
- **Order is dragged**, moved with Alt and the arrow keys, or chosen in the row's menu. A row moves only among those it stands with. A move says what the row is now between and nothing about any other two rows, and takes back only what was set between it and the rows beside it, before or after the move. A place that its date, a set gap or an order set with a row further off rules out is refused, naming what stands in the way. Where nothing is known, rows stand by date, cause and name, and a moved row beside the one it was put next to.
- **Eras…** edits the eras together in one dialog. It changes how years are written and grouped, and never a date. A date form open meanwhile shows its date in the new years, and one with a date typed in it says what that date has become before it saves.
- **Two devices can put two events inside each other.** The list cuts the loop, shows each event once, and says so above the first era with one action that settles it.
- **An Etude narrows it.** The choice at the head lists every Etude, in `arc` while one is chosen, and the count says “3 of 18 events”. The era headings stay. Events stand in one flat list, each saying what it is part of, in the spine and the table alike, and none is added or moved until all are shown again, since a move would go past events out of sight. A world with no Etudes, or with no events, has no such choice, and an Etude chosen earlier is let go of there, so that the first event can be added and shows.
- **Pressing an event** opens it in the panel, and its row stays marked in `--selected`. The panel is kept for each world. Escape or × closes it and goes back to the row. ⌘-click or Ctrl-click still opens the event's page in a tab behind.

### Etudes

`planning-etudes.tsx` and `etudes.css`, over the pure `etudes-model.ts`. It lists the arcs of the world and of the story, one entry after another down the page.

- **An entry** has its title in the prose face, then one line with how it stands, its scope and its span: events with their dates for a World Etude, the first and last linked scene for a Story one. The scope alone decides which. A World Etude made a Story one keeps its two events unseen, for when it is made a World one again. Under it are its links by kind, each with its own + and ×. A kind with no links isn't shown, and Add to the Etude offers those.
- **How it stands is worked out** at the moment chosen under “As of”, and never set: active, dormant, ended, or unclear where the order of events doesn't say. Only an active one is in `arc`, with the word beside it.
- **Two filters**, scope and state, show the matching entries.
- **At the end are the motivations an Etude could be made of:** those at odds, side by side, and those that are nobody's yet.

### World rules

`rules-page.tsx`, `rule-code.tsx` and `rules.css`. It lists the laws this world has of its own, each a function that finds where the story breaks it ([world rules](docs/rebuild/world-rules.md)).

- **A row** has the rule's name, how it stands and when that was found, its switch and its "⋯". The whole row opens it. One is open at a time, which is kept for each world, and an open one's name is written where it stands.
- **How it stands** always has an icon and a word: Running, Passing, 7 findings, Not run yet or Off in ink, and a failure in `warn`, such as Can't be read or Took too long. Only a run it passed is Passing. One whose code was changed since is Not run yet.
- **The code** is plain text in `--font-mono` on `--field`, as wide as the page, and wraps. It saves when the writer leaves it, as the text of every record does, and Run saves it first. Enter keeps the indent, Tab and Shift+Tab move lines, Ctrl or ⌘+Enter runs, and Escape goes on to Run. Unlike elsewhere Escape keeps the words, since a page of code is too much to throw away with one key.
- **Run** stands at the foot of the code with how the rule stands, and sticks to the window's edge while the code is longer. With a phone's keyboard open the code and Run are both in sight. What it found is under it, and a failure comes into sight. A failure's line is a button that goes there. Switching a rule off takes away what it found. Run still tries one that is off.
- **Every change lands at once** with the toast and Undo of every other action: adding, a switch, words, code and removing. Nothing asks first.
- **Add rule** offers a blank one and the starters. These are the manual: the page explains nothing.

### Continuity

`planning-continuity.tsx`, at the address `contradictions`, which it had when it held those alone. The contradictions every world is checked for are there at once. Under them is what this world's rules found, when their run is over.

- **World rules** has the time of the run, Run again, the rules that failed by name and why, then the findings. Each finding names its rule, which opens its code, and what it is about, which opens there. What is gone is said to be removed and is no link. Findings have no warning colour, since they are material too. A rule that failed has it.
- **Names in a finding** are links in a line of words, each 44px high with a coarse pointer.
- **Long lists come in parts** of 30, and a finding with many links shows eight.
- **Pacing** is folded away at the end, under its name alone. Open, it states what `story/pacing.ts` noticed, each with its scenes. It isn't counted anywhere, and with nothing to say it isn't there.

### The event editor

`event-editor.tsx` and `event-editor.css`, over the pure `event-model.ts` and `story/event-changes.ts`. It is one editor in two places: the panel beside the Timeline (`EventPanel`) and the event's own page (`EventPage`). What is typed and not saved belongs to the event, so it is there in either.

- **Everything is changed where it stands.** The title, the summary, a role and an account are words on the page that save when the writer leaves them. When it happens opens the Timeline's own date form. What it is part of is a choice, which leaves out the event itself and everything inside it.
- **What it has none of isn't shown.** One “Add to the event” at the end offers a participant, a cause, an effect, an account, a scene or an Etude. Once there is one, the list has its own +.
- **What changes here** is worked out and never typed: who joined or left a group, which ties began or ended, who obtained or lost a thing, where someone went and what became of them, who learned or began to believe something, whose motivation began or turned, what a quantity became, and which Etudes it enters or resolves. Each reads as a sentence, with its verb as in an article: “Senna Varr **obtained** The gate key”. A new kind of record that turns at events adds a source to `event-changes.ts`, and the page needs nothing else.
- **Linked from** has what else names the event, such as a fact or an open question about it. What the page has said already isn't there again. Every record's page calls its two lists Linked to and Linked from.
- **An event nothing names is no gap.** Most of a world's past happens in no scene.

### The co-author

One sidebar at the right, beside every page (`co-author-view.tsx`, `co-author.css`). The writer asks there, or says what to change, and goes on writing. A conversation is always about something, and what it is about decides what the model reads, so the message box names it. See [talk pages](docs/rebuild/talk-pages.md). The interface says conversation, never discussion, chat or topic; the action that starts one about a thing is Discuss.

- **Its place.** It is a column of the frame on the sidebar's own dark (`rail`), with one line for an edge. It isn't a card, and nothing in it is boxed but the message box and what the writer said. It opens from the right end of the tab strip and with ⌘J or Ctrl+J, and remembers whether it was open and which conversation was active across pages and reloads. With none active, it opens the latest open conversation about this page, including one with a message about it. Otherwise a new conversation is ready, following the page.
- **Its head** has three controls: all conversations, a new one, and close. A dot on the first says that a model raised something, and the button that opens the co-author carries the same dot. It is no number, because the number beside Discuss counts something else. In a window under 600px high, as with a phone's keyboard open, the head of the conversation takes the place of this one: the way back, which then carries the dot, a title of one line that ends in "…", its "⋯", and close. With no model and no conversation there is only close.
- **The message box** (`ComposerBox`) names what the message is about, in the corner where the writer's eye is when they send. The name is what keeps a message from going out about the wrong thing, so it is never cut for a control: where the box is under 480px wide it has a row of its own.
  - At 480px and above, the active model appears beside the subject. Below 480px the message box’s “⋯” opens the same choices. Choosing a model edits the next request for this conversation. What is sent shows the edit and lets the writer change its scope.
  - **Following** is the usual state. The name is the open page's, and changes with it. × takes the page off, so the message is about the whole world, and Add this page puts it back.
  - **Pinned** stays on one thing whatever page is open. The pin is filled, in `accent`. Pressing it goes back to following, and × takes the name off as it does from a page. The whole world has no pin, since it is the same on every page. Discuss opens a new conversation pinned to where it was pressed.
  - The Scratchpad's text goes only with a message whose box names the Scratchpad.
  - Ctrl or ⌘+Enter sends. What is typed is kept across pages, and leaving the world warns about it. What is sent opens from the box ([agent slip](#agent-slip)), by a button with its words. Tool schemas folds up the exact JSON array and counts its characters, brackets and commas included.
  - Without a model there is no box. A sentence and one ordinary button, Set up a model, stand in its place. What was typed or edited before the model was removed keeps its box under them, so it can be read, cleared or discarded.
- **The list** opens from All conversations. Press it again to return to the active conversation. The message box stays at the foot, ready to start a new one. Unfinished comes first and lists every conversation with a message not sent, an edit to what is sent or a name that was refused, and each row says which. Leaving the world waits for exactly these, so nothing can hold the writer there without being in the list. Then come the conversations about this page, then the rest, then a fold of those resolved and archived, each with the last one written in first. A row has a title, and under it what it is about unless its heading says so, and a date. While the co-author works in one, its row says what it is doing. A dot in the margin marks one a model raised.
- **A conversation** has a way back, its title and its "⋯". The box is at its foot, under a rule that the messages scroll away behind. The messages begin under the head and grow down, so opening one from the list keeps the eye where it is. The writer's words are in a raised block with a chip for what they were about, shown when that changed. The model's are plain on the ground. There are no avatars, alternating sides or typing dots. The time is under the last answer, and under one that came more than an hour after the one before; pointing at the foot of any answer shows it. What was sent is there too, underlined as an action.
- **Starting one.** The first message names it, so nothing asks for a title. A resolved conversation shows Reopen in place of the box, and says so if something in it is unfinished, as when another device closed it.
- **While it works,** one line under its turn says what it is doing in the writer's words and by name, "Adding Orrin Pell and 3 more", with Stop as a button at its end (`agent/doing.ts`). With the turn out of sight it sticks to the edge above the box. It is worded to fit and is never cut. A light in `accent` runs along the rule over it, and with reduced motion the rule is lit and still. What it looked at gathers in one quiet line over its answer. Never show a tool's name, an ID or a field's name. A message sent now joins the turn. The writer's page stays theirs to write in.
- **What a turn changed** (`run-change.tsx`) stands under it, parted from the answer by a rule. Its head says how many, "11 changes", with See changes and Undo at the end of that line. Under it are the things by name, each with Changed, Removed or New, which is set on a fill: six, then Show 5 more. A scene has its number. Pressing one opens it and the conversation stays. The agent acts without asking first, and this is where the writer takes it back. A turn that changed nothing has no list.
  - One Undo takes back the whole turn, and becomes Redo. Neither asks first.
  - See changes puts what was written in place of the names, in the same order, before and after side by side, or stacked where it is narrow. A field that only repeats the name over it is left out. It is scrolled to if it would open out of sight, and takes the caret out of the message box. What was added or removed has one text.
  - What the writer has changed since stays. It is listed with the reason and its older text, with Copy and Put back. A refusal is one line saying what to do, and nothing was changed.
- **A failure** is a `warn` notice where the answer would be: what happened, the server's own words, and Try again. The message is kept.
- **Keys.** ⌘J or Ctrl+J goes to the box from the page, and closes the co-author from inside it. Where there is no box it goes to what stands in its place: Set up a model, or the conversation or list that can only be read. Escape goes back to the page and leaves it open. In a long conversation Escape first goes from a message to the conversation, one Shift+Tab from its head.
- **A screen reader** hears what the co-author is doing and how it ended, and none of the reply.
- **On touch** opening a conversation never brings up the keyboard. With the keyboard open, the box and the last lines stay in sight.

### Agent Slip

A slip shows exactly what a request to a model holds, before or after it is sent. The writer can see and change what the model is told, which is the reason to use Demiurge over a chat. The request slip belongs to a passage and the agent slip to a conversation's turn. They share one panel (`slip.css`, `context-viewer.tsx`).

- The request slip opens in the side column (`.side-panel`), where a scene's Details and Write open too. Opening it moves nothing on the page, and it isn't a card. Under 1060px it is a sheet at the bottom. The agent slip opens in the co-author, over the conversation, with the message box still under it. Its head has the model's name only; the address is inside Model.
- Every part folds to one line with its size, and every line that opens has a chevron. What the co-author is told of the world is one part, From your world, with its sections counted inside it. A section of the story bible has a switch that leaves it out, and says why it was included.
- Send stays at the foot however long the request is. A conversation's next turn has no Send of its own, because the message box sends it with the edits.
- What was sent is read-only. Changing the system prompt asks whether it is for this session or every new one.
- Escape closes a slip, except from inside a field. Closing gives focus back to the text, or to the button that opened it.

### Settings

Settings is a dialog, so the writer returns to the same sentence. ⌘, or Ctrl+, opens it. Escape goes back one step at a time.

- **Models** lists the providers, then the roles Writing, Co-author and Brainstorm. Adding or editing a provider is a page of its own inside Settings, with a way back, Save and a test. One dialog never opens another here. Closing Settings with unsaved changes in it says so and stays.
- **Roles save as they are changed.** A value that can't be used stays in its field with the reason, the row says "Not saved", and the last good value stays in force. An empty sampling field leaves the choice to the server.
- **Worlds** answers where the writer's worlds live and how to get them out. From the top:
  - One line says who is signed in, with Sign in or Sign out. It is there only on a site that has accounts, and it never asks: everything but what is stored on the server works without one.
  - One list has every world, the open one first, each with where it lives and its controls. Sync is turned on and off in the row, whether the world is open or not. A world that is only on the server opens like any other. What a row can't do now is said in that row.
  - What two devices wrote in one place comes under the list, with both texts ([sync](docs/rebuild/sync.md)).
  - Files downloads the manuscript, exports a backup and imports one. A checkbox, on by default, includes the history of every worldline, and the line under it says that this can hold deleted text. Provider connections and keys are never in the file. The import page says how much history a file has before anything is made. An import always makes a separate world ([contract](docs/rebuild/world-registry.md)).

### Find

⌘K or Ctrl+K opens one palette from anywhere, as does the icon in the tab strip. Results are grouped by kind. Arrows choose, Enter opens and ⌘Enter or Ctrl+Enter opens in a tab behind the page. Closing it puts the caret or selection back exactly. It says when some writing could not be searched, so that "no matches" can be believed. See [Find](docs/rebuild/find.md).

### Scratchpad

The Scratchpad is one private page for each world, kept out of the book. A model reads it only when the writer says so: Process and Discuss send what they chose from it, and a message to the co-author sends it when its box names the Scratchpad. If nothing is selected, Process and Discuss never fall back to the whole page. The page itself is left alone.

- **Asking.** Process opens a `Dialog` with the chosen text, the model, what else that model can read, and the request itself under What is sent. Nothing opens in the page's head.
- **While it runs, and after,** one `.notice` at the foot of the page says so (`scratchpad-notice.tsx`): Stop while it runs, then Review, or Try again when it failed. The page above gets shorter, so no line moves, and pressing what is in the notice leaves the caret in the writing. A failure is said plainly, with the model's own error under Details. Try again sends the same words, wherever they have moved to, and asks again only if the model has changed. If the words have changed, the writer chooses them afresh.
- **The review** (`story-review.tsx`) opens at the right in the writing page's column, or on its sheet where the page is too narrow. That room is always kept, so opening it moves nothing. A dot on Process says that a review waits, and the menu opens it.
- **It reads like the world it would become.** Rows stand under headings in the writer's words, each a name or a sentence with what it is linked to. A link is a name and never an ID, and can be followed once the world has the record. Only a change to a record that exists shows a before and an after.
- **Leaving out.** Each row has a × that leaves it out and turns into the way to put it back. What needs that record goes with it, and says which record it needs. The one primary button counts what is left and adds it. Nothing keeps what was left out.
- **After adding,** the column says so with Undo, and the names open their records. Decline and What was sent are in its "⋯". Declining closes it.
- **A read-only tab** shows the review without ×, Add or Decline.
- **Home** lists the reviews that wait. Failed, stopped and declined attempts are listed nowhere.

### Worldlines, Trash and worlds

- **Worldlines** lists worldlines at the left, with Prime first, and the chosen one at the right: its named moments, then every change by day and by who made it. "Only the agent's" narrows the list.
  - A change opens in place, with what it did, Undo, and See the world then. In a worldline that isn't open, Bring into with the open worldline's name takes the place of Undo. It doesn't ask first, and then shows the open worldline with the new change at the top. A moment takes the place of the list, and can be named, compared with now, restored or made the start of another worldline.
  - Only what changes the whole world asks first: switching, restoring, using a worldline as Prime, and bringing a worldline's changes in. The question says what happens to later work. All but switching are changes like any other afterwards, with Undo.
  - Every save is recorded, so there is nothing to remember to do. Switching reloads the app, and waits for unsaved work as leaving the world does.
- **Trash** lists names, kinds and places, with Restore. It never shows the hidden writing, and nothing in the app deletes it for good.
- **Worlds** opens from the world's name. Removing a world can be undone and says so. A world that is only on the server is a row of the same list with a quiet mark, and choosing it downloads and opens it.

### History

A document's history (`/history/<id>`, `document-history-page.tsx`) is a tab, so it can stand beside the document. It also works for writing with no open page: in Trash, deleted, or in a read-only tab. With `?block=` it is one paragraph's.

- **Ways in.** History ends the document tools and stands in the Scratchpad's head. It opens a menu of two: the whole text, or the paragraph at the caret. Trash leads to History too, and lists deleted writing that only the log still has.
- **It opens on the newest change** where the list and the text are side by side, so the text's column is never empty.
- **The list** says under each day what was done, who did it and what it came to. A command nobody has worded says only "Edited", because the list never guesses.
- **The text then** marks each paragraph the change touched with a word such as Changed or Moved. Removals are struck through and additions double-underlined.
- **Restore this text** is the one button. A paragraph's own Put back and Earlier wordings are in its "⋯". Nothing asks first, because everything can be undone. In Trash and read-only tabs, Copy takes the place of what can't be done.
- **After an action** the new change is the one shown, with Undo, and its heading takes focus. On a narrow page the text takes the list's place, and going back returns focus to the row.

### Story trees

A story tree is for trying ideas that are not canon. It is an outline of every page at the left and one open page, which ends with a list of what happens next. A text is a **page**, one not written yet is an **idea**, and the pages of one idea are its **versions**. What it is for and how it is stored are in [story trees](docs/rebuild/story-trees.md).

- **Having an idea and writing its page are separate.** An idea costs nothing and waits. Only Write asks the Writing model for a page.
- **Every action is one press and can be undone,** so none asks first. Delete takes a page and what follows it, and says how many went.
- **Outline.** It is one tab stop and works like the sidebar's trees. Only a first page and a fork indent, so a long story doesn't walk off the side. Ideas are dimmed under their page. An icon replaces a row's bead only when there is something to say.
- **What happens next** is the one place to type: the pages that follow, the ideas not written yet, and a field for another. Enter saves an idea and stays for the next, and Ctrl or ⌘+Enter saves and writes it. On touch, Enter starts a line.
- **Suggest** asks the Brainstorm model for ideas, each with Keep and Write. They are never saved unless the writer takes one, and nothing is suggested unasked.
- **Regenerate** writes another version of the same idea and keeps the old one. Pressing the idea above the text changes it, and writes it as a page of its own.
- **A page's tools** (Regenerate, its versions, Edit, Copy, Delete and "⋯") stand under its text, and stay in sight while a long one runs off the page. An idea has no Edit, because the place to type is on its page.
- **While a page is written,** Stop joins them and Escape presses it. A screen reader hears the start and the end, not each word.
- **An empty tree** is the same list with no page above it, called Ways to start.
- **Below 760px** the outline and the page take turns.
- **Read-only** keeps the outline, the text, the list, the versions, Copy and What was sent.

### Touch, keyboard and screen readers

- Targets are 44px and field text 16px only under `pointer: coarse`, when touch is the main way to point. A laptop that also has a touchscreen (`any-pointer`) is used with its trackpad, so it stays compact. The larger text stops iOS from zooming into a field.
- The way to add to a list is its last row (`.add-row`), where the new one will appear, not a button in the page's corner.
- What shows on hover must also show on focus, and stay visible with a coarse pointer.
- Never put focus on Stop for the writer, because the next space would cancel their draft.
- When something closes or disappears, put focus back on what opened it, or on the nearest thing left. `focus-keeper.ts` does the second when nothing else has.
- An action that opens somewhere to type puts the caret there, so the next words can't land in the prose.
- A button that is busy is `aria-disabled`, because `disabled` drops its focus.
- A field that opens focused uses `focusOnOpen` (`focus-keeper.ts`), so every field takes focus the same way as it mounts.
- A form on a page keeps its words through `useFormDraft` (`form-drafts.tsx`), so leaving the page never loses them.
- State is never colour alone. Give it a word, an icon or a shape as well.
- Leave keys alone while an input method is composing.

## Motion

Things fade in 140ms (`--fade`) and layer marks draw from left to right in 150ms (`--draw`), both on `--ease-out`. Menus fade in 90ms. Nothing bounces, nothing moves the prose, and panels and the drawer fade and never slide, because movement at the edge of the page pulls the eye from the sentence. Only a model at work repeats: the caption of AI text breathes, and a story tree's row has a turning ring.

An article's story and the World Timeline are read by moving through time, so four things may move there and nowhere else:

- An era's chapter fades in as it is scrolled to, once.
- The hairline over it draws from left to right.
- Jumping to an era scrolls there smoothly.
- The events nested in one open in place. What is under them moves down, and what is above them stays.

The line along the Horizon Bar's foot isn't one of them. It says how far down the page is, as a scrollbar does, and moves only as the writer scrolls, so it stays with reduced motion too.

What the writer reads is never held back by motion: a chapter is in the page, found by Find and by a screen reader, before it has been scrolled to.

**With `prefers-reduced-motion: reduce` all of it is off**, and everything is simply there. Use the tokens for transitions, because they become zero then. Stop any other animation yourself, smooth scrolling and scroll-driven ones included.

## The plain page

Pages about the world are where an interface starts to look like a generated dashboard. They stay lists to read.

- **No strip of figures.** Never head a page with a row of three or four boxed numbers. Counts go in the one meta line.
- **No glowing banners.** No gradient callouts, glows or tinted panels to make a page look finished.
- **No boxes round rows.** A hairline parts one row from the next, and the row has no edge, fill or rounded corner at rest.
- **Nothing said twice.** Don't add a status panel that repeats events already on the screen.
- **Sentences, not fields.** A change in the story is a verb and a name, “joined Harbor Survey”. Never set it as “Key: Value”, and never print “always”, “from X” or “until X” on every row.

## Do's and Don'ts

### Do

- **Do** take every size, space, corner and colour from the tokens.
- **Do** keep one `.button-primary` on a screen at most.
- **Do** put a new action in the thing's menu first, and give it a button only if it is the page's main one.
- **Do** call things by one name: New, Move, Discuss, Move to Trash.
- **Do** check a page on both screens, and at 390px. Nothing may scroll sideways.

### Don't

- **Don't** let anything but the co-author's opening and closing move the prose.
- **Don't** put labels above titles, use capitals for labels, or add rules as decoration. A hairline parts two regions or two rows.
- **Don't** put boxes round groups, notes or empty space.
- **Don't** use a hue because a page looks plain.
- **Don't** add a second panel beside the page. What a model has to say goes in the co-author, and the Timeline's `.side-panel` holds only the event being edited.
- **Don't** put a sidebar inside an article.
- **Don't** ask "Are you sure?" where Undo would do.
