# Hollowcore

A bullet-hell dungeon shooter for the browser, seen from above and drawn like a 1990s anime science-fiction film. Rin goes nine floors down under a drowned city to shut off its core, with an operator on the radio. Every floor is generated fresh, across six zones: Drowned Market, Rivergate Station, the server catacombs, the hydroponic vault, Research Ward B and the core.

**Play (Arsenal Edition):** https://aquastudios.pages.dev/hollowcore/ · original: https://kevintngo.github.io/hollowcore/

## Controls

- **Keyboard and mouse**: WASD moves Rin along the screen; she aims where the cursor points; click fires; Shift, Space or the right button rolls; R reloads; 1–7 pick a gun group (press again for the next gun in it) or the wheel swaps guns; Xbox and PS5 (DualSense) controllers both work, with D-pad ◀ ▶ to swap guns; Esc pauses. Q casts ARC, E (or the middle button) throws a FLARE, F lets OVERDRIVE go.
- **Touch** (hold the phone sideways): the left thumb moves, and a second stick on the right aims and fires while it is dragged. ROLL dodges; ARC, FLARE and OD cast. Tap the gun panel to reload, or one of its numbers to swap guns.
- **Gamepad**: the left stick moves, the right stick aims, RT fires, A or LT rolls, LB casts ARC, RB throws a FLARE, B lets OVERDRIVE go, X reloads, Y swaps guns, Start pauses.

Rolling makes you untouchable for a moment, so when you can't get out of the way of a pattern, roll through it. Pillars stop bullets from both sides; crates and racks do too, until they break.

- **ARC** (6 s to recharge): lightning from Rin's gun to the foe she aims at and on to three more near it, stunning each.
- **FLARE** (9 s): lobbed where she aims; it bursts in fire and leaves the floor burning.
- **OVERDRIVE**: kills fill the gauge, chains of kills faster. Let it go and it wipes every round in flight and sends a chain of lightning leaping from Rin through up to eight foes in sight.
- **Kills chain**: a kill within a few seconds of the last adds to the chain and the score. Heavy foes go up when they die and can take their neighbours with them; red fuel drums go up when broken.
- **Power-ups**: champions, elites and the odd foe drop a gem for twelve seconds of RAPID FIRE, SPREAD SHOT, VOLT ROUNDS (rounds arc to the next foe) or BLAZE ROUNDS (rounds burst in flame).
- **Rooms differ**: a lockdown may come as a SWARM, a BLITZ against the clock (beat it for a bonus), a STORM CELL calling lightning down on everyone, or a CHAMPION, one foe three times as tough. The Matriarch has a storm, a quake that breaks the floor and a pyre of fire lines on top of her rings and beams.
- **Rooms have jobs**: a GENERATOR or an UPLINK is held, not cleared: stand in the ring while it charges and it purges the room. A VAULT keeps an implant cache behind an elite guard, and is yours to skip. A GAUNTLET is a line of sentry guns. A SAFE ROOM on every floor has supplies and no fight.
- **Floors ask for more than the lift**: some want two generators powered before the lift will run, some a keycard carried by a courier that will not fight, only run. The radar points at what is left to do.
- **Every zone has a hazard, and it hurts them too**: in the Drowned Market and the Hydroponic Vault, water carries an arc to everything standing in it. Trains still run the rails of Rivergate Station. Server racks get shot to pieces and stun what is beside them as they go. Nutrient tanks heal Rin and gum up foes, cryo pods freeze them, and the core's floor vents flare on a cycle.
- **Rooms are built, not rolled**: about fifty hand-made interiors, turned and mirrored, sit among the generated ones, and every fighting room has cover.
- **Guns come early**: the kestrel waits by the first lift, the breaker in the first fight, the lance on floor 2.
- **Arsenal Edition: 18 guns** in 7 groups on the number keys: **1** HORNET pistol · VIPER magnum · WASP machine pistol — **2** KESTREL SMG · MAMBA uzi — **3** HAWK assault rifle · TALON burst rifle (3-round bursts) · OSPREY sniper rifle · QUILL crossbow — **4** BREAKER shotgun · TEMPEST minigun — **5** LANCE rail rifle · PRISM laser — **6** DRAGON flamethrower · SPLAT paintball gun (stuns) — **7** THUMPER grenade launcher · ATLAS mortar (lands on the marked spot, over walls) · COMET rocket launcher. New guns turn up on floors 1–4.
- **Every gun looks different**: the 13 guns without a hand-made model get one built in code (`src/render/gunkit.ts`), in Rin's hand and on the floor.
- **Black market**: a neon kiosk stands by the lift at the start of every floor. Stand at it and press **B** (controller: D-pad ▲, touch: tap the prompt) to buy guns, ammo, med kits and armour, or sell guns and ammo for half price. Credits (¤) come from kills and cleared rooms.
- **Market tabs**: BUY, SELL, UPGRADE (each gun to MK II, III and IV: +20% damage, +20% magazine and 10% faster reload per level) and SKINS (8 gun finishes including gold, chrome and rainbow, and 7 outfits for Rin; skins stay unlocked on the device).
- **Matchups**: monsters come in five classes (swarmers, flyers, soldiers, armored, bosses). Each gun does ×1.5 damage to the classes it is strong against and ×0.65 to some it is weak against; gold sparks show an effective hit, grey ones a weak hit, and the gun panel shows the matchup for the monster under your aim.
- **Optional boss lairs**: every floor without a boss of its own has a side room, marked red on the minimap, guarding a named giant: IRON TITAN, WARLORD VEX, SKY TYRANT, THE PUPPETEER, GOLIATH, THE HIVEMIND, THE DRILL KING or QUEEN OF THE NEST. You never have to go in. Beating one pays ¤250 plus ¤75 per floor, an implant cache, a gun you don't have yet and a boost.

## Run it locally

```bash
npm install
npm run dev
```

Then open the address Vite prints. `npm run build` writes a static site to `dist/` that any web host can serve.

Built with three.js (WebGL2), TypeScript and Vite.

## License

MIT, see [LICENSE](LICENSE). Third-party code and fonts keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
