# Spray wall prompts

A one-page app that rolls random set prompts for a spray wall or training board: hold types, movement qualities and key moves, with adjustable weights and a "spice" setting for how complex prompts get.

Live at <https://arienmalec.github.io/spray-wall-prompts/>.

## How it works

The whole app does one thing: **tap Roll, get a climbing challenge.** Nearly everything else supports that one tap.

### What happens when you tap Roll

1. **`Events.roll`** hears the tap.
2. **`Gen.generate`** rolls the dice and picks the ingredients.
3. **`Fmt.toSentence`** turns those ingredients into English.
4. **`setState`** records the result and saves it.
5. **`Render.all`** puts it on screen.

### The key parts

**`Gen.generate`: the dice.**
This is the heart of the app. It goes through the categories in order (hold types, qualities, moves, scale, line shape, twist) and decides two things for each.

- **How many picks it gets.** Some categories are required, some only sometimes appear, and the total is capped so the prompt doesn't get overloaded.
- **Which items to pick.** It draws them like a weighted raffle: Crimp has 8 tickets and Mono has 1. Pairs that don't make sense together are never drawn together, and related items get bonus tickets.

It also links each move that needs a target hold to one ("a dyno *to a pinch*"). Anything you've locked stays put. The function has no screen and no storage: you give it the rules and the dice, and it hands back a list of picks.

**`Gen.rerollOne`: "give me a different one of these."**
It swaps a single pick and leaves the rest of the prompt alone. If the swapped pick was a hold, moves that aimed at the old hold now aim at the new one.

**`Rand.weightedPick`: the raffle drum.**
It picks one item, where an item with weight 8 is eight times as likely as one with weight 1. `Rand.seeded` makes the dice repeatable, so the tests get the same rolls every time.

**`Fmt.toSentence`: the writer.**
It turns the picks into "Set a diagonal climb on crimps that tests body tension, with a dyno to a pinch." Each category has a fixed slot in that sentence: holds come after "on", qualities after "that tests", moves after "with". `Fmt.toChips` makes the small coloured tags shown under the sentence.

**`Valid.validateConfig`: the safety inspector.**
Settings can come from storage, from old versions or from typing in the settings screen. Before the app uses them, this checks everything and quietly fixes what's broken: a weight of 99 becomes 10, a missing name gets dropped, a rule about a deleted item is removed. Each fix is reported, and nothing ever crashes.

**`Store`: the notebook.**
`Store.loadConfig` and `Store.saveConfig` save your settings to the browser and load them back. They save only what you *changed*. When the defaults change (for example Crimp's weight), you get the new value unless you set your own. Damaged saved data is backed up, and you get the defaults back with a notice.

**`setState`: the single source of truth.**
All the app's memory (current prompt, history, locks, settings) lives in one `state` object, and this is the only way to change it. Every change goes through one door: validate, then save, then redraw. It's hard for things to get out of sync.

**`Render.all`: the painter.**
It draws whatever `state` says onto the screen: the main card, the edit-prompt sheet and the settings sheet.

### In one line

**Gen** decides what's in the prompt, **Fmt** writes it as a sentence, **Valid** keeps settings safe, **Store** remembers them, **setState** is the single place where things change, and **Render** shows the result.

The thinking parts (Gen, Fmt, Valid) never touch the screen or storage. They take data in and hand data back, which is why they can be tested by rolling 10,000 prompts in a fraction of a second.

## Files

- `index.html`: the app, with inline CSS and one script. To change the vocabulary or the default weights, edit `DEFAULT_CONFIG` in the script's CONFIG section.
- `tests.js`: the self-tests. The page loads them only when the URL ends in `#selftest`.
- `selftest.js`: runs the self-tests under node.
- `uitest.js`: tests the screens and buttons under node, on a small fake page.

There is no build step and there are no dependencies.

## Testing

- In a browser: add `#selftest` to the live URL.
- Headless: `node selftest.js` (add `--seeds 20` to try 20 different seeds), then `node uitest.js`.

## Deploying

`./deploy.sh "message"` runs the tests, commits, pushes to `main` and waits for GitHub Pages to publish. A copy is also published as a claude.ai artifact; see CLAUDE.md.
