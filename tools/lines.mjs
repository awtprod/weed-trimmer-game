// Does every line have a rule for when it is true, a recording, and somebody who says it? A line without a rule may be said at any time, whatever is going on, and nothing in the game would
// complain. Needs no browser. node tools/lines.mjs
import { readFileSync, readdirSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), bad = [];
const ids = JSON.parse(read('tools/voice/lines.json')).lines.map((l) => l.id), said = Object.keys(JSON.parse(read('public/audio/vo/manifest.json'))), files = readdirSync(new URL('../public/audio/vo/', import.meta.url)).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4));
const table = read('src/game/truth.ts').split(/^const TABLE\b/m)[1]?.split(/^\];/m)[0] ?? '', rules = [...table.matchAll(/^ {2}\['([a-z0-9_ ]+)',/gm)].flatMap((m) => m[1].split(' '));
const twice = (a) => a.filter((x, i) => a.indexOf(x) !== i), less = (a, b) => a.filter((x) => !b.includes(x)), tell = (what, a) => { if (a.length) bad.push(`${what}: ${a.join(' ')}`); };
tell('the same name for two lines', twice(ids));
tell('no rule for when it is true', less(ids.filter((id) => !/^rad_\d+r$/.test(id)), rules)); // whoever asks over the radio answers for the reply
tell('two rules', twice(rules));
tell('a rule for a line that does not exist', less(rules, ids));
tell('no recording', less(ids, said.filter((id) => files.includes(id))));
tell('a recording of a line that does not exist', less([...new Set([...said, ...files])], ids));
console.log(bad.length ? `FAILED: ${bad.join('\n')}` : `ok, ${ids.length} lines, ${rules.length} with rules, all recorded`);
process.exit(bad.length ? 1 : 0);
