# Story tree decisions

Settled with Sumeet on 2026-12-22 unless marked as the planner's.

## 1. Where do trees live?

**Decision:** a third kind of thing inside a world, beside World and Manuscript.

- **As branches of the manuscript:** rejected. A blank page has no canon to branch from, many nodes aren't scenes, and scene order, counts, download and reader knowledge all assume one telling.
- **As a separate app:** rejected. It would lose world access and turn moving an idea into an import and export job.

This amends the [authoring brief](../../../docs/shaping/demiurge-ia-authoring-rework.md), which settled on two primary places. Its no-go on a global chat still holds: a tree is a work surface with its own content, not a chat docked beside prose. Its no-go on visual prompt canvases holds too, because the writer never wires prompts together.

## 2. What is a node?

**Decision:** the writer's direction and the text that came back, stored as separate fields, under a permanent ID and one parent. The text can be any kind of thing. No node type is asked for.

Keeping the direction separate and the ID permanent lets created records link back to nodes, and lets a direction become a reader's choice if branching manuscripts are built.

## 3. Does the writer or the menu lead?

**Decision:** the text box leads. Suggested directions are optional shortcuts beside it. Picking only from a menu gets the model's most average ideas.

## 4. Canvas or tree?

**Decision:** a zoomable tree that lays itself out. Connections decide what the model sees, while a card's position would tell it nothing and leave the writer tidying boxes.

**Planner's proposal, to be judged in the trial:** the current path reads as continuous text, with the tree beside it. On a narrow pane they are two views of the same page.

## 5. How do ideas reach canon?

**Decision:** the writer tells the agent what they want, pointing at nodes, and the agent does it. Trees are never marked canon in place, which would leave a tree half scratch space and half source of truth. The agent copies, and the tree stays as it was.

**Changed by Sumeet on 2026-12-22:** this first asked the writer to accept a saved proposal. Easy undo beats an approval step, so the changes apply at once and can be undone (worldcrafter-cphx, in mission worldcrafter-cele). The whole set is still prepared and checked before any of it is written, so a failed or stopped request changes nothing. It can share the planning and checks in `app/src/agent/proposal-plan.ts`, but it doesn't save proposal records: those would appear in Saved reviews and block Scratchpad Process if a request were interrupted. Each request keeps a record of its own with the tree.

The saved proposal service already covers people, articles, facts, objects, folders and events (`PROPOSAL_MUTATIONS` in `app/src/agent/proposal-plan.ts`). It does not cover scenes, so planned scenes are their own item.

## 6. What does "use the World" include?

**Decision:** Use the World is on and Use the Story is off by default, set per tree.

**Planner's default, for worldcrafter-34g9 to test:** World covers people, organisations, places, objects, other articles and their prose, memberships and facts. It also covers the genre, style and era notes. Story covers the premise, the outline of books, chapters and scenes with their synopses, events, open questions and drives. Reader disclosures are left out, because a tree has no point in the telling to measure them from. Scene prose is sent only for scenes the writer picks.

The existing world gatherer attaches drives to people and leaves out memberships, so it can't be reused unchanged.

When space runs out, the path wins over context, picked and named material wins over the rest, and World wins over Story. An article can still mention a plot event in its own text, so the writer needs to see and exclude what is sent.

## 7. Which model writes?

**Planner's decision, easy to reverse:** the Writing model writes nodes, the Brainstorm model suggests directions, and the Agent & Talk model brings ideas into the world. No new role.

## 8. How are trees stored?

**Planner's decision, from both plan reviews:**

- **Their own collection,** never `storyRecords`, so nothing that reads the story bible can meet them.
- **World file version 7 only when tree records exist.** Versions 3 to 6 keep today's exact set of collections, and a file is written with only its version's keys. Otherwise current builds would refuse every new backup, because they reject an unknown collection even when it is empty.
- **Several first nodes are allowed,** so the first node can be regenerated like any other. A tree can exist with no nodes.
- **Loading tolerates what sync can produce.** A node whose parent is missing, or in a cycle, is shown as a recovered branch and never dropped. If two devices edit the same node, both texts are kept.
- **Removing a tree is recoverable,** like everything else a writer removes.
- **Room to grow.** Later items add labels, tree settings, suggestions and links. Records of an unknown kind or version are kept and left alone, never deleted.

## 9. Where does the link from a record to its nodes live?

**Planner's decision:** as a link record in the tree collection, naming the story record, the nodes and the change that made it. It is written in the same batch as the story change, as a companion of the story change (`app/src/story/store.ts` supports companion records). Nodes and story records gain no fields, so the tree is unchanged and `STORY_VERSION` stays as it is.

Undo removes a link only if it also took back what the link describes. A record that stays because of later work keeps its link. Any record it creates or updates gets a link, and updating a record again adds another. The writer sees "From story tree" on the record's page, and from a node can see what came from it.

## 10. What happens to model settings and empty worlds when starting from nothing?

**Planner's decision, easy to reverse:**

- **Model settings** are saved per world in this browser. A world made by New story tree starts with a copy of the settings from the most recently opened world in the same browser that has a model, and says so in Settings. Keys never enter the world's records or backups.
- **Empty worlds:** the registry never deletes a world. So an untouched world made this way is reused by the next New story tree, and there is never more than one.
