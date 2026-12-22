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

**Decision:** the writer tells the agent what they want, pointing at nodes, and reviews a saved proposal. Trees are never marked canon in place, which would leave a tree half scratch space and half source of truth. Proposals copy, and the tree stays as it was.

The saved proposal service already covers people, articles, facts, objects, folders and events (`PROPOSAL_MUTATIONS` in `app/src/agent/proposal-plan.ts`). It does not cover scenes, so planned scenes are their own item.

## 6. What does "use the World" include?

**Decision:** Use the World is on and Use the Story is off by default, set per tree.

**Planner's default, for worldcrafter-34g9 to test:** World covers people, organisations, places, objects, other articles and their prose, memberships and facts. Story covers the premise, books, chapters, scenes and their prose, events, reader disclosures, open questions and drives. An article can still mention a plot event in its own text, so the writer needs to see and exclude what is sent.

## 7. Which model writes?

**Planner's decision, easy to reverse:** the Writing model writes nodes, the Brainstorm model suggests directions, and the Agent & Talk model brings ideas into the world. No new role.
