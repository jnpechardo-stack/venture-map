# Venture Map

A phone and computer web app, with no AI and no server:

- **Questionnaire** (`index.html`): 17 statements, a position on the portfolio map, and a file to send back.
- **Portfolio map** (`map.html`): import submissions, score ventures, compare them. Data stays in that browser only.

This repository is public and holds app files only. **Never add venture data, submissions, backups or workbooks.**

## Change it
- Scoring rules: `scoring.js` (copied from Imbento). Wording and examples: `data.js`. Look: `theme.css`.
- After changing any app file, run `node test/stamp.js`, or installed apps keep the old copy. The test fails if you forget.
- Test: `NODE_PATH=<folder with playwright>/node_modules node test/test.js`
- Preview: `python3 -m http.server 8000`, then open http://localhost:8000

## Invite links
Venture details and the return address go after the `#` sign, which browsers do not send to the web host.
Only `up.edu.ph` return addresses are accepted.

Method: Osterwalder, Pigneur, Etiemble and Smith, *The Invincible Company* (2020). Font: Fraunces (`fonts/LICENSE.txt`).
