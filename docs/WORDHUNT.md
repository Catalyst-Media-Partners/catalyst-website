# Word Hunt
A separate asynchronous game available at /privategames/wordhunt/, linked
from the existing Hangman page. Every Pacific calendar day has one 4×4
letter grid and a separate leaderboard. Players connect adjacent tiles
(including diagonal), never repeating a tile within a word. QU counts as
two letters. The bundled WordNet dictionary validates answers; 3–4 letters
score 1, 5 score 2, 6 score 3, 7 score 5, 8+ score 11.
A player gets points for each unique word, independently of others.

The browser stores an independent random 256-bit player token locally.
The server hashes this token; it is not shared with the leaderboard.
Other players see names, word counts and points, not the found words. Personal progress includes the number found and still reachable by word length. The exact totals are calculated server-side and no solutions are sent.
Use the same browser to resume. No Hangman state or push settings are changed.
The new WordHuntRoom SQLite Durable Object namespace is added with its own
migration; day rooms and their transactional word records are isolated from Hangman.

Run npm run check and worker dry-run before owner-approved production merge.
After deployment verify the new game link, HTML, API day/grid/leaderboard, and
the existing Hangman state endpoint without sending any guesses to it.

A personal clue may be requested for any remaining word or a selected length. It gives the starting letter, length and redacted short dictionary definition, never the word or its tile path. Clues do not alter scores.

Players may opt into a new same-day round or withdraw their vote. The required votes are ceil(eligible players × 0.6), where eligible means a player has found at least one word in a round that day. A daily roster carries across reset rounds. A new grid starts only when the required vote count is reached; the previous leaderboard and all historical per-round score rows are retained, and stale submissions are rejected. Midnight Pacific still begins a new day.
