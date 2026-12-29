# Cubedrop

*You must build a town.*

**[Play it in your browser](https://mspellecacy.github.io/cubedrop/)** with a keyboard or a gamepad.

An explosive falling-block roguelike in a pixel-art western diorama, written in [Blood](https://github.com/anomalyco/blood). There is no engine and there are no asset files: every sprite, building, sound and tune is made at startup.

A gunslinger walks west while you drop crates into a mine shaft. Get four of a kind touching and they blow up and get used: lead shoots, dynamite blasts, keys open strongboxes. Loose crates fall into the gaps and fresh ones rain in on top, so one blast often sets off the next. Coyotes, bandits and worse shove the gunslinger back. If they go off the left edge the ride is over, but the gold and the bounties count. Finish three bounties and another building goes up in town, with someone new in it who sells upgrades for good.

The eighth building is the railway station. Ride the 3:10 to a new frontier with tougher foes, an empty town and your best upgrade.

## Play

On the desktop it needs Linux with OpenGL 3.3 and SDL2 (`libsdl2-2.0-0`), plus Blood 0.0.22 and Clang 16 or later to build.

```sh
blood build -o cubedrop
./cubedrop
```

| Key | Does |
|---|---|
| Left, Right (A, D) | Move |
| Up, W or X / Z | Turn / turn back |
| Down (S) / Space | Drop softly / drop hard |
| 1 2 3 | Use an item, or take a perk |
| C or Shift | Use the first item in the bag |
| Enter | Choose |
| Esc or P | Pause |
| M / V / F11 | Sound / shaking and flashes / full screen |

Gamepads work too: d-pad to move, A and B to turn, up to drop hard, left shoulder, Y and right shoulder for the three items.

| Crate | Does |
|---|---|
| Lead | Shoots the foe |
| Dynamite | Blows up the foe, and clears rockfalls |
| Key | Opens strongboxes |
| Horseshoe | Soaks up shoves |
| Gold | Pays |
| Grit | Pushes the gunslinger forward |

Pieces carry two kinds of crate and break apart when they land. The preview shows where each crate will end up, and everything the drop would blow up shivers. There are no rows to clear.

- **Chains.** Every blast that sets off another is worth more than the last.
- **Kegs** blow up everything near them, and **rockets** their whole row and column. They set each other off. Groups of seven or more leave a keg behind, and ten or more a rocket.
- **Loot.** Beaten foes and strongboxes drop crates into the shaft.
- **Supply crates**, marked with a question mark, drop in as you blow things up, and strongboxes send one too. Set off a blast beside one and an item goes in the saddlebag, which holds three. Using one costs nothing: the falling piece comes back afterwards.
- **High Noon.** Blasts fill the fuse up the right-hand post. At the top, everything counts double and nobody can touch you for nine seconds.

| Item | Does |
|---|---|
| TNT | Blows up the bottom three rows |
| Wanted poster | Blows up every crate of the commonest kind |
| Gatling gun | Tears into the foe, or opens a strongbox |
| Hot coffee | Wins back a lot of ground, and 10 shield |
| Lasso | Ropes the foe for 12 seconds |
| Fireworks | Sets off three rockets in the shaft |
| Pocket watch | High Noon, right now |
| Branding iron | Turns the rarest kind of crate into the commonest |

The first four turn up from the start. Each of the first four buildings adds another.

Foes wait while things are exploding, but the longer one stands in your way, the faster you lose ground. Each foe takes double from either lead or dynamite; the icon by its health bar says which. Lead, dynamite and keys with nothing to hit are kept for later.

The bar under a foe's health is the time until it strikes, and the word below that is what it will do: tip rocks into the shaft, steal gold, hide the crates in dust, and so on. Horseshoes block it. Filling the shaft to the top is a cave-in: it empties, and costs a lot of ground.

Strongboxes and bosses offer three perks for the rest of the ride. Once the town has begun, the trailhead offers a choice of trails, each with something good and something bad about it.

Progress is kept in `$XDG_DATA_HOME/cubedrop/town.txt` (normally `~/.local/share`).

## In a browser

```sh
tools/web.sh
python3 -m http.server -d dist     # then open http://localhost:8000
```

`dist/` is then three plain files that any static host can serve. `tools/publish.sh` builds them and puts them on GitHub Pages. The build needs `wasm-ld` (from `lld`, or a Rust toolchain) and `npx`, which fetches Binaryen. Playing needs WebGL 2 and a keyboard or gamepad. The town is kept in the browser's local storage, apart from the desktop one.

Blood compiles the same game to WebAssembly, and `web/cubedrop.js` stands in for SDL2 and OpenGL. Binaryen's Asyncify lets the game's endless loop pause at every frame. Declare a C function with the same argument types everywhere: the desktop forgives a mismatch, WebAssembly traps.

## Layout

| Folder | Holds |
|---|---|
| `core/` | The rules: the shaft, rides, foes, the town, saves and a bot. No graphics, and the same seed and keys always play the same |
| `gfx/` | SDL2 and OpenGL bindings, the pixel brush, the font, shaders and the renderer |
| `audio/` | The synthesiser and its band |
| `game/` | Sprites, scenery, input and screens |
| `web/` | The page, its half of SDL2 and OpenGL, and the web build's save |
| `tools/` | The balance report and the web build |
| `native/` | A linker script that finds SDL2 without its `-dev` package |

## Check

```sh
blood test                                              # the rules
blood build balance.main -o balance && ./balance        # how long a town takes to build
mkdir -p /tmp/shots
SDL_VIDEODRIVER=offscreen ./cubedrop --shots /tmp/shots   # every screen, as PPM images
```

`--shots` also plays a ride through the real input path, takes a perk, loses, raises a building, buys an upgrade, picks a trail and writes a save, and exits with 1 if any of that fails. `--seed N` starts from a fixed seed.

Each ride that builds nothing makes the next one 6% easier, up to 60%, until a building goes up.

Difficulty lives in the constants at the top of `core/run.blood`. Run the balance report after changing them.

## License

[MIT](LICENSE)
