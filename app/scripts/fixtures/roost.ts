/** The kiln district of Pellik. The notes below are the source for both
 * the full test world and the dates we expect from an empty world. */
import { applyStoryCommands } from "../../src/story/commands";
import { newStory, type Story } from "../../src/story/story";
import { planWrite } from "../../src/story/write";
import { WRITE } from "../../src/story/write-schema";

export const eraNotes =
  "Year zero is the Molt. Before Molt (BM) counts backward from zero. After Molt (AM) counts forward from zero.";

export const braindump = `${eraNotes}

34 BM [crumb] Ossi Pell drops a pinch of red clay into the breakfast fire at Sift Yard. It walks out on two little legs. I want the kids to insist it was a crumb, even after it burns a pair of neat holes through the good tablecloth. Ossi keeps the cloth in the pocket of her apron.

32 BM [batch] First proper batch of clay swifts. Ossi puts a curl of wool inside each breast to mark the place where a heart would go. They come out hot enough to fry an onion for supper clear across Pellik. The wool has to be used, all the birds made with fresh fleece sit in the ash.

31 BM [perch] Tekko Din builds a perch over his mother's cold stove on Mallow Steps. The birds settle on it of their own accord, which gives him the idea of selling perches instead of selling birds. Much easier to catch a perch. His mother asks for a second perch for the bedroom.

29 BM [rent] Sella Rusk buys the roof of Sift Yard and charges a penny per landing. Everyone can still bake their own birds in the public fire. Somehow the children are the first to see where this is going.

27 BM [rope] Fennik Loy strings a clothesline from one attic to the next. A swift with a hot belly won't fly under a wet shirt. By washday the whole neighborhood eats at Fennik's and Sella takes nothing. She gets a plate anyway, passed up through the lines.

25 BM [union] Ossi and Tekko start the Apron Bench in the old pickle cellar, to keep a route open to every kitchen through the laundry. Their first map is stitched in green thread on the back of a flour sack. On the tram home Tekko carries the map rolled around his umbrella.

24 BM [seal] Sella starts the Roof Office, hires Kivra Mot to issue copper rings to registered birds, keeps the little punch herself. It leaves a ragged edge. Give her a strip of plaster on her thumb from now on. Kivra gets a desk in the attic with a good view of the washing.

22 BM [toll] Kivra starts cutting a notch in the ring each time a bird comes home. Six notches buys a family a day of heat. Only four families on Mallow Steps can afford the deposit for a ring.

21 BM [soup] Ibbin Kett serves cold turnip soup at the annual dinner for the Roof Office. He has a stove and a registered bird. It's the turnips he says he can't afford to warm, which makes even Sella laugh. It's the only meal they ever eat together.

19 BM [decoy] Pavo Ess casts a second punch in a potato and stamps a whole crop of counterfeit rings from biscuit tins. Keep the joke about the birds turning up smelling faintly of breakfast. It matters who notices. He hides the punch under the loose tile by the stove.

18 BM [sniff] A swift lands on Nolli Vey's lap during the tram ride up to Sift Yard. She smells the scorched potato, says nothing, pockets its ring. She needs Pavo to think the forgery works a little longer. The ring stays in the lining of her hat until the audit.

16 BM [nest] Dossan Quill finds a nest of pale clay eggs wedged in the tram brake. No rings on the parents. He takes one home in his wool hat and gives the others to the Apron Bench for safekeeping. The driver blames the noise on grit in the springs.

15 BM [hatch] The egg in Dossan's hat splits down the middle. Out comes a little white bird, stone cold. It eats all the warmth out of a kettle in the time it takes Dossan to reach for a towel. The handle sticks to his fingers and takes the skin right off.

14 BM [jar] Vessa Tup shuts the white swift inside her blue jam jar. By morning there's frost on the lid. She trades the jar to Ibbin for a season of kitchen scraps and his promise to let her watch it feed. Ibbin keeps it on the windowsill above the bread bin.

12 BM [cream] Ibbin serves the first frozen cream in Pellik. He tells the customers it comes down from the high pastures on the early tram. Put a drip of white on his sleeve when he takes the applause. Vessa gets the first bowl and eats it with her fingers.

11 BM [strike] Tekko refuses to mend any more perches for the Roof Office until the apprentices get their own fire allowance. Kivra hires a crew of chair makers. They leave a lovely polish on the wood and the swifts slide right off. The apprentices end up holding the birds in their aprons.

10 BM [chute] Rennel Pip fits a chute from the jam kitchen to the tram stop, to deliver cold parcels without opening the door. For a week everyone on Mallow Steps gets a spoonful of cream free with their ticket. Keep the mouth of the chute just wide enough for a parcel of socks.

8 BM [audit] Nolli brings the tin ring to Sella and asks for the books. The Office claims every last bird is accounted for, including the one sitting on the back of Sella's chair with a bare ankle. She hides that leg in the sleeve of her coat.

7 BM [flight] Pavo bolts for the high pastures with the green map sewn inside his coat. He leaves the potato punch to his sister Woffa Ess. She puts it straight into the soup pot, so much for evidence. She's catering for a wedding and there's no time to peel another.

6 BM [permit] Sella gives Woffa a written permit to hunt unringed birds. Really she wants the green map back. Woffa knows that, I think, but she likes the way the tram boys stand aside when she shows them the paper.

5 BM [whistle] Zinna Dul carves a whistle out of a broken perch to call the birds in for inspection. The first note pulls every red swift off its stove. The second brings the white bird crashing through the jar. Vessa saves the lid and wears it on a string round her neck.

4 BM [race] White and red race up the tram wires together. At the summit they swap colors, then race down the other way. Only Dossan sees the swap and he's already in trouble for sleeping on duty. His hand is still bandaged when he writes it in the tram log.

3 BM [census] Lutt Orro counts the birds at both ends of the tram line. The totals agree. The notches don't. He starts signing his reports in pencil so he can still change his mind on the walk to work. One ring has the ragged edge on the inside.

2 BM [lining] Woffa catches up with her brother in a cheese shed. Pavo gives her the coat and makes her promise to wear it inside out. The whole district can see the green routes as she rides home. She has to wave with both arms to show them the side streets.

1 BM [oven] Ossi unbricks the original fire. Behind the last brick there's a hollow just the size of Pellik, every stair and stovepipe picked out in white. Ossi puts the brick back without telling Tekko. The second kitchen is visible for an instant through the hole.

0 AM [molt] The Molt itself. At noon every swift shakes off its clay skin at once. Underneath, a twist of old wool runs burning up the sky. The empty shells fall on the roofs like a load of broken crockery. Nobody gets burned, even the ones who look up.

1 AM [sweep] Brenza Uk gathers the shells into an ash cart and tips them down the tram cutting. She keeps a single beak for her little boy. At bedtime it says the name of a street that isn't there anymore. Brenza recognizes the sound of her father's shoes on those stairs.

2 AM [bid] Kivra bids for the cutting on behalf of the Roof Office. Fennik beats her by a penny, all in laundry money, and signs the deed over to the Apron Bench before anyone has time to object. The deed includes everything under the rails, down to the last nail.

3 AM [dig] Yelli Sop hires Brenza to dig up the shells again. They lay them out like a puzzle on the pickle cellar floor. The beaks line up in the shape of the old green map, even down to the missing alley. Leave a space in the middle for the stove.

4 AM [echo] Zinna blows the whistle in the cellar. One by one the beaks repeat all the addresses they used to visit. Tekko hears his mother's kitchen called twice, once in a voice he doesn't recognize.

5 AM [door] Following the second voice, Tekko cuts a door through the plaster behind the stove. The steps on the other side are made of white clay and worn hollow in the middle. He takes off his shoes. He leaves them pointing out, as he would in a stranger's house.

6 AM [return] Tekko comes back up with a red swift asleep in his hands. It has his mother's copper ring around its neck and enough heat left for a pan of onions. He won't say where he's been.

7 AM [auction] Sella auctions off the Office punch to pay the chair makers. Nolli buys it and files the rough edge smooth in full view of everyone on the steps. Sella finally takes off the plaster.

9 AM [winter] The tram freezes to the rails halfway up the hill. Rennel sends blankets down the chute and finds them neatly folded at the top again, warm and smelling of onions. He posts a parcel to himself.

10 AM [reply] Rennel gets an answer in his own hand asking for more wool. He shows it to Woffa, who cuts the lining out of the coat and sends the map down the chute with a bundle of yarn. The note itself lives in the till at the tram stop.

11 AM [stitch] A new line appears in green thread across the floor of Sift Yard. I want Yelli on hands and knees here, tugging at the first stitch, with all the old apprentices leaning over her shoulder.

12 AM [unpick] Yelli pulls hard enough to turn the yard inside out. For one long afternoon the white town is on top. Dossan finally gets witnesses to the birds changing color and spends the whole time asleep.

13 AM [terms] Ibbin writes up an exchange agreement on a menu. Every hot dinner up here means a cold store full of fruit down there. The other side signs with a thumbprint in frozen cream.

16 AM [lift] Brenza fits the ash cart to the tram wires and rides it down through the white steps. When she gets out at the other end she gives the little beak back to the street that lost it.

20 AM [supper] Ossi sets a place for everyone in both towns at the long table in Sift Yard. There's a warm plate on one side of the cloth and a cold one underneath. End on the small sound of forks tapping back.`;

export const dates = braindump
  .split("\n\n")
  .slice(1)
  .map((note) => {
    const match = /^(\d+) (BM|AM) \[([a-z]+)\] (.+)$/.exec(note);
    if (!match?.[3] || !match[4])
      throw new Error("Missing date or event key in the kiln notes");
    return {
      id: match[3],
      year: Number(match[1]) * (match[2] === "BM" ? -1 : 1),
      summary: match[4],
    };
  });

const bench = "actor:bench";
const office = "actor:office";
const people: [name: string, group: string, want: string, origin: string][] = [
  ["Ossi Pell", bench, "Feed both towns at one table", "oven"],
  ["Tekko Din", bench, "Find the second kitchen", "echo"],
  ["Sella Rusk", office, "Collect rent on every roof", "rent"],
  ["Fennik Loy", bench, "Keep the cutting public", "sweep"],
  ["Kivra Mot", office, "Trace every counterfeit ring", "audit"],
  ["Ibbin Kett", bench, "Trade kitchen heat for cold storage", "cream"],
  ["Pavo Ess", bench, "Hide the route map", "audit"],
  ["Nolli Vey", office, "Prove the books are false", "sniff"],
  ["Dossan Quill", bench, "Find a witness to the color swap", "race"],
  ["Vessa Tup", bench, "Learn what the cold bird eats", "hatch"],
  ["Rennel Pip", bench, "Reach the other end of the chute", "winter"],
  ["Woffa Ess", office, "Keep the map out of Sella's hands", "lining"],
  ["Zinna Dul", office, "Call every last swift home", "whistle"],
  ["Lutt Orro", office, "Reconcile the two sets of notches", "census"],
  ["Brenza Uk", bench, "Return the beak to its street", "sweep"],
  ["Yelli Sop", bench, "Unpick the floor", "stitch"],
];
const firstName = (name: string) => name.split(" ")[0] ?? name;
const idOf = (name: string) => firstName(name).toLowerCase();

/** Build through the same validation as a write. Only the dating trial
 * starts without this graph, so it cannot see its own answer key. */
export function roost(): Story {
  const story = newStory(
    "Clay swifts carry kitchen heat up the stairs of Pellik.",
  );
  const args = {
    world: { eraNotes },
    actors: [
      ...people.map(([name, group]) => ({
        ref: `actor:${idOf(name)}`,
        name,
        kind: "person",
        memberOf: [{ group }],
      })),
      { ref: bench, name: "Apron Bench", kind: "organization" },
      { ref: office, name: "Roof Office", kind: "organization" },
    ],
    entities: ["Pellik", "Mallow Steps", "Sift Yard", "Pickle Cellar"].map(
      (name) => ({ ref: `entity:${idOf(name)}`, name, kind: "place" }),
    ),
    objects: [
      "Copper punch",
      "Green route map",
      "Blue jam jar",
      "Perch whistle",
      "Ash cart",
    ].map((name) => ({ ref: `object:${idOf(name)}`, name })),
    events: dates.map(({ id, year, summary }) => ({
      ref: `event:${id}`,
      label: id,
      summary,
      when: { start: String(year) },
      who: people
        .filter(([name]) => summary.includes(firstName(name)))
        .map(([name]) => ({ ref: `actor:${idOf(name)}`, role: "present" })),
    })),
    drives: people.map(([name, , want, origin]) => ({
      ref: `drive:${idOf(name)}`,
      actor: `actor:${idOf(name)}`,
      want,
      origins: [`event:${origin}`],
    })),
  };
  const plan = WRITE.parse(args, "")
    .andThen((parsed) => planWrite(story, parsed))
    ._unsafeUnwrap();
  return applyStoryCommands(story, plan.commands)._unsafeUnwrap().story;
}
