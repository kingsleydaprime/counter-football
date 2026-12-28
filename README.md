# Counter football

The street game with bottle covers, paper posts and a paper ball. Two players, on one screen or online through a link.

- `public/index.html`: the whole game. Open it directly for same-screen play. The numbers that control the feel are at the top of the script.
- `src/worker.js`: the online match room (a Cloudflare Durable Object). It checks turns, saves the table and passes moves on.

## Run and deploy
- `npm run dev`: play online locally. Use a normal window and a private window, because two tabs in one browser count as the same player.
- `npx wrangler login` once, then `npm run deploy`.

## How online works
- The player who flicks works out the result and sends the flick and result together. Both screens replay it, then load the same result.
- The room trusts that result, so a technical player could cheat. Fine for friends, not for ranked play.
- A match has a 6-character code. Your friend opens the link or types the code under "Got a code from a friend?".
- Your seat is remembered in your browser, so reopen the link in the same one. Matches are deleted after a week without a move.
- No time limit online, so a bad network can't eat your time.

## Rules
- 5 counters a side plus a keeper (3 to 7 in setup). You can flick the keeper, but that is your move.
- Nobody can shove a keeper inside his own box. Outside it he is an ordinary counter. He goes back in goal after a goal is scored.
- One flick per turn, always. Flick a counter into the ball, never the ball itself.
- A counter that falls off comes back at the edge where it fell, after that flick. The turn is used up.
- Ball off the side: throw-in to the other team. Pick a counter to receive it, then flick.
- Ball over the goal line: corner if the defender flicked it out himself, otherwise a goal kick.
- A goal knocks the paper posts out of place. They are straightened for the restart.
- After a goal everything resets and the side that conceded starts.
- The match ends on goals, on time, or when somebody's mum calls (forfeit).

## Shipped when
Two friends finish a match and ask for a rematch.
