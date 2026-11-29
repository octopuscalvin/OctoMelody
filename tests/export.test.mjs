// node tests/export.test.mjs
import { toABC, aiBrief } from '../js/export.js';
import { renderStaff } from '../js/notation.js';
const notes = [{id:'a',start:0,dur:4,midi:60},{id:'b',start:4,dur:2,midi:66},{id:'c',start:6,dur:14,midi:67},{id:'d',start:24,dur:3,midi:70}];
const key = { tonic: 7, mode: 'major' };
console.log(toABC(notes, { title: 'T', bpm: 96, key }));
const r = renderStaff(notes, key, { width: 360 });
console.log('svg len', r.svg.length, 'h', r.height, 'notes drawn', r.noteEls.length, 'clef', r.clef);
console.log(aiBrief({ name: 'Song', desc: 'city pop' }, [{ name: 'A', notes, bpm: 96, key }]).slice(0, 300));
