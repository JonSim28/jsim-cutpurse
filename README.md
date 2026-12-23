# J_Sim Cutpurse

*Catch the cash before it's banked.* A Torn userscript for finding mug targets: travellers abroad and self-hospitalised players with open bazaars.

- `jsim-cutpurse.user.js` is the live script. Members' auto-updating loaders fetch it from
  `https://raw.githubusercontent.com/JonSim28/jsim-cutpurse/main/jsim-cutpurse.user.js`
  and pick up a new version within about 5 minutes.
- `loader.user.js` is the small loader each member installs once (Torn PDA or Tampermonkey).

To release an update: raise `@version` (and `SCRIPT_VERSION`) in `jsim-cutpurse.user.js` and push to `main`.

## J_Sim Hustle

*Flip it for profit.* Supply pack and museum set profit checks from weav3r bazaar prices, plus bazaar and item market price alerts.

- `jsim-hustle.user.js` is the live script, fetched by members' loaders from
  `https://raw.githubusercontent.com/JonSim28/jsim-cutpurse/main/jsim-hustle.user.js`.
- `hustle-loader.user.js` is the loader each member installs once.

To release an update: raise `@version` (and `VERSION`) in `jsim-hustle.user.js` and push to `main`.

## J_Sim Hold 'Em or Fold 'Em

*Every hand, one clear call.* Poker advisor for Torn's Hold'em tables: win chance, pot odds, and a suggested action and bet size, adjusted to how each opponent plays. Reads come from the table log, stay in the browser tab, and reset when you change tables. It only reads the open table; it never clicks or sends anything to Torn.

- `jsim-holdem.user.js` is the live script, fetched by members' loaders from
  `https://raw.githubusercontent.com/JonSim28/jsim-cutpurse/main/jsim-holdem.user.js`.
- `holdem-loader.user.js` is the loader each member installs once.

To release an update: raise `@version` (and `VERSION`) in `jsim-holdem.user.js` and push to `main`.

No API keys are kept in this repository. Each player's keys stay on their own device.
